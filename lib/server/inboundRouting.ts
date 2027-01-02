import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { and, asc, count, eq, gt, gte, inArray, isNull, sql } from 'drizzle-orm';
import {
  stripSensitiveTaxIds,
  type ExtractedInvoiceDraft,
} from '../adapters/llmExtractionProvider';
import { FREE_CLOUD_LIMITS, getEffectivePlan, getEntitlements } from '../entitlements';
import { hasPermission, isOrgRole } from '../roles';
import { parseSmartPasteText } from '../smartPasteParser';
import { CURRENCIES } from '../types';
import { writeAuditLog } from './audit';
import {
  buildDeterministicPreview,
  enforceDailyLlmQuota,
  extractAndComputeDraft,
  extractStatedTotalRaw,
  resolveValidCurrencyCode,
} from './autopilotExtractor';
import { enqueueAutopilotJob, publishQueuedAutopilotJobToQStash } from './autopilotJobs';
import type { AppDb, DbOrTx } from './db';
import { withOrgScope } from './db/orgScope';
import * as schema from './db/schema';
import { countEmailsSentToday, getDailyEmailLimit } from './delivery';
import {
  extractBareEmail,
  normalizeSingleRecipientEmail,
  sanitizeInboundEmailHtml,
} from './email';
import { ApiError } from './http';
import { quantityToMilli, toMinorUnits } from './money';
import { CONTROL_CHARS_RE, SINGLE_EMAIL_RE } from './schemas';
import { generatePublicToken } from './serializers';
import {
  CANCEL_BEFORE_SEND_DELAY_SECONDS,
  evaluateAutopilotGates,
} from './trustDial';
import { sanitizeErrorForLog } from './webhooks';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoCalendarDate(raw: string): boolean {
  if (!ISO_DATE_RE.test(raw)) return false;
  const [y, m, d] = raw.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function stripNullBytes(raw: string): string {
  return raw.replace(/\u0000/g, '');
}

export type InboundAliasKind = 'bill' | 'ar';
export type SenderAuthStatus = 'pass' | 'fail' | 'unknown';
export type ForwardingVerificationProvider = 'gmail' | 'outlook' | 'other';

export interface ForwardingVerificationInfo {
  provider: ForwardingVerificationProvider;
  fromAddress: string;
  subject: string;
  confirmationCode: string | null;
  confirmationUrl: string | null;
  senderAuthStatus: SenderAuthStatus;
}

const ALLOWED_FORWARDING_CONFIRM_HOSTS = new Set<string>([
  'mail-settings.google.com',
  'mail.google.com',
  'outlook.live.com',
  'outlook.office.com',
  'outlook.office365.com',
]);

function extractAllowlistedConfirmationUrl(
  text: string,
  senderAuthStatus: SenderAuthStatus
): string | null {
  if (senderAuthStatus !== 'pass' || !text) {
    return null;
  }
  const matches = text.match(/https:\/\/[^\s<>"')]+/gi) ?? [];
  for (const raw of matches) {
    const cleaned = raw.replace(/[.,;:!?\]}]+$/, '');
    try {
      const parsed = new URL(cleaned);
      if (
        parsed.protocol === 'https:' &&
        !parsed.username &&
        !parsed.password &&
        ALLOWED_FORWARDING_CONFIRM_HOSTS.has(parsed.hostname.toLowerCase())
      ) {
        return cleaned;
      }
    } catch {
      continue;
    }
  }
  return null;
}

export function detectForwardingVerificationEmail(params: {
  from: string;
  subject: string;
  text: string;
  senderAuthStatus?: SenderAuthStatus;
  targetKind?: InboundAliasKind;
}): ForwardingVerificationInfo | null {
  const fromAddress =
    normalizeSingleRecipientEmail(extractBareEmail(params.from || '')) ?? '';
  if (!fromAddress) return null;
  const atIdx = fromAddress.lastIndexOf('@');
  if (atIdx <= 0) return null;
  const localPart = fromAddress.slice(0, atIdx);
  const subject = (params.subject || '').trim();
  const text = params.text || '';
  const combined = `${subject}\n${text}`;
  const senderAuthStatus: SenderAuthStatus = params.senderAuthStatus ?? 'unknown';

  let provider: ForwardingVerificationProvider | null = null;
  if (
    fromAddress.endsWith('@google.com') &&
    /gmail\s+forwarding\s+confirmation|requested\s+to\s+automatically\s+forward\s+mail/i.test(
      combined
    )
  ) {
    provider = 'gmail';
  } else if (
    (fromAddress.endsWith('@microsoft.com') || fromAddress.endsWith('@outlook.com')) &&
    /forwarding/i.test(combined) &&
    /(?:confirm|verification\s+code|verify)/i.test(combined)
  ) {
    provider = 'outlook';
  } else if (
    params.targetKind !== 'ar' &&
    /^(?:no-?reply|noreply|postmaster|mailer-daemon|support|accounts?)$/i.test(localPart) &&
    /\bforwarding\s+(?:confirmation|verification)\b/i.test(subject)
  ) {
    provider = 'other';
  }

  if (!provider) return null;

  const codeMatch = /(?:confirmation|verification)\s+code\s*[:#]?\s*([0-9]{6,12})\b/i.exec(
    combined
  );
  return {
    provider,
    fromAddress,
    subject: subject.slice(0, 200) || 'Forwarding verification',
    confirmationCode: codeMatch?.[1] ?? null,
    confirmationUrl: extractAllowlistedConfirmationUrl(text, senderAuthStatus),
    senderAuthStatus,
  };
}

async function recordForwardingVerification(
  db: AppDb,
  params: {
    organizationId: string;
    emailId: string;
    targetKind: InboundAliasKind;
    info: ForwardingVerificationInfo;
    now: Date;
  }
): Promise<{ duplicate: boolean }> {
  if (params.info.senderAuthStatus !== 'pass') {
    return { duplicate: false };
  }
  const enq = await enqueueAutopilotJob(db, {
    organizationId: params.organizationId,
    jobType: 'inbound_forwarding_verify',
    idempotencyKey: `inbound_fwd_verify:${params.emailId}`,
    payloadJson: {
      emailId: params.emailId,
      targetKind: params.targetKind,
      provider: params.info.provider,
    },
    now: params.now,
  });
  if (!enq.created) {
    return { duplicate: true };
  }

  await db
    .update(schema.autopilotJobs)
    .set({
      status: 'completed',
      completedAt: params.now,
      updatedAt: params.now,
    })
    .where(eq(schema.autopilotJobs.id, enq.job.id));

  const auditRow = await writeAuditLog({
    organizationId: params.organizationId,
    actorType: 'webhook',
    actorRole: 'system',
    action: 'autopilot.forwarding_verification_received',
    entityType: 'inbound_verification',
    entityId: params.emailId,
    diff: {
      provider: params.info.provider,
      targetKind: params.targetKind,
      hasConfirmationCode: Boolean(params.info.confirmationCode),
      hasConfirmationUrl: Boolean(params.info.confirmationUrl),
      senderAuthStatus: params.info.senderAuthStatus,
    },
  });

  const providerLabel =
    params.info.provider === 'gmail'
      ? 'Gmail'
      : params.info.provider === 'outlook'
        ? 'Outlook'
        : 'Email';
  const targetLabel = params.targetKind === 'ar' ? 'AR reply' : 'invoice intake';
  const reasoning = params.info.confirmationCode
    ? `Captured ${providerLabel} auto-forwarding confirmation code for ${targetLabel} without creating a draft or pausing reminders.`
    : `Captured ${providerLabel} auto-forwarding verification email for ${targetLabel} without creating a draft or pausing reminders.`;

  await db.insert(schema.agentActions).values({
    organizationId: params.organizationId,
    actionType: 'inbound.forwarding_verification_received',
    entityType: 'inbound_verification',
    entityId: params.emailId,
    trustMode: 'deterministic',
    reasoning,
    evidenceRefsJson: {
      provider: params.info.provider,
      targetKind: params.targetKind,
      fromAddress: params.info.fromAddress,
      subject: params.info.subject,
      confirmationCode: params.info.confirmationCode,
      confirmationUrl: params.info.confirmationUrl,
      senderAuthStatus: params.info.senderAuthStatus,
      receivedAt: params.now.toISOString(),
    },
    auditLogId: auditRow.id,
    status: 'executed',
    createdAt: params.now,
  });

  return { duplicate: false };
}

export interface ParsedInboundRoutingAddress {
  kind: InboundAliasKind;
  slug: string;
  hmac: string;
  address: string;
}

let ephemeralDevInboundSecret: string | null = null;

function isStrictInboundRuntime(): boolean {
  return process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL_ENV);
}

function getInboundRoutingSecret(): string {
  const secret =
    process.env.INBOUND_ROUTING_SECRET?.trim() ||
    process.env.RESEND_WEBHOOK_SECRET?.trim() ||
    process.env.BETTER_AUTH_SECRET?.trim() ||
    process.env.IP_HASH_PEPPER?.trim();

  if (isStrictInboundRuntime()) {
    if (!secret || secret.length < 16) {
      throw new Error(
        'Inbound routing secret must be configured with at least 16 characters (set INBOUND_ROUTING_SECRET).'
      );
    }
    return secret;
  }

  if (secret) return secret;

  if (
    process.env.NODE_ENV === 'test' &&
    process.env.VITEST === 'true' &&
    !process.env.VERCEL_ENV
  ) {
    return 'egretbill-dev-inbound';
  }

  if (!ephemeralDevInboundSecret) {
    ephemeralDevInboundSecret = randomBytes(32).toString('hex');
  }
  return ephemeralDevInboundSecret;
}

function getInboundRoutingSecrets(): string[] {
  const primary = getInboundRoutingSecret();
  const strict = isStrictInboundRuntime();
  const seen = new Set<string>([primary]);
  const singlePrev = process.env.INBOUND_ROUTING_PREVIOUS_SECRET?.trim();
  if (singlePrev && (!strict || singlePrev.length >= 16)) {
    seen.add(singlePrev);
  }
  const multiPrev = process.env.INBOUND_ROUTING_PREVIOUS_SECRETS;
  if (multiPrev) {
    for (const part of multiPrev.split(',')) {
      const trimmed = part.trim();
      if (trimmed && (!strict || trimmed.length >= 16)) {
        seen.add(trimmed);
      }
    }
  }
  return Array.from(seen);
}

function getAllowedInboundDomains(): string[] {
  const domains = new Set<string>(['egretbill.com', 'mail.egretbill.com']);
  const explicitInbound = process.env.RESEND_INBOUND_DOMAIN?.trim().toLowerCase();
  if (explicitInbound) {
    domains.add(explicitInbound);
  }
  const envDomain = process.env.RESEND_EMAIL_DOMAIN?.trim().toLowerCase();
  if (envDomain) {
    domains.add(envDomain);
    if (envDomain.startsWith('mail.') && envDomain.length > 5) {
      domains.add(envDomain.slice(5));
    }
  }
  return Array.from(domains);
}

export function computeInboundAliasHmac(
  kind: InboundAliasKind,
  slug: string,
  secretOverride?: string
): string {
  return createHmac('sha256', secretOverride ?? getInboundRoutingSecret())
    .update(`inbound_alias:${kind}:${slug.toLowerCase()}`, 'utf8')
    .digest('hex')
    .slice(0, 12);
}

export function buildOrgInboundAddress(
  kind: InboundAliasKind,
  slug: string
): string {
  // egretbill.com holds the live Resend inbound MX; mail.egretbill.com is outbound-only
  const explicitInbound = process.env.RESEND_INBOUND_DOMAIN?.trim().toLowerCase();
  const envDomain = process.env.RESEND_EMAIL_DOMAIN?.trim().toLowerCase();
  const derivedDomain =
    envDomain && envDomain.startsWith('mail.') && envDomain.length > 5
      ? envDomain.slice(5)
      : envDomain;
  const domain = explicitInbound || derivedDomain || 'egretbill.com';
  const safeSlug = slug.trim().toLowerCase();
  const hmac = computeInboundAliasHmac(kind, safeSlug);
  return `${kind}+${safeSlug}.${hmac}@${domain}`;
}

export function parseInboundRoutingAddress(
  recipients: readonly string[]
): ParsedInboundRoutingAddress | null {
  const allowedDomains = getAllowedInboundDomains();
  for (const raw of recipients) {
    const bare = extractBareEmail(raw || '');
    const atIdx = bare.lastIndexOf('@');
    if (atIdx <= 0) continue;
    const localPart = bare.slice(0, atIdx);
    const domain = bare.slice(atIdx + 1);
    if (!allowedDomains.includes(domain)) continue;

    const match = /^(bill|ar)\+([a-z0-9_-]{3,48})\.([0-9a-f]{12})$/i.exec(localPart);
    if (!match) continue;

    const kind = match[1].toLowerCase() as InboundAliasKind;
    const slug = match[2].toLowerCase();
    const providedHmac = match[3].toLowerCase();
    const b = Buffer.from(providedHmac, 'utf8');
    for (const secret of getInboundRoutingSecrets()) {
      const expectedHmac = computeInboundAliasHmac(kind, slug, secret);
      const a = Buffer.from(expectedHmac, 'utf8');
      if (a.length === b.length && timingSafeEqual(a, b)) {
        return { kind, slug, hmac: providedHmac, address: bare };
      }
    }
  }
  return null;
}

function splitTopLevelComma(raw: string): string[] {
  const entries: string[] = [];
  let inQuotes = false;
  let parenDepth = 0;
  let start = 0;

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === '\\' && i + 1 < raw.length) {
      i += 1;
      continue;
    }
    if (inQuotes) {
      if (ch === '"') inQuotes = false;
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      continue;
    }
    if (ch === '(') {
      parenDepth += 1;
      continue;
    }
    if (ch === ')') {
      if (parenDepth > 0) parenDepth -= 1;
      continue;
    }
    if (ch === ',' && parenDepth === 0) {
      entries.push(raw.slice(start, i));
      start = i + 1;
    }
  }
  entries.push(raw.slice(start));
  return entries;
}

function stripRfc8601CommentsAndQuotes(raw: string): string {
  let out = '';
  let inQuotes = false;
  let parenDepth = 0;

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === '\\' && (inQuotes || parenDepth > 0) && i + 1 < raw.length) {
      i += 1;
      continue;
    }
    if (inQuotes) {
      if (ch === '"') {
        inQuotes = false;
        out += ' ';
      }
      continue;
    }
    if (parenDepth > 0) {
      if (ch === '(') {
        parenDepth += 1;
      } else if (ch === ')') {
        parenDepth -= 1;
        if (parenDepth === 0) out += ' ';
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      out += ' ';
      continue;
    }
    if (ch === '(') {
      parenDepth = 1;
      out += ' ';
      continue;
    }
    out += ch;
  }

  return out;
}

export function extractSenderAuthStatus(
  headers?:
    | Record<string, string | string[] | undefined>
    | Array<{ name?: string; value?: string }>
    | null
): SenderAuthStatus {
  if (!headers) return 'unknown';

  const authResultsValues: string[] = [];
  if (Array.isArray(headers)) {
    for (const h of headers) {
      if (h?.name?.toLowerCase() === 'authentication-results' && typeof h.value === 'string') {
        authResultsValues.push(h.value);
      }
    }
  } else {
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() !== 'authentication-results') continue;
      if (typeof v === 'string') authResultsValues.push(v);
      else if (Array.isArray(v)) {
        for (const item of v) {
          if (typeof item === 'string') authResultsValues.push(item);
        }
      }
    }
  }

  if (authResultsValues.length === 0) {
    return 'unknown';
  }

  // Inspect ALL Authentication-Results header values and ALL top-level comma segments
  // while unfolding RFC 5322 continuation lines (`\r\n ` / `\r\n\t`) and discarding
  // any injected unindented newlines within a header value.
  const allowedAuthServIds = (process.env.INBOUND_AUTHSERV_ID ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  interface ParsedAuthEntry {
    authServId: string;
    hasFail: boolean;
    passed: boolean;
  }

  const parsedEntries: ParsedAuthEntry[] = [];
  for (const rawVal of authResultsValues) {
    const unfolded = rawVal
      .split(/\r?\n(?![ \t])/)[0]
      .replace(/\r?\n[ \t]+/g, ' ');
    for (const segment of splitTopLevelComma(unfolded)) {
      const trimmedSegment = segment.trim();
      if (!trimmedSegment) continue;
      const sanitizedEntry = stripRfc8601CommentsAndQuotes(trimmedSegment).toLowerCase();
      const clauses = sanitizedEntry.split(';');
      const authServId = (clauses[0] ?? '').trim().split(/\s+/)[0] ?? '';

      let hasFail = false;
      let spfPass = false;
      let dkimPass = false;
      let dmarcPass = false;

      for (const clause of clauses.slice(1)) {
        const tokens = clause.trim().split(/\s+/);
        for (const token of tokens) {
          const m = /^(spf|dkim|dmarc)=([a-z0-9_-]+)$/.exec(token);
          if (!m) continue;
          const method = m[1];
          const result = m[2];
          if (
            result === 'fail' ||
            result === 'softfail' ||
            result === 'permerror' ||
            result === 'temperror'
          ) {
            hasFail = true;
          } else if (result === 'pass') {
            if (method === 'spf') spfPass = true;
            else if (method === 'dkim') dkimPass = true;
            else if (method === 'dmarc') dmarcPass = true;
          }
        }
      }

      parsedEntries.push({
        authServId,
        hasFail,
        // Fail closed unless DMARC explicitly passes alongside SPF or DKIM
        passed: !hasFail && dmarcPass && (spfPass || dkimPass),
      });
    }
  }

  if (parsedEntries.length === 0) {
    return 'unknown';
  }

  if (allowedAuthServIds.length > 0) {
    const matching = parsedEntries.filter(
      (entry) => entry.authServId && allowedAuthServIds.includes(entry.authServId)
    );
    if (matching.length === 0) return 'unknown';
    if (matching.some((entry) => entry.hasFail)) return 'fail';
    if (matching.every((entry) => entry.passed)) return 'pass';
    return 'unknown';
  }

  // When INBOUND_AUTHSERV_ID is unset, require ALL present entries to agree on pass
  // and return 'fail' if ANY entry indicates failure.
  if (parsedEntries.some((entry) => entry.hasFail)) return 'fail';
  if (parsedEntries.every((entry) => entry.passed)) return 'pass';
  return 'unknown';
}

const MAX_STRIP_HTML_BYTES = 100 * 1024;

export function stripHtmlToPlainText(rawHtml: string): string {
  const boundedHtml =
    rawHtml.length > MAX_STRIP_HTML_BYTES
      ? rawHtml.slice(0, MAX_STRIP_HTML_BYTES)
      : rawHtml;
  const safeHtml = sanitizeInboundEmailHtml(boundedHtml);
  return safeHtml
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function ensureOrgInboundSlug(
  db: DbOrTx,
  organizationId: string
): Promise<string> {
  const [org] = await db
    .select({
      id: schema.organization.id,
      slug: schema.organization.slug,
      inboundAddressSlug: schema.organization.inboundAddressSlug,
    })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);

  if (!org) {
    throw new Error(`Organization not found: ${organizationId}`);
  }
  if (org.inboundAddressSlug) {
    return org.inboundAddressSlug;
  }

  const base = org.slug
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  const candidate =
    base.length >= 3
      ? `${base}-${randomBytes(3).toString('hex')}`
      : `org-${randomBytes(5).toString('hex')}`;

  const [updated] = await db
    .update(schema.organization)
    .set({
      inboundAddressSlug: candidate,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(schema.organization.id, organizationId),
        isNull(schema.organization.inboundAddressSlug)
      )
    )
    .returning({ inboundAddressSlug: schema.organization.inboundAddressSlug });

  if (updated?.inboundAddressSlug) {
    return updated.inboundAddressSlug;
  }

  const [reread] = await db
    .select({ inboundAddressSlug: schema.organization.inboundAddressSlug })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  return reread?.inboundAddressSlug || candidate;
}

export interface HandleArReplyResult {
  handled: boolean;
  duplicate?: boolean;
  reason?: string;
  organizationId?: string;
  pausedInvoiceIds?: string[];
  threadId?: string;
  senderAuthStatus?: SenderAuthStatus;
  forwardingVerification?: boolean;
}

/**
 * Deterministic auto-pause on ANY direct client email reply routed to
 * `ar+{slug}.{hmac12}@mail.egretbill.com` — halts reminders immediately
 * before any AI classification runs.
 */
export async function handleArInboundEmailReply(
  db: AppDb,
  params: {
    routing: ParsedInboundRoutingAddress;
    emailId: string;
    from: string;
    subject: string;
    text?: string | null;
    html?: string | null;
    headers?: Record<string, string | string[] | undefined> | Array<{ name?: string; value?: string }> | null;
    now?: Date;
  }
): Promise<HandleArReplyResult> {
  const now = params.now ?? new Date();
  const [org] = await db
    .select()
    .from(schema.organization)
    .where(eq(schema.organization.inboundAddressSlug, params.routing.slug))
    .limit(1);

  if (!org) {
    return { handled: false, reason: 'org_not_found' };
  }

  const effectivePlan = getEffectivePlan(org, now);
  if (!getEntitlements(effectivePlan).autopilot) {
    return {
      handled: false,
      reason: 'plan_required',
      organizationId: org.id,
    };
  }

  const senderEmail = stripNullBytes(extractBareEmail(params.from || ''));
  const senderAuthStatus = extractSenderAuthStatus(params.headers);
  const subject = stripNullBytes(params.subject || '(no subject)')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, 200) || '(no subject)';
  const sanitizedText = stripSensitiveTaxIds(
    stripNullBytes(
      params.text?.trim() ||
        (params.html ? stripHtmlToPlainText(params.html) : '')
    )
  ).slice(0, 12_000);

  if (senderAuthStatus === 'fail') {
    await writeAuditLog({
      organizationId: org.id,
      actorType: 'webhook',
      actorRole: 'system',
      action: 'autopilot.inbound_sender_auth_failed',
      entityType: 'inbound_email',
      entityId: params.emailId,
      diff: { targetKind: 'ar', senderAuthStatus },
    });
    return {
      handled: false,
      reason: 'sender_auth_failed',
      organizationId: org.id,
      senderAuthStatus,
    };
  }

  const verification =
    senderAuthStatus === 'pass'
      ? detectForwardingVerificationEmail({
          from: params.from || '',
          subject,
          text: sanitizedText,
          senderAuthStatus,
          targetKind: 'ar',
        })
      : null;
  if (verification) {
    await recordForwardingVerification(db, {
      organizationId: org.id,
      emailId: params.emailId,
      targetKind: 'ar',
      info: verification,
      now,
    });
    return {
      handled: true,
      organizationId: org.id,
      forwardingVerification: true,
      senderAuthStatus,
    };
  }

  // Match open invoices in THIS org where senderEmail owns the invoice (snapshot or client record)
  const openInvoices = await db
    .select({
      id: schema.invoices.id,
      invoiceNumber: schema.invoices.invoiceNumber,
      clientId: schema.invoices.clientId,
      clientSnapshot: schema.invoices.clientSnapshot,
      clientEmail: schema.clients.email,
      reminderEnabled: schema.invoices.reminderEnabled,
    })
    .from(schema.invoices)
    .leftJoin(
      schema.clients,
      and(
        eq(schema.invoices.clientId, schema.clients.id),
        eq(schema.clients.organizationId, org.id)
      )
    )
    .where(
      and(
        eq(schema.invoices.organizationId, org.id),
        inArray(schema.invoices.status, ['Sent', 'Viewed', 'Overdue']),
        isNull(schema.invoices.voidedAt),
        gt(schema.invoices.balanceDueMu, 0)
      )
    );

  const subjectUpper = subject.toUpperCase();
  const clientOpenInvoices = openInvoices.filter((inv) => {
    if (!senderEmail) return false;
    const snapshotEmail = (inv.clientSnapshot?.email || '').trim().toLowerCase();
    const recordEmail = (inv.clientEmail || '').trim().toLowerCase();
    return snapshotEmail === senderEmail || recordEmail === senderEmail;
  });

  const escapeRegExp = (raw: string): string =>
    raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const hasInvoiceNumberHit = (textUpper: string, invoiceNumber: string): boolean => {
    const num = invoiceNumber.trim().toUpperCase();
    if (num.length < 3) return false;
    const re = new RegExp(`(?<![A-Z0-9])${escapeRegExp(num)}(?![A-Z0-9])`);
    return re.test(textUpper);
  };

  const numMatchedInvoices = clientOpenInvoices.filter((inv) =>
    hasInvoiceNumberHit(subjectUpper, inv.invoiceNumber)
  );
  const matched =
    numMatchedInvoices.length > 0 ? numMatchedInvoices : clientOpenInvoices;

  const canAutoPause = senderAuthStatus === 'pass';
  const primaryInv = matched[0] ?? null;
  const pausedInvoiceIds = canAutoPause ? matched.map((inv) => inv.id) : [];
  const providerMessageId = stripNullBytes(params.emailId || '').trim();

  const outcome = await db.transaction(async (tx) => {
    await withOrgScope(org.id, tx).lockOrgForUpdate();

    if (providerMessageId) {
      const [existingMsg] = await tx
        .select({
          id: schema.arThreadMessages.id,
          threadId: schema.arThreadMessages.threadId,
        })
        .from(schema.arThreadMessages)
        .where(
          and(
            eq(schema.arThreadMessages.organizationId, org.id),
            eq(schema.arThreadMessages.providerMessageId, providerMessageId)
          )
        )
        .limit(1);
      if (existingMsg) {
        return { duplicate: true as const, threadId: existingMsg.threadId };
      }
    }

    if (pausedInvoiceIds.length > 0) {
      await tx
        .update(schema.invoices)
        .set({
          reminderEnabled: false,
          updatedAt: now,
        })
        .where(
          and(
            eq(schema.invoices.organizationId, org.id),
            inArray(schema.invoices.id, pausedInvoiceIds)
          )
        );
    } else if (primaryInv) {
      // Serialize concurrent thread creation on the same invoice when reminders aren't updated
      await tx
        .select({ id: schema.invoices.id })
        .from(schema.invoices)
        .where(
          and(
            eq(schema.invoices.organizationId, org.id),
            eq(schema.invoices.id, primaryInv.id)
          )
        )
        .for('update');
    }

    const existingThreads = primaryInv
      ? await tx
          .select()
          .from(schema.arInboxThreads)
          .where(
            and(
              eq(schema.arInboxThreads.organizationId, org.id),
              eq(schema.arInboxThreads.invoiceId, primaryInv.id)
            )
          )
          .orderBy(asc(schema.arInboxThreads.createdAt))
          .for('update')
          .limit(1)
      : [];

    let thread = existingThreads[0] ?? null;
    if (thread) {
      const keepDisputed = thread.status === 'disputed';
      const keepClosedUnverified =
        !canAutoPause &&
        (thread.status === 'resolved' ||
          thread.status === 'ignored' ||
          thread.status === 'snoozed');
      const nextStatus = keepDisputed
        ? 'disputed'
        : keepClosedUnverified
          ? thread.status
          : 'open';
      const nextPaused = keepDisputed
        ? true
        : canAutoPause
          ? true
          : thread.autoRemindersPaused;
      [thread] = await tx
        .update(schema.arInboxThreads)
        .set({
          status: nextStatus,
          autoRemindersPaused: nextPaused,
          pauseReason: keepDisputed
            ? thread.pauseReason || 'Auto-paused on client email reply'
            : canAutoPause
              ? 'Auto-paused on client email reply'
              : thread.pauseReason,
          lastIntent: thread.lastIntent || 'client_reply',
          lastMessageAt: now,
          updatedAt: now,
        })
        .where(eq(schema.arInboxThreads.id, thread.id))
        .returning();
    } else {
      [thread] = await tx
        .insert(schema.arInboxThreads)
        .values({
          organizationId: org.id,
          invoiceId: primaryInv?.id ?? null,
          clientId: primaryInv?.clientId ?? null,
          clientEmail: senderEmail,
          subject,
          status: 'open',
          lastIntent: 'client_reply',
          autoRemindersPaused: canAutoPause,
          pauseReason: canAutoPause ? 'Auto-paused on client email reply' : null,
          lastMessageAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
    }

    await tx.insert(schema.arThreadMessages).values({
      organizationId: org.id,
      threadId: thread.id,
      direction: 'inbound',
      channel: 'email',
      providerMessageId: providerMessageId || params.emailId,
      fromAddress: senderEmail,
      sanitizedText,
      intentClassification: 'client_reply',
      replyStatus: 'none',
      createdAt: now,
    });

    const actionName =
      pausedInvoiceIds.length > 0 ? 'ar.auto_pause_on_reply' : 'ar.reply_logged';
    const reasoning =
      pausedInvoiceIds.length > 0
        ? `Paused automated reminders on ${pausedInvoiceIds.length} open invoice(s) immediately upon receiving client reply.`
        : canAutoPause
          ? 'Logged client reply in AR Inbox with auto-pause enabled (no matching open invoices).'
          : 'Logged client reply in AR Inbox; auto-pause was skipped because sender authentication was unverified.';

    const auditRow = await writeAuditLog(
      {
        organizationId: org.id,
        actorType: 'webhook',
        actorRole: 'system',
        action: actionName,
        entityType: 'ar_inbox_thread',
        entityId: thread.id,
        diff: {
          emailId: params.emailId,
          senderAuthStatus,
          pausedInvoiceCount: pausedInvoiceIds.length,
          invoiceId: primaryInv?.id ?? null,
        },
      },
      tx
    );

    await tx.insert(schema.agentActions).values({
      organizationId: org.id,
      actionType: actionName,
      entityType: 'ar_inbox_thread',
      entityId: thread.id,
      trustMode: 'deterministic',
      reasoning,
      evidenceRefsJson: {
        emailId: params.emailId,
        pausedInvoiceIds,
        senderAuthStatus,
      },
      undoPayloadJson:
        pausedInvoiceIds.length > 0
          ? { resumeInvoiceIds: pausedInvoiceIds, threadId: thread.id }
          : null,
      auditLogId: auditRow.id,
      status: 'executed',
      createdAt: now,
    });

    return { duplicate: false as const, threadId: thread.id };
  });

  if (outcome.duplicate) {
    return {
      handled: true,
      duplicate: true,
      organizationId: org.id,
      pausedInvoiceIds: [],
      threadId: outcome.threadId,
      senderAuthStatus,
    };
  }

  return {
    handled: true,
    organizationId: org.id,
    pausedInvoiceIds,
    threadId: outcome.threadId,
    senderAuthStatus,
  };
}

export const ALLOWED_INBOUND_BILL_MIMES = new Set<string>([
  'application/pdf',
  'text/plain',
  'text/html',
  'image/png',
  'image/jpeg',
]);
export const MAX_INBOUND_BILL_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_INBOUND_BILL_DRAFTS_PER_DAY = 50;

export interface InboundBillAttachmentMeta {
  filename?: string | null;
  contentType?: string | null;
  content_type?: string | null;
  size?: number | null;
}

export interface HandleBillInboundResult {
  handled: boolean;
  duplicate?: boolean;
  reason?: string;
  organizationId?: string;
  draftId?: string;
  reviewStatus?: 'pending' | 'auto_queued';
  scheduledSendJobId?: string | null;
  failedGates?: string[];
  senderAuthStatus?: SenderAuthStatus;
  forwardingVerification?: boolean;
}

/**
 * Forward-to-Invoice handler for `bill+{slug}.{hmac12}@mail.egretbill.com`.
 * Enforces kill switches, daily cap (50/day), MIME allowlist, 10 MB attachment ceiling,
 * SPF/DKIM/DMARC auth check, deterministic math recomputation, and all 6 Trust Dial gates.
 */
export async function handleBillInboundEmail(
  db: AppDb,
  params: {
    routing: ParsedInboundRoutingAddress;
    emailId: string;
    from: string;
    subject: string;
    text?: string | null;
    html?: string | null;
    headers?: Record<string, string | string[] | undefined> | Array<{ name?: string; value?: string }> | null;
    attachments?: readonly InboundBillAttachmentMeta[] | null;
    appOrigin?: string;
    now?: Date;
  }
): Promise<HandleBillInboundResult> {
  if (
    process.env.AUTOPILOT_GLOBAL_KILL === 'true' ||
    process.env.AUTOPILOT_DISABLE_INBOUND === 'true'
  ) {
    return { handled: false, reason: 'kill_switch' };
  }

  const now = params.now ?? new Date();
  const [org] = await db
    .select()
    .from(schema.organization)
    .where(eq(schema.organization.inboundAddressSlug, params.routing.slug))
    .limit(1);
  if (!org) {
    return { handled: false, reason: 'org_not_found' };
  }

  const effectivePlan = getEffectivePlan(org, now);
  if (!getEntitlements(effectivePlan).autopilot) {
    return {
      handled: false,
      reason: 'plan_required',
      organizationId: org.id,
    };
  }

  const senderEmail = stripNullBytes(extractBareEmail(params.from || ''));
  const senderAuthStatus = extractSenderAuthStatus(params.headers);
  const subject = stripNullBytes(params.subject || 'Forwarded invoice draft')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, 200) || 'Forwarded invoice draft';
  const sanitizedText = stripSensitiveTaxIds(
    stripNullBytes(
      params.text?.trim() ||
        (params.html ? stripHtmlToPlainText(params.html) : '')
    )
  ).slice(0, 12_000);

  if (senderAuthStatus === 'fail') {
    await writeAuditLog({
      organizationId: org.id,
      actorType: 'webhook',
      actorRole: 'system',
      action: 'autopilot.inbound_sender_auth_failed',
      entityType: 'inbound_email',
      entityId: params.emailId,
      diff: { targetKind: 'bill', senderAuthStatus },
    });
    return {
      handled: false,
      reason: 'sender_auth_failed',
      organizationId: org.id,
      senderAuthStatus,
    };
  }

  const verification =
    senderAuthStatus === 'pass'
      ? detectForwardingVerificationEmail({
          from: params.from || '',
          subject,
          text: sanitizedText,
          senderAuthStatus,
          targetKind: 'bill',
        })
      : null;
  if (verification) {
    const recorded = await recordForwardingVerification(db, {
      organizationId: org.id,
      emailId: params.emailId,
      targetKind: 'bill',
      info: verification,
      now,
    });
    return {
      handled: true,
      organizationId: org.id,
      forwardingVerification: true,
      ...(recorded.duplicate ? { duplicate: true } : {}),
      senderAuthStatus,
    };
  }

  const startOfUtcDay = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );

  // Per-org daily cap (50/day), counting both created inbound drafts and ingest jobs
  // so repeated 502/extraction failures cannot bypass the daily ceiling.
  const [[dailyDraftRow], [dailyJobRow]] = await Promise.all([
    db
      .select({ total: count() })
      .from(schema.inboundDrafts)
      .where(
        and(
          eq(schema.inboundDrafts.organizationId, org.id),
          eq(schema.inboundDrafts.sourceChannel, 'email'),
          gte(schema.inboundDrafts.createdAt, startOfUtcDay)
        )
      ),
    db
      .select({ total: count() })
      .from(schema.autopilotJobs)
      .where(
        and(
          eq(schema.autopilotJobs.organizationId, org.id),
          eq(schema.autopilotJobs.jobType, 'inbound_bill_ingest'),
          gte(schema.autopilotJobs.createdAt, startOfUtcDay)
        )
      ),
  ]);
  const dailyInboundCount = Math.max(
    Number(dailyDraftRow?.total ?? 0),
    Number(dailyJobRow?.total ?? 0)
  );
  if (dailyInboundCount >= MAX_INBOUND_BILL_DRAFTS_PER_DAY) {
    return { handled: false, reason: 'daily_cap_reached', organizationId: org.id };
  }

  // MIME allowlist & 10 MB total attachment ceiling
  const attachments = Array.isArray(params.attachments) ? params.attachments : [];
  let totalBytes = 0;
  for (const att of attachments) {
    const rawMime = (att.contentType || att.content_type || '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    if (!rawMime || !ALLOWED_INBOUND_BILL_MIMES.has(rawMime)) {
      await writeAuditLog({
        organizationId: org.id,
        actorType: 'webhook',
        actorRole: 'system',
        action: 'autopilot.inbound_attachment_rejected',
        entityType: 'inbound_email',
        entityId: params.emailId,
        diff: { reason: 'disallowed_mime', mime: rawMime || 'unknown' },
      });
      return { handled: false, reason: 'attachment_rejected', organizationId: org.id };
    }
    const size = Math.max(0, Number(att.size ?? 0));
    totalBytes += Number.isFinite(size) ? size : 0;
  }
  if (totalBytes > MAX_INBOUND_BILL_ATTACHMENT_BYTES) {
    await writeAuditLog({
      organizationId: org.id,
      actorType: 'webhook',
      actorRole: 'system',
      action: 'autopilot.inbound_attachment_rejected',
      entityType: 'inbound_email',
      entityId: params.emailId,
      diff: { reason: 'size_limit_exceeded', totalBytes },
    });
    return { handled: false, reason: 'attachment_rejected', organizationId: org.id };
  }

  // Durable idempotency via autopilot_jobs unique key
  const ingestEnq = await enqueueAutopilotJob(db, {
    organizationId: org.id,
    jobType: 'inbound_bill_ingest',
    idempotencyKey: `inbound_bill:${params.emailId}`,
    payloadJson: { emailId: params.emailId, slug: params.routing.slug },
    now,
  });
  if (!ingestEnq.created) {
    return { handled: true, duplicate: true, organizationId: org.id };
  }

  const [authorizedMember] = senderEmail
    ? await db
        .select({
          memberId: schema.member.id,
          role: schema.member.role,
          userId: schema.user.id,
          emailVerified: schema.user.emailVerified,
        })
        .from(schema.member)
        .innerJoin(schema.user, eq(schema.member.userId, schema.user.id))
        .where(
          and(
            eq(schema.member.organizationId, org.id),
            sql`lower(${schema.user.email}) = ${senderEmail}`
          )
        )
        .limit(1)
    : [];

  const senderIsAuthorizedMember = Boolean(
    authorizedMember &&
      authorizedMember.emailVerified &&
      isOrgRole(authorizedMember.role) &&
      hasPermission(authorizedMember.role, 'invoice:write_draft') &&
      hasPermission(authorizedMember.role, 'invoice:send')
  );

  const [profile] = await db
    .select()
    .from(schema.businessProfiles)
    .where(
      and(
        eq(schema.businessProfiles.organizationId, org.id),
        eq(schema.businessProfiles.isDefault, true)
      )
    )
    .limit(1);

  const fallbackCurrency = profile?.defaultCurrency?.trim() || 'USD';
  const fallbackTaxRate = profile ? profile.defaultTaxRateBps / 100 : 0;

  let preview: Awaited<ReturnType<typeof extractAndComputeDraft>>;
  try {
    let canUseLlm = senderAuthStatus === 'pass' && senderIsAuthorizedMember;
    if (canUseLlm) {
      try {
        await enforceDailyLlmQuota({
          organizationId: org.id,
          effectivePlan,
          subscriptionStatus: org.subscriptionStatus,
        });
      } catch (quotaErr) {
        if (quotaErr instanceof ApiError && quotaErr.status === 429) {
          canUseLlm = false;
        } else {
          throw quotaErr;
        }
      }
    }

    if (canUseLlm) {
      preview = await extractAndComputeDraft({
        rawText: sanitizedText || subject,
        subject,
        fromAddress: senderEmail,
        fallbackCurrency,
        fallbackTaxRate,
        allowDeterministicFallback: true,
      });
    } else {
      // Never invoke external LLM APIs for unauthenticated, external non-member, or over-quota senders;
      // parse locally with deterministic Smart Paste so drafts remain available for Co-Pilot review.
      const sourceText = sanitizedText || subject;
      const parsed = parseSmartPasteText(sourceText);
      const statedTotalRaw = extractStatedTotalRaw(sourceText);
      const rawEmail = parsed.clientEmail?.trim() ?? null;
      const safeClientEmail =
        rawEmail && !CONTROL_CHARS_RE.test(rawEmail) && SINGLE_EMAIL_RE.test(rawEmail)
          ? rawEmail
          : null;
      const deterministicExtracted: ExtractedInvoiceDraft = {
        clientName: parsed.clientName ?? null,
        clientEmail: safeClientEmail,
        clientCompany: null,
        poNumber: parsed.poNumber ?? null,
        currencyCode: resolveValidCurrencyCode(parsed.currencyCode, fallbackCurrency),
        dueDate: null,
        paymentTerms: parsed.paymentTerms ?? null,
        taxRatePercent: parsed.taxRate ?? fallbackTaxRate ?? null,
        notes: parsed.notes ?? null,
        statedTotalRaw,
        lineItems: parsed.lineItems.map((li) => ({
          description: li.description,
          quantity: li.quantity,
          unitType: li.unitType || 'item',
          unitPrice: li.unitPrice,
          taxable: true,
        })),
        fieldConfidenceBps: {},
        overallConfidenceBps: parsed.lineItems.length > 0 ? 4900 : 3000,
        isChangeOrder: false,
      };
      preview = buildDeterministicPreview(deterministicExtracted, {
        extractionMode: 'deterministic_fallback',
        modelName: 'smart_paste_deterministic',
        fallbackCurrency,
        fallbackTaxRate,
      });
    }
  } catch (extractErr) {
    const isTerminalExtractError =
      extractErr instanceof ApiError &&
      extractErr.code !== 'service_unavailable' &&
      ((extractErr.status >= 400 && extractErr.status < 500) ||
        extractErr.code === 'validation_error');
    if (isTerminalExtractError) {
      // Non-transient validation/schema/4xx error: dead-letter the ingest job so Svix retries
      // do not amplify LLM spend and the attempt remains counted in the 50/day cap.
      await db
        .update(schema.autopilotJobs)
        .set({
          status: 'dead_letter',
          lastError: sanitizeErrorForLog(extractErr),
          updatedAt: now,
        })
        .where(eq(schema.autopilotJobs.id, ingestEnq.job.id))
        .catch(() => {});
      return {
        handled: false,
        reason: 'extraction_failed',
        organizationId: org.id,
        senderAuthStatus,
      };
    }
    // Release the queued ingest lock if extraction fails transiently (e.g. 503 or 502 service_unavailable) so retries can proceed
    await db
      .delete(schema.autopilotJobs)
      .where(
        and(
          eq(schema.autopilotJobs.id, ingestEnq.job.id),
          eq(schema.autopilotJobs.status, 'queued')
        )
      )
      .catch(() => {});
    throw extractErr;
  }

  const draft = await db.transaction(async (tx) => {
    const [insertedDraft] = await tx
      .insert(schema.inboundDrafts)
      .values({
        organizationId: org.id,
        sourceChannel: 'email',
        sourceEmailId: params.emailId,
        fromAddress: senderEmail,
        subject,
        senderAuthStatus,
        rawSanitizedText: sanitizedText,
        extractedJson: preview.extracted as unknown as Record<string, unknown>,
        computedPreviewJson: {
          extractionMode: preview.extractionMode,
          modelName: preview.modelName,
          currencyCode: preview.currencyCode,
          taxRatePercent: preview.taxRatePercent,
          lineItems: preview.lineItems,
          subtotalMu: preview.subtotalMu,
          taxableSubtotalMu: preview.taxableSubtotalMu,
          taxTotalMu: preview.taxTotalMu,
          grandTotalMu: preview.grandTotalMu,
          statedTotalMu: preview.statedTotalMu,
        },
        statedVsComputedMismatch: preview.statedVsComputedMismatch,
        confidenceBps: preview.confidenceBps,
        reviewStatus: 'pending',
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    await tx
      .update(schema.autopilotJobs)
      .set({ status: 'completed', completedAt: now, updatedAt: now })
      .where(eq(schema.autopilotJobs.id, ingestEnq.job.id));

    return insertedDraft;
  });

  const [policy] = await db
    .select()
    .from(schema.autopilotPolicies)
    .where(eq(schema.autopilotPolicies.organizationId, org.id))
    .limit(1);

  const recipientEmail = (preview.extracted.clientEmail || '').trim().toLowerCase();
  const hasValidRecipientEmail =
    Boolean(recipientEmail) &&
    !CONTROL_CHARS_RE.test(recipientEmail) &&
    SINGLE_EMAIL_RE.test(recipientEmail);
  let reviewStatus: 'pending' | 'auto_queued' = 'pending';
  let scheduledSendJobId: string | null = null;
  let failedGates: string[] = [];

  if (policy) {
    const [savedClient] = hasValidRecipientEmail
      ? await db
          .select({ id: schema.clients.id })
          .from(schema.clients)
          .where(
            and(
              eq(schema.clients.organizationId, org.id),
              sql`lower(${schema.clients.email}) = ${recipientEmail}`
            )
          )
          .limit(1)
      : [];

    const [autoTodayRow] = await db
      .select({ total: count() })
      .from(schema.agentActions)
      .where(
        and(
          eq(schema.agentActions.organizationId, org.id),
          eq(schema.agentActions.trustMode, 'autopilot'),
          gte(schema.agentActions.createdAt, startOfUtcDay)
        )
      );

    const combinedDraftText = [
      preview.extracted.clientName,
      preview.extracted.clientCompany,
      preview.extracted.poNumber,
      preview.extracted.paymentTerms,
      preview.extracted.notes,
      ...preview.lineItems.map((li) => li.description),
    ]
      .filter(Boolean)
      .join('\n');

    const defaultCurrencyCode =
      profile?.defaultCurrency?.trim().toUpperCase() || 'USD';

    const gate = evaluateAutopilotGates({
      policy,
      moduleName: 'invoice_send',
      actionCategory: savedClient
        ? 'invoice_send_saved_client'
        : 'invoice_send_new_client',
      confidenceBps: preview.confidenceBps,
      extractionMode: preview.extractionMode,
      statedVsComputedMismatch: preview.statedVsComputedMismatch,
      validEntityFk: preview.lineItems.length > 0 && preview.grandTotalMu > 0,
      draftText: combinedDraftText,
      recipientEmail,
      recipientMatchedSavedClient: Boolean(savedClient),
      triggeredByEmail: true,
      senderAuthStatus,
      amountMu: preview.grandTotalMu,
      currencyCode: preview.currencyCode,
      defaultCurrencyCode,
      autoActionsToday: Number(autoTodayRow?.total ?? 0),
      emailSendingPaused: org.emailSendingPaused,
      moduleKillEnvVar: 'AUTOPILOT_DISABLE_INBOUND',
    });
    failedGates = [...gate.failedGates];
    if (!senderIsAuthorizedMember) {
      failedGates.push('sender_not_authorized_org_member');
    }
    if (getEffectivePlan(org, now) === 'free') {
      const freeInvCount = await withOrgScope(org.id, db).countInvoices();
      if (freeInvCount >= FREE_CLOUD_LIMITS.maxInvoices) {
        failedGates.push('free_tier_invoice_cap_reached');
      }
    }

    if (gate.allowed && Boolean(savedClient) && senderIsAuthorizedMember && authorizedMember) {
      const origin = (
        params.appOrigin ||
        process.env.NEXT_PUBLIC_APP_URL ||
        'https://www.egretbill.com'
      ).replace(/\/+$/, '');
      const todayIso = now.toISOString().slice(0, 10);

      const txOutcome = await db.transaction(async (tx) => {
        const scoped = withOrgScope(org.id, tx);
        const lockedOrg = await scoped.lockOrgForUpdate();
        if (!lockedOrg || lockedOrg.emailSendingPaused) {
          return { blockedReason: 'email_sending_paused' as const };
        }
        const effectivePlan = getEffectivePlan(lockedOrg, now);
        if (effectivePlan === 'free') {
          const invCount = await scoped.countInvoices();
          if (invCount >= FREE_CLOUD_LIMITS.maxInvoices) {
            return { blockedReason: 'free_tier_invoice_cap_reached' as const };
          }
        }
        const entitlements = getEntitlements(effectivePlan);
        if (!entitlements.email) {
          return { blockedReason: 'plan_required' as const };
        }

        const profileEmail = (profile?.email || '').trim().toLowerCase();
        let replyToVerified =
          !profileEmail || Boolean(profile?.emailVerified);
        if (!replyToVerified && profileEmail) {
          if (authorizedMember.emailVerified && senderEmail === profileEmail) {
            replyToVerified = true;
          } else {
            const [ownerRow] = await tx
              .select({ email: schema.user.email, emailVerified: schema.user.emailVerified })
              .from(schema.member)
              .innerJoin(schema.user, eq(schema.member.userId, schema.user.id))
              .where(
                and(
                  eq(schema.member.organizationId, org.id),
                  eq(schema.member.role, 'owner')
                )
              )
              .limit(1);
            if (ownerRow?.emailVerified && ownerRow.email.trim().toLowerCase() === profileEmail) {
              replyToVerified = true;
            }
          }
        }
        if (!replyToVerified) {
          return { blockedReason: 'reply_to_unverified' as const };
        }

        const dailyLimit = getDailyEmailLimit(lockedOrg.createdAt, now);
        const sentToday = await countEmailsSentToday(org.id, now, tx);
        if (sentToday >= dailyLimit) {
          return { blockedReason: 'daily_send_limit' as const };
        }

        const nextNum = await scoped.computeNextInvoiceNumber();
        const taxRateBps = Math.round(preview.taxRatePercent * 100);
        const taxRatePpm = Math.round(preview.taxRatePercent * 10_000);

        const previewCurrency = (preview.currencyCode || 'USD').trim().toUpperCase();
        const profileDefaultCurrency = (profile?.defaultCurrency || 'USD').trim().toUpperCase();
        const previewSymbol =
          previewCurrency === profileDefaultCurrency && profile?.defaultCurrencySymbol
            ? profile.defaultCurrencySymbol
            : CURRENCIES.find((c) => c.code === previewCurrency)?.symbol || previewCurrency;

        const safeDueDate =
          preview.extracted.dueDate && isValidIsoCalendarDate(preview.extracted.dueDate)
            ? preview.extracted.dueDate
            : null;

        const [createdInv] = await tx
          .insert(schema.invoices)
          .values({
            organizationId: org.id,
            createdByUserId: authorizedMember.userId,
            businessProfileId: profile?.id ?? null,
            clientId: savedClient?.id ?? null,
            invoiceNumber: nextNum,
            publicToken: generatePublicToken(),
            status: 'Draft',
            issueDate: todayIso,
            dueDate: safeDueDate,
            paymentTerms:
              preview.extracted.paymentTerms || profile?.defaultPaymentTerms || 'Net 15 Days',
            currencyCode: previewCurrency,
            currencySymbol: previewSymbol,
            clientSnapshot: {
              name: preview.extracted.clientName || 'Client',
              company: preview.extracted.clientCompany || undefined,
              email: recipientEmail,
              address: '',
            },
            issuerSnapshot: {
              name: profile?.name || org.name || '',
              ownerName: profile?.ownerName || '',
              email: profile?.email || '',
              phone: profile?.phone || '',
              website: profile?.website || '',
              address: profile?.address || '',
              taxId: profile?.taxId || '',
              documentType: 'invoice',
            },
            poNumber: preview.extracted.poNumber || '',
            paymentLink: profile?.defaultPaymentLink || '',
            terms: profile?.defaultTerms || '',
            taxRateBps,
            taxRatePpm,
            subtotalMu: preview.subtotalMu,
            taxableSubtotalMu: preview.taxableSubtotalMu,
            taxTotalMu: preview.taxTotalMu,
            grandTotalMu: preview.grandTotalMu,
            amountPaidMu: 0,
            balanceDueMu: preview.grandTotalMu,
            notes: preview.extracted.notes || '',
          })
          .returning();

        if (preview.lineItems.length > 0) {
          await tx.insert(schema.invoiceLineItems).values(
            preview.lineItems.map((li, idx) => ({
              invoiceId: createdInv.id,
              organizationId: org.id,
              position: idx,
              description: li.description || 'Service',
              quantityMilli: quantityToMilli(li.quantity || 1),
              unitType: li.unitType || 'item',
              unitPriceMu: toMinorUnits(li.unitPrice || 0, preview.currencyCode),
              discountMu: 0,
              taxable: li.taxable !== false,
            }))
          );
        }

        const scheduledFor = new Date(
          now.getTime() + CANCEL_BEFORE_SEND_DELAY_SECONDS * 1000
        );
        const [insertedJob] = await tx
          .insert(schema.autopilotJobs)
          .values({
            organizationId: org.id,
            jobType: 'delayed_invoice_send',
            status: 'queued',
            idempotencyKey: `delayed_send:${createdInv.id}`,
            payloadJson: {
              invoiceId: createdInv.id,
              draftId: draft.id,
              to: recipientEmail,
              appOrigin: origin,
            },
            scheduledFor,
            attempts: 0,
            maxAttempts: 5,
            createdAt: now,
            updatedAt: now,
          })
          .returning();

        await tx
          .update(schema.inboundDrafts)
          .set({
            reviewStatus: 'auto_queued',
            createdInvoiceId: createdInv.id,
            scheduledSendJobId: insertedJob.id,
            updatedAt: now,
          })
          .where(eq(schema.inboundDrafts.id, draft.id));

        const auditRow = await writeAuditLog(
          {
            organizationId: org.id,
            actorUserId: authorizedMember.userId,
            actorType: 'webhook',
            actorRole: authorizedMember.role,
            action: 'autopilot.inbound_bill_auto_queued',
            entityType: 'autopilot_job',
            entityId: insertedJob.id,
            diff: {
              draftId: draft.id,
              invoiceId: createdInv.id,
              grandTotalMu: preview.grandTotalMu,
              senderAuthStatus,
            },
          },
          tx
        );

        await tx.insert(schema.agentActions).values({
          organizationId: org.id,
          actionType: 'invoice.delayed_send_queued',
          entityType: 'autopilot_job',
          entityId: insertedJob.id,
          trustMode: 'autopilot',
          confidenceBps: preview.confidenceBps,
          reasoning:
            'All 6 Trust Dial gates passed; queued invoice with 10-minute Cancel-Before-Send safety window.',
          evidenceRefsJson: { draftId: draft.id, invoiceId: createdInv.id, senderAuthStatus },
          undoPayloadJson: { jobId: insertedJob.id, cancelWindow: true },
          auditLogId: auditRow.id,
          status: 'queued',
          createdAt: now,
        });

        return { blockedReason: null, job: insertedJob };
      });

      if (txOutcome.blockedReason) {
        failedGates = [...failedGates, txOutcome.blockedReason];
      } else {
        const publishedJob = await publishQueuedAutopilotJobToQStash(db, {
          job: txOutcome.job,
          workerUrl: `${origin}/api/webhooks/qstash/autopilot-worker`,
          delaySeconds: CANCEL_BEFORE_SEND_DELAY_SECONDS,
          now,
        });
        reviewStatus = 'auto_queued';
        scheduledSendJobId = publishedJob.id;
      }
    }
  }

  if (reviewStatus === 'pending') {
    const auditRow = await writeAuditLog({
      organizationId: org.id,
      actorType: 'webhook',
      actorRole: 'system',
      action: 'autopilot.inbound_bill_drafted',
      entityType: 'inbound_draft',
      entityId: draft.id,
      diff: {
        emailId: params.emailId,
        extractionMode: preview.extractionMode,
        statedVsComputedMismatch: preview.statedVsComputedMismatch,
        senderAuthStatus,
        failedGates,
      },
    });

    await db.insert(schema.agentActions).values({
      organizationId: org.id,
      actionType: 'autopilot.draft_created',
      entityType: 'inbound_draft',
      entityId: draft.id,
      trustMode: 'copilot',
      confidenceBps: preview.confidenceBps,
      reasoning:
        failedGates.length > 0
          ? `Held in Co-Pilot review queue (gates not satisfied: ${failedGates.join(', ')}).`
          : 'Forwarded email parsed into Co-Pilot draft awaiting 1-tap approval.',
      evidenceRefsJson: { emailId: params.emailId, failedGates, senderAuthStatus },
      auditLogId: auditRow.id,
      status: 'executed',
      createdAt: now,
    });
  }

  return {
    handled: true,
    organizationId: org.id,
    draftId: draft.id,
    reviewStatus,
    scheduledSendJobId,
    failedGates,
    senderAuthStatus,
  };
}
