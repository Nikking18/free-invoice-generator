import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { and, asc, count, eq, gte, inArray } from 'drizzle-orm';
import { getEffectivePlan, getEntitlements, type Plan } from '../entitlements';
import type { BusinessProfile, Invoice, InvoiceAttachment } from '../types';
import { ensureDbReady, type DbOrTx } from './db';
import * as schema from './db/schema';
import { applyIssuerSnapshot, serializeInvoice, serializeProfile } from './serializers';
import { sanitizeSafeUrl } from './schemas';
import { getObjectStorage } from './storage';

/**
 * Tiered daily email sending caps (anti-spam warm-up schedule):
 * - First 7 days after workspace creation: 20 emails/day
 * - Days 7–29: 100 emails/day
 * - Day 30+: 250 emails/day
 */
export function getDailyEmailLimit(orgCreatedAt: Date, now: Date = new Date()): number {
  const ageDays = Math.max(0, (now.getTime() - orgCreatedAt.getTime()) / 86_400_000);
  if (ageDays < 7) return 20;
  if (ageDays < 30) return 100;
  return 250;
}

export function utcStartOfDay(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
}

export async function countEmailsSentToday(
  organizationId: string,
  now: Date = new Date(),
  executor?: DbOrTx
): Promise<number> {
  const db = executor ?? (await ensureDbReady());
  const start = utcStartOfDay(now);
  const [row] = await db
    .select({ total: count() })
    .from(schema.invoiceDeliveries)
    .where(
      and(
        eq(schema.invoiceDeliveries.organizationId, organizationId),
        eq(schema.invoiceDeliveries.channel, 'email'),
        gte(schema.invoiceDeliveries.createdAt, start)
      )
    );
  return Number(row?.total ?? 0);
}

export async function countRecentBounces(
  organizationId: string,
  now: Date = new Date(),
  executor?: DbOrTx
): Promise<number> {
  const db = executor ?? (await ensureDbReady());
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const [row] = await db
    .select({ total: count() })
    .from(schema.invoiceDeliveries)
    .where(
      and(
        eq(schema.invoiceDeliveries.organizationId, organizationId),
        eq(schema.invoiceDeliveries.channel, 'email'),
        inArray(schema.invoiceDeliveries.status, ['bounced', 'complained']),
        gte(schema.invoiceDeliveries.updatedAt, since)
      )
    );
  return Number(row?.total ?? 0);
}

export function hashVerificationToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

export function sanitizePlainTextNote(raw: string | undefined): string {
  if (!raw) return '';
  // Strip any HTML tags and normalize whitespace for anti-phishing safety
  return raw
    .replace(/<[^>]*>/g, '')
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, 1000);
}

/**
 * Verifies Resend (Svix) webhook HMAC-SHA256 signatures using pure Node crypto.
 * Header format: svix-id, svix-timestamp, svix-signature ("v1,<base64> ...")
 */
export function verifyResendWebhookSignature(params: {
  rawBody: string;
  svixId: string | null;
  svixTimestamp: string | null;
  svixSignature: string | null;
  secret: string;
  nowSeconds?: number;
}): boolean {
  const { rawBody, svixId, svixTimestamp, svixSignature, secret } = params;
  if (!svixId || !svixTimestamp || !svixSignature || !secret) return false;

  const ts = Number(svixTimestamp);
  const nowSec = params.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > 300) {
    return false;
  }

  const secretBase64 = secret.startsWith('whsec_') ? secret.slice(6) : secret;
  const secretBytes = Buffer.from(secretBase64, 'base64');
  const signedPayload = `${svixId}.${svixTimestamp}.${rawBody}`;
  const expected = createHmac('sha256', secretBytes).update(signedPayload).digest('base64');
  const expectedBuf = Buffer.from(expected, 'utf8');

  const candidates = svixSignature.split(' ').map((part) => {
    const [, sig] = part.split(',');
    return sig || '';
  });

  for (const cand of candidates) {
    const candBuf = Buffer.from(cand, 'utf8');
    if (candBuf.length === expectedBuf.length && timingSafeEqual(candBuf, expectedBuf)) {
      return true;
    }
  }
  return false;
}

export interface PublicInvoiceBundle {
  invoice: Invoice;
  profile: BusinessProfile;
  organizationId: string;
  organizationName: string;
  effectivePlan: Plan;
  sentAt: string | null;
  logoBase64: string;
  allowLogoOnExport: boolean;
  reviewLinkUrl: string | null;
  attachments: InvoiceAttachment[];
  stripeConnectChargesEnabled: boolean;
  onlinePayEnabled: boolean;
  /** Internal server-only identifier for checkout session creation; do not pass to client components. */
  stripeConnectAccountId: string | null;
}

export async function loadPublicInvoiceByToken(
  token: string
): Promise<PublicInvoiceBundle | null> {
  if (!token || token.length < 16 || token.length > 120) return null;
  const db = await ensureDbReady();

  const [row] = await db
    .select({
      invoice: schema.invoices,
      org: schema.organization,
    })
    .from(schema.invoices)
    .innerJoin(
      schema.organization,
      eq(schema.invoices.organizationId, schema.organization.id)
    )
    .where(eq(schema.invoices.publicToken, token))
    .limit(1);

  if (!row) return null;

  const effectivePlan = getEffectivePlan(row.org);
  // Block public access to unsent drafts and unentitled Free invoices that were never sent while paid.
  // Preserves hosted links already sent (`sentAt != null`) even if an org later downgrades to Free.
  if (!row.invoice.sentAt && (row.invoice.status === 'Draft' || effectivePlan === 'free')) {
    return null;
  }

  const [lineRows, profileRow, attachmentRows] = await Promise.all([
    db
      .select()
      .from(schema.invoiceLineItems)
      .where(eq(schema.invoiceLineItems.invoiceId, row.invoice.id))
      .orderBy(schema.invoiceLineItems.position),
    db
      .select()
      .from(schema.businessProfiles)
      .where(
        and(
          eq(schema.businessProfiles.organizationId, row.org.id),
          eq(schema.businessProfiles.isDefault, true)
        )
      )
      .limit(1)
      .then((rows) => rows[0] ?? null),
    db
      .select()
      .from(schema.invoiceAttachments)
      .where(
        and(
          eq(schema.invoiceAttachments.organizationId, row.org.id),
          eq(schema.invoiceAttachments.invoiceId, row.invoice.id)
        )
      )
      .orderBy(asc(schema.invoiceAttachments.createdAt)),
  ]);

  const entitlements = getEntitlements(effectivePlan);
  const invoice = serializeInvoice(row.invoice, lineRows, attachmentRows);
  // Never expose signer email PII or internal IP hash on public client invoice portals
  invoice.estimateSignerEmail = null;
  const attachments = invoice.attachments ?? [];
  const profile = applyIssuerSnapshot(
    serializeProfile(profileRow),
    row.invoice.issuerSnapshot
  );

  let logoBase64 = '';
  if (entitlements.logoOnExport && profileRow?.logoStorageKey) {
    try {
      const stored = await getObjectStorage().get(profileRow.logoStorageKey);
      if (stored) {
        logoBase64 = `data:image/png;base64,${stored.body.toString('base64')}`;
      }
    } catch {
      // Non-fatal: invoice still renders without logo
    }
  }

  profile.logoUrl = null; // Public page uses inline sanitized base64 only when entitled
  profile.logoBase64 = logoBase64;
  // Never expose workspace-level defaults or internal email verification state in public client payloads
  profile.defaultNotes = '';
  profile.defaultTerms = '';
  profile.defaultPaymentLink = '';
  profile.emailVerified = undefined;

  const stripeConnectChargesEnabled = Boolean(row.org.stripeConnectChargesEnabled);
  const stripeConnectAccountId = row.org.stripeConnectAccountId?.trim() || null;
  const onlinePayEnabled =
    (effectivePlan === 'pro' || effectivePlan === 'business') &&
    Boolean(stripeConnectAccountId) &&
    stripeConnectChargesEnabled;

  return {
    invoice,
    profile,
    organizationId: row.org.id,
    organizationName: row.org.name,
    effectivePlan,
    sentAt: row.invoice.sentAt ? row.invoice.sentAt.toISOString() : null,
    logoBase64,
    allowLogoOnExport: entitlements.logoOnExport,
    reviewLinkUrl: sanitizeSafeUrl(row.org.reviewLinkUrl, ['https:']) || null,
    attachments,
    stripeConnectChargesEnabled,
    onlinePayEnabled,
    stripeConnectAccountId,
  };
}
