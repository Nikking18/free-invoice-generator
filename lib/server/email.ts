import { Resend } from 'resend';
import { sanitizeSafeUrl } from './schemas';

export interface DevMagicLinkEntry {
  email: string;
  url: string;
  createdAt: number;
  expiresAt: number;
}

declare global {
  var __figDevMagicLinks: Map<string, DevMagicLinkEntry> | undefined;
}

const DEV_LINK_TTL_MS = 10 * 60 * 1000;

export function isResendConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY);
}

export function isDevMagicLinkEnabled(): boolean {
  const clerkConfigured = Boolean(
    process.env.CLERK_SECRET_KEY && process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
  );
  return (
    process.env.NODE_ENV !== 'production' &&
    !isResendConfigured() &&
    !clerkConfigured
  );
}

/** Dev-only: retrieve the latest magic link for an email when Resend is not configured. */
export function getDevMagicLink(email: string): DevMagicLinkEntry | null {
  if (!isDevMagicLinkEnabled()) return null;
  const entry = globalThis.__figDevMagicLinks?.get(email.toLowerCase().trim());
  if (!entry || entry.expiresAt <= Date.now()) return null;
  return entry;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

export interface ForwardInboundResult {
  forwarded: boolean;
  reason?: string;
  id?: string;
}

const INBOUND_ALLOWED_DOMAINS = ['freeinvoice.live', 'mail.freeinvoice.live'];

function extractBareEmail(address: string): string {
  const match = address.match(/<([^>]+)>/);
  return (match ? match[1] : address).trim().toLowerCase();
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function isAllowedInboundRecipient(address: string): boolean {
  const bare = extractBareEmail(address);
  const atIdx = bare.lastIndexOf('@');
  if (atIdx <= 0) return false;
  const domain = bare.slice(atIdx + 1);
  return INBOUND_ALLOWED_DOMAINS.includes(domain);
}

const DANGEROUS_BLOCK_RE =
  /<(script|style|iframe|object|embed|form|svg|math)(?=[\s/>]|$)[^>]*>[\s\S]*?<\/\1\s*>/gi;
const DANGEROUS_TAG_RE =
  /<\/?(?:script|style|iframe|object|embed|form|svg|math|meta|link|base)(?=[\s/>]|$)[^>]*>?/gi;
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g;

function decodeHtmlEntitiesForUriCheck(value: string): string {
  const namedMap: Record<string, string> = {
    colon: ':',
    tab: '\t',
    newline: '\n',
    nbsp: ' ',
    amp: '&',
    quot: '"',
    apos: "'",
    lt: '<',
    gt: '>',
  };

  return value
    .replace(/&#x([0-9a-f]+);?/gi, (_m, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff
        ? String.fromCodePoint(cp)
        : '';
    })
    .replace(/&#([0-9]+);?/g, (_m, dec: string) => {
      const cp = Number.parseInt(dec, 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff
        ? String.fromCodePoint(cp)
        : '';
    })
    .replace(/&([a-z]+);?/gi, (m, name: string) => {
      const replacement = namedMap[name.toLowerCase()];
      return replacement !== undefined ? replacement : m;
    });
}

function compactLowerForSecurityCheck(rawValue: string): string {
  const decoded = decodeHtmlEntitiesForUriCheck(rawValue);
  let compact = '';
  for (let i = 0; i < decoded.length; i += 1) {
    const code = decoded.charCodeAt(i);
    if (code > 32 && code !== 127) {
      compact += decoded[i].toLowerCase();
    }
  }
  return compact;
}

function decodeCssForSecurityCheck(rawValue: string): string {
  const htmlDecoded = decodeHtmlEntitiesForUriCheck(rawValue);
  const cssDecoded = htmlDecoded
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_m, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff
        ? String.fromCodePoint(cp)
        : '';
    })
    .replace(/\\([\s\S])/g, '$1')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  let compact = '';
  for (let i = 0; i < cssDecoded.length; i += 1) {
    const code = cssDecoded.charCodeAt(i);
    if (code > 32 && code !== 127) {
      compact += cssDecoded[i].toLowerCase();
    }
  }
  return compact;
}

function hasDangerousUri(rawValue: string): boolean {
  const compact = compactLowerForSecurityCheck(rawValue);
  if (/^(?:javascript|vbscript):/.test(compact)) {
    return true;
  }
  if (compact.startsWith('data:')) {
    return !/^data:image\/(?:png|jpeg|jpg|gif|webp);/.test(compact);
  }
  return false;
}

function isDangerousStyle(rawValue: string): boolean {
  const compact = decodeCssForSecurityCheck(rawValue);
  return (
    compact.includes('expression(') ||
    compact.includes('javascript:') ||
    compact.includes('vbscript:') ||
    compact.includes('data:') ||
    compact.includes('url(') ||
    compact.includes('@import') ||
    compact.includes('behavior') ||
    compact.includes('-moz-binding')
  );
}

function sanitizeTagAttributes(attrSection: string): string {
  if (!attrSection) return '';
  let out = '';
  let pos = 0;
  const len = attrSection.length;

  while (pos < len) {
    const sepStart = pos;
    while (pos < len && /[\s/]/.test(attrSection[pos])) {
      pos += 1;
    }
    const sep = attrSection.slice(sepStart, pos);
    if (pos >= len) {
      out += sep;
      break;
    }

    const nameStart = pos;
    if (pos < len && attrSection[pos] === '=') {
      pos += 1;
    }
    while (pos < len && !/[\s=/>]/.test(attrSection[pos])) {
      pos += 1;
    }
    const rawName = attrSection.slice(nameStart, pos);
    if (!rawName) {
      pos += 1;
      continue;
    }

    let wsPos = pos;
    while (wsPos < len && /\s/.test(attrSection[wsPos])) {
      wsPos += 1;
    }

    let hasValue = false;
    let rawVal = '';
    let quoted: '"' | "'" | null = null;

    if (wsPos < len && attrSection[wsPos] === '=') {
      hasValue = true;
      pos = wsPos + 1;
      while (pos < len && /\s/.test(attrSection[pos])) {
        pos += 1;
      }
      if (pos < len) {
        const ch = attrSection[pos];
        if (ch === '"' || ch === "'") {
          quoted = ch;
          const valStart = pos + 1;
          const endQuote = attrSection.indexOf(ch, valStart);
          if (endQuote === -1) {
            rawVal = attrSection.slice(valStart);
            pos = len;
          } else {
            rawVal = attrSection.slice(valStart, endQuote);
            pos = endQuote + 1;
          }
        } else {
          const valStart = pos;
          while (pos < len && !/[\s>]/.test(attrSection[pos])) {
            pos += 1;
          }
          rawVal = attrSection.slice(valStart, pos);
        }
      }
    }

    const name = rawName.toLowerCase();
    if (/^on[a-z]+$/.test(name) || name === 'srcdoc' || name === 'formaction') {
      continue;
    }
    if (name === 'style' && hasValue && isDangerousStyle(rawVal)) {
      continue;
    }

    const safeSep =
      sep || (out.length > 0 && !/[\s/]$/.test(out) ? ' ' : '');

    if (hasValue && hasDangerousUri(rawVal)) {
      out += `${safeSep}${rawName}="#"`;
      continue;
    }

    if (hasValue) {
      const serializedVal = quoted ? `${quoted}${rawVal}${quoted}` : rawVal;
      out += `${safeSep}${rawName}=${serializedVal}`;
    } else {
      out += `${safeSep}${rawName}`;
    }
  }

  return out;
}

function sanitizeHtmlTags(html: string): string {
  let out = '';
  let i = 0;
  const len = html.length;

  while (i < len) {
    const lt = html.indexOf('<', i);
    if (lt === -1) {
      out += html.slice(i);
      break;
    }
    out += html.slice(i, lt);

    if (lt + 1 < len && /[a-zA-Z]/.test(html[lt + 1])) {
      let j = lt + 1;
      while (j < len && !/[\s/>]/.test(html[j])) {
        j += 1;
      }

      type AttrState =
        | 'beforeAttrName'
        | 'attrName'
        | 'afterAttrName'
        | 'beforeAttrValue'
        | 'quotedValue'
        | 'unquotedValue';

      let state: AttrState = 'beforeAttrName';
      let quote: '"' | "'" | null = null;
      let closed = false;

      while (j < len) {
        const ch = html[j];
        if (state === 'quotedValue') {
          if (ch === quote) {
            quote = null;
            state = 'beforeAttrName';
          }
          j += 1;
          continue;
        }

        if (ch === '>') {
          closed = true;
          break;
        }

        if (state === 'beforeAttrName') {
          if (!/[\s/]/.test(ch)) {
            state = 'attrName';
          }
        } else if (state === 'attrName') {
          if (/\s/.test(ch)) {
            state = 'afterAttrName';
          } else if (ch === '/') {
            state = 'beforeAttrName';
          } else if (ch === '=') {
            state = 'beforeAttrValue';
          }
        } else if (state === 'afterAttrName') {
          if (ch === '/') {
            state = 'beforeAttrName';
          } else if (ch === '=') {
            state = 'beforeAttrValue';
          } else if (!/\s/.test(ch)) {
            state = 'attrName';
          }
        } else if (state === 'beforeAttrValue') {
          if (ch === '"' || ch === "'") {
            quote = ch;
            state = 'quotedValue';
          } else if (!/\s/.test(ch)) {
            state = 'unquotedValue';
          }
        } else if (state === 'unquotedValue') {
          if (/\s/.test(ch)) {
            state = 'beforeAttrName';
          }
        }

        j += 1;
      }

      if (closed && j < len && html[j] === '>') {
        const tagInner = html.slice(lt + 1, j);
        const match = tagInner.match(/^([a-zA-Z][^\s/>]*)([\s\S]*)$/);
        if (match) {
          const tagName = match[1];
          const rest = match[2];
          out += `<${tagName}${sanitizeTagAttributes(rest)}>`;
          i = j + 1;
          continue;
        }
      }
    }

    out += '<';
    i = lt + 1;
  }

  return out;
}

function sanitizeInboundEmailHtml(rawHtml: string): string {
  let current = rawHtml;
  for (let pass = 0; pass < 8; pass += 1) {
    const next = sanitizeHtmlTags(
      current
        .replace(HTML_COMMENT_RE, '')
        .replace(DANGEROUS_BLOCK_RE, '')
        .replace(DANGEROUS_TAG_RE, '')
    );
    if (next === current) {
      return next;
    }
    current = next;
  }
  return current;
}

/**
 * Fetches an inbound email received by Resend and forwards a DMARC-safe copy
 * to SUPPORT_FORWARD_TO with Reply-To set to the original sender.
 */
export async function forwardInboundSupportEmail(params: {
  emailId: string;
  from: string;
  to: string[];
  subject?: string;
  resendClient?: Pick<Resend, 'emails'>;
}): Promise<ForwardInboundResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey && !params.resendClient) {
    throw new Error('RESEND_API_KEY is required to forward inbound support emails.');
  }

  const fromDomain = process.env.RESEND_EMAIL_DOMAIN?.trim() || 'mail.freeinvoice.live';
  const forwardFrom =
    process.env.SUPPORT_FORWARD_FROM?.trim() || `Free Invoice Support <support@${fromDomain}>`;
  const forwardTo = process.env.SUPPORT_FORWARD_TO?.trim() || 'nikhilkhanpara@gmail.com';
  const forwardFromBare = extractBareEmail(forwardFrom);
  const senderBare = extractBareEmail(params.from || '');

  // Loop protection: ignore messages sent by the forwarder address itself.
  if (!senderBare || senderBare === forwardFromBare) {
    return { forwarded: false, reason: 'ignored_sender_loop' };
  }

  const recipients = Array.isArray(params.to) ? params.to : [];
  if (!recipients.some(isAllowedInboundRecipient)) {
    return { forwarded: false, reason: 'ignored_unmatched_recipient' };
  }

  const resend = params.resendClient ?? new Resend(apiKey);
  const inbound = await resend.emails.receiving.get(params.emailId);
  if (inbound.error || !inbound.data) {
    throw new Error(
      `Failed to fetch inbound email ${params.emailId}: ${inbound.error?.message ?? 'empty response'}`
    );
  }

  const email = inbound.data;
  const originalFrom = email.from || params.from;
  const replyToEmail = extractBareEmail(email.reply_to?.[0] || originalFrom);
  const originalTo = (email.to?.length ? email.to : recipients).join(', ');
  const originalSubject = (email.subject || params.subject || '(no subject)').slice(0, 200);
  const attachments = Array.isArray(email.attachments) ? email.attachments : [];

  const attachmentNoteText =
    attachments.length > 0
      ? `\n\n---\nAttachments (${attachments.length}): ${attachments
          .map((a) => `${a.filename || 'unnamed'} (${a.size} bytes)`)
          .join(', ')}\nView full attachments in Resend Dashboard -> Emails -> Receiving.`
      : '';

  const attachmentNoteHtml =
    attachments.length > 0
      ? `<hr style="border:none;border-top:1px solid #e5e7eb;margin:16px 0;" /><p style="font-size:12px;color:#6b7280;margin:0;">Attachments (${attachments.length}): ${attachments
          .map((a) => `${escapeHtml(a.filename || 'unnamed')} (${a.size} bytes)`)
          .join(', ')}. View full attachments in Resend Dashboard &rarr; Emails &rarr; Receiving.</p>`
      : '';

  const textBody = [
    `Forwarded from ${originalTo}`,
    `Original sender: ${originalFrom}`,
    `Subject: ${originalSubject}`,
    '---',
    email.text || '(No plain-text body)',
  ].join('\n') + attachmentNoteText;

  const headerHtml = `<div style="font-family:Arial,sans-serif;font-size:12px;color:#475569;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:10px 12px;margin-bottom:16px;">
    <strong>Forwarded from:</strong> ${escapeHtml(originalTo)}<br />
    <strong>Original sender:</strong> ${escapeHtml(originalFrom)}<br />
    <strong>Subject:</strong> ${escapeHtml(originalSubject)}
  </div>`;

  const bodyHtml = email.html
    ? sanitizeInboundEmailHtml(email.html)
    : `<pre style="font-family:Arial,sans-serif;white-space:pre-wrap;margin:0;">${escapeHtml(email.text || '(No message body)')}</pre>`;

  const sent = await resend.emails.send(
    {
      from: forwardFrom,
      to: forwardTo,
      replyTo: replyToEmail.includes('@') ? replyToEmail : undefined,
      subject: `[Support] ${originalSubject}`,
      text: textBody,
      html: `${headerHtml}${bodyHtml}${attachmentNoteHtml}`,
    },
    { idempotencyKey: `inbound-fwd:${params.emailId}` }
  );

  if (sent.error || !sent.data) {
    throw new Error(
      `Failed to forward inbound email ${params.emailId}: ${sent.error?.message ?? 'empty response'}`
    );
  }

  return { forwarded: true, id: sent.data.id };
}

export async function sendMagicLinkEmail({
  email,
  url,
}: {
  email: string;
  url: string;
}): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;

  if (!apiKey) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('RESEND_API_KEY is required in production to send magic-link emails.');
    }
    const store = (globalThis.__figDevMagicLinks ??= new Map());
    const now = Date.now();
    store.set(email.toLowerCase().trim(), {
      email,
      url,
      createdAt: now,
      expiresAt: now + DEV_LINK_TTL_MS,
    });
    console.info(`\n[auth][dev-magic-link] Sign-in link for ${email}:\n${url}\n`);
    return;
  }

  const resend = new Resend(apiKey);
  const from = process.env.EMAIL_FROM_AUTH || 'FreeInvoice <auth@mail.freeinvoice.live>';
  const safeHref = escapeHtmlAttr(url);

  const { error } = await resend.emails.send({
    from,
    to: email,
    subject: 'Sign in to FreeInvoice',
    text: `Click this link to sign in to your FreeInvoice workspace (expires in 10 minutes):\n\n${url}\n\nIf you didn't request this email, you can safely ignore it.`,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; color: #111827;">
        <h2 style="margin: 0 0 12px; font-size: 20px;">Sign in to FreeInvoice</h2>
        <p style="margin: 0 0 20px; font-size: 14px; line-height: 1.5; color: #374151;">
          Click the button below to access your cloud invoice workspace. This link expires in 10 minutes.
        </p>
        <a href="${safeHref}" style="display: inline-block; background: #111827; color: #ffffff; text-decoration: none; padding: 12px 20px; border-radius: 4px; font-weight: 600; font-size: 14px;">
          Sign in to FreeInvoice
        </a>
        <p style="margin: 24px 0 0; font-size: 12px; color: #6b7280;">
          If you did not request this sign-in link, you can safely ignore this email.
        </p>
      </div>
    `,
  });

  if (error) {
    console.error('[email] Resend magic link error:', error);
    throw new Error('Failed to send sign-in email. Please try again.');
  }
}

export async function sendTeamInviteEmail({
  email,
  organizationName,
  inviterName,
  role,
  inviteUrl,
}: {
  email: string;
  organizationName: string;
  inviterName: string;
  role: string;
  inviteUrl: string;
}): Promise<{ delivered: boolean }> {
  const apiKey = process.env.RESEND_API_KEY;

  if (!apiKey) {
    if (process.env.NODE_ENV === 'production') {
      console.error('[email] RESEND_API_KEY missing; team invite email could not be delivered.');
      return { delivered: false };
    }
    const store = (globalThis.__figDevMagicLinks ??= new Map());
    const now = Date.now();
    store.set(`invite:${email.toLowerCase().trim()}`, {
      email,
      url: inviteUrl,
      createdAt: now,
      expiresAt: now + DEV_LINK_TTL_MS,
    });
    console.info(`\n[team][dev-invite] Invitation link for ${email} (${role} @ ${organizationName}):\n${inviteUrl}\n`);
    return { delivered: true };
  }

  const resend = new Resend(apiKey);
  const from = process.env.EMAIL_FROM_AUTH || 'FreeInvoice <auth@mail.freeinvoice.live>';
  const safeHref = escapeHtmlAttr(inviteUrl);
  const safeOrg = escapeHtmlAttr(organizationName);
  const safeInviter = escapeHtmlAttr(inviterName);
  const safeRole = escapeHtmlAttr(role);

  const { error } = await resend.emails.send({
    from,
    to: email,
    subject: `${inviterName} invited you to ${organizationName} on FreeInvoice`,
    text: `${inviterName} invited you to join "${organizationName}" on FreeInvoice as a ${role}.\n\nAccept your invitation (expires in 7 days):\n${inviteUrl}\n\nIf you weren't expecting this invitation, you can ignore this email.`,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 500px; margin: 0 auto; padding: 24px; color: #111827;">
        <h2 style="margin: 0 0 12px; font-size: 20px;">You&apos;re invited to ${safeOrg}</h2>
        <p style="margin: 0 0 16px; font-size: 14px; line-height: 1.5; color: #374151;">
          <strong>${safeInviter}</strong> invited you to collaborate on invoices in <strong>${safeOrg}</strong> with the <strong>${safeRole}</strong> role.
        </p>
        <a href="${safeHref}" style="display: inline-block; background: #111827; color: #ffffff; text-decoration: none; padding: 12px 20px; border-radius: 4px; font-weight: 600; font-size: 14px;">
          Accept Invitation
        </a>
        <p style="margin: 24px 0 0; font-size: 12px; color: #6b7280;">
          This invitation expires in 7 days. Sign in with <strong>${escapeHtmlAttr(email)}</strong> to join the workspace.
        </p>
      </div>
    `,
  });

  if (error) {
    console.error('[email] Resend team invite error:', error);
    return { delivered: false };
  }
  return { delivered: true };
}

function sanitizeDisplayName(name: string): string {
  return name.replace(/["<>\\\r\n]/g, '').trim().slice(0, 60) || 'Business';
}

export async function sendReplyToVerificationEmail(params: {
  email: string;
  businessName: string;
  verifyUrl: string;
}): Promise<{ delivered: boolean }> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('RESEND_API_KEY is required in production.');
    }
    const store = (globalThis.__figDevMagicLinks ??= new Map());
    const now = Date.now();
    store.set(`verify-replyto:${params.email.toLowerCase().trim()}`, {
      email: params.email,
      url: params.verifyUrl,
      createdAt: now,
      expiresAt: now + DEV_LINK_TTL_MS,
    });
    console.info(`\n[email][dev-verify-replyto] Verification link for ${params.email}:\n${params.verifyUrl}\n`);
    return { delivered: true };
  }

  const resend = new Resend(apiKey);
  const from = process.env.EMAIL_FROM_AUTH || 'FreeInvoice <auth@mail.freeinvoice.live>';
  const safeHref = escapeHtmlAttr(params.verifyUrl);
  const safeBiz = escapeHtmlAttr(params.businessName || 'your business');

  const { error } = await resend.emails.send({
    from,
    to: params.email,
    subject: 'Verify your business Reply-To email on FreeInvoice',
    text: `Confirm that ${params.email} can be used as the Reply-To address when sending invoices for ${params.businessName || 'your workspace'}:\n\n${params.verifyUrl}\n\nThis link expires in 24 hours.`,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; color: #111827;">
        <h2 style="margin: 0 0 12px; font-size: 20px;">Verify your Reply-To email</h2>
        <p style="margin: 0 0 20px; font-size: 14px; line-height: 1.5; color: #374151;">
          Click below to verify <strong>${escapeHtmlAttr(params.email)}</strong> for sending client invoices from <strong>${safeBiz}</strong>.
        </p>
        <a href="${safeHref}" style="display: inline-block; background: #111827; color: #ffffff; text-decoration: none; padding: 12px 20px; border-radius: 4px; font-weight: 600; font-size: 14px;">
          Verify Email Address
        </a>
        <p style="margin: 24px 0 0; font-size: 12px; color: #6b7280;">
          This verification link expires in 24 hours.
        </p>
      </div>
    `,
  });

  if (error) {
    console.error('[email] Resend Reply-To verification error:', error);
    throw new Error('Failed to send verification email. Please try again.');
  }
  return { delivered: true };
}

export interface InvoiceEmailAttachment {
  filename: string;
  content: Buffer;
}

export interface InvoiceEmailAttachmentLink {
  fileName: string;
  url: string;
  sizeBytes?: number;
}

function formatAttachmentBytes(sizeBytes?: number): string {
  if (!sizeBytes || sizeBytes <= 0) return '';
  if (sizeBytes < 1024) return `${sizeBytes} B`;
  if (sizeBytes < 1024 * 1024) return `${(sizeBytes / 1024).toFixed(1)} KB`;
  return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function sendInvoiceEmail(params: {
  to: string;
  replyTo: string;
  businessName: string;
  invoiceNumber: string;
  amountFormatted: string;
  dueDateFormatted: string;
  hostedUrl: string;
  paymentLink?: string;
  personalNote?: string;
  pdfFilename: string;
  pdfBuffer: Buffer;
  extraAttachments?: InvoiceEmailAttachment[];
  attachmentLinks?: InvoiceEmailAttachmentLink[];
}): Promise<{ id: string | null }> {
  const apiKey = process.env.RESEND_API_KEY;
  const safeBizDisplay = sanitizeDisplayName(params.businessName);
  const subject = `Invoice ${params.invoiceNumber} from ${safeBizDisplay} (${params.amountFormatted})`;

  const safeHostedUrl = sanitizeSafeUrl(params.hostedUrl, ['https:', 'http:']);
  if (!safeHostedUrl) {
    throw new Error('Invalid hosted invoice URL.');
  }

  let safePaymentLink = '';
  if (params.paymentLink && params.paymentLink.trim()) {
    const validated = sanitizeSafeUrl(params.paymentLink, ['https:', 'http:', 'upi:']);
    if (!validated) {
      throw new Error('Invalid payment link URL.');
    }
    safePaymentLink = validated;
  }

  if (!apiKey) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('RESEND_API_KEY is required in production to send invoices.');
    }
    const fakeId = `dev_msg_${Date.now()}`;
    console.info(
      `\n[email][dev-invoice] To: ${params.to} | Reply-To: ${params.replyTo} | Subject: ${subject}\nHosted: ${safeHostedUrl}\nPDF: ${params.pdfFilename} (${params.pdfBuffer.length} bytes)\n`
    );
    return { id: fakeId };
  }

  const resend = new Resend(apiKey);
  const fromDomain = process.env.RESEND_EMAIL_DOMAIN?.trim() || 'mail.freeinvoice.live';
  const fromAddress =
    process.env.EMAIL_FROM_INVOICES ||
    `${safeBizDisplay} via FreeInvoice <invoices@${fromDomain}>`;

  const safeBizHtml = escapeHtmlAttr(safeBizDisplay);
  const safeInvNo = escapeHtmlAttr(params.invoiceNumber);
  const safeAmount = escapeHtmlAttr(params.amountFormatted);
  const safeDue = escapeHtmlAttr(params.dueDateFormatted);
  const safeHosted = escapeHtmlAttr(safeHostedUrl);
  const safeNoteHtml = params.personalNote
    ? `<p style="margin: 0 0 18px; font-size: 14px; line-height: 1.6; color: #374151; white-space: pre-line; background: #f9fafb; border-left: 3px solid #111827; padding: 12px 14px;">${escapeHtmlAttr(params.personalNote)}</p>`
    : '';
  const safePayButton = safePaymentLink
    ? `<a href="${escapeHtmlAttr(safePaymentLink)}" style="display: inline-block; background: #047857; color: #ffffff; text-decoration: none; padding: 12px 20px; border-radius: 4px; font-weight: 700; font-size: 14px; margin-right: 10px;">Pay Now</a>`
    : '';

  const safeAttachmentLinks = (params.attachmentLinks ?? [])
    .map((item) => {
      const safeUrl = sanitizeSafeUrl(item.url, ['https:', 'http:']);
      if (!safeUrl) return null;
      return {
        fileName: item.fileName.replace(/[\r\n\u0000-\u001F\u007F]+/g, ' ').trim() || 'attachment',
        url: safeUrl,
        sizeLabel: formatAttachmentBytes(item.sizeBytes),
      };
    })
    .filter((v): v is { fileName: string; url: string; sizeLabel: string } => v !== null);

  const extraAttachments = (params.extraAttachments ?? []).filter(
    (a) => Boolean(a.filename?.trim()) && a.content && a.content.byteLength > 0
  );

  const attachmentsListHtml =
    safeAttachmentLinks.length > 0
      ? `<div style="margin: 18px 0; padding: 14px 16px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px;">
          <p style="margin: 0 0 8px; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #475569;">Supporting Documents</p>
          <ul style="margin: 0; padding-left: 18px; font-size: 13px; line-height: 1.7; color: #111827;">
            ${safeAttachmentLinks
              .map(
                (item) =>
                  `<li><a href="${escapeHtmlAttr(item.url)}" style="color: #047857; font-weight: 600; text-decoration: underline;">${escapeHtml(item.fileName)}</a>${
                    item.sizeLabel ? ` <span style="color: #64748b; font-size: 12px;">(${escapeHtml(item.sizeLabel)})</span>` : ''
                  }</li>`
              )
              .join('')}
          </ul>
        </div>`
      : '';

  const textLines = [
    `Invoice ${params.invoiceNumber} from ${safeBizDisplay}`,
    `Amount due: ${params.amountFormatted}`,
    params.dueDateFormatted ? `Due date: ${params.dueDateFormatted}` : '',
    params.personalNote ? `\n${params.personalNote}\n` : '',
    `View & download invoice: ${safeHostedUrl}`,
    safePaymentLink ? `Pay online: ${safePaymentLink}` : '',
    ...(safeAttachmentLinks.length > 0
      ? [
          '',
          'Supporting documents:',
          ...safeAttachmentLinks.map(
            (item) =>
              `- ${item.fileName}${item.sizeLabel ? ` (${item.sizeLabel})` : ''}: ${item.url}`
          ),
        ]
      : []),
    '',
    `The PDF invoice is also attached to this email. Reply directly to contact ${safeBizDisplay}.`,
  ].filter((line) => line !== '');

  const { data, error } = await resend.emails.send({
    from: fromAddress,
    to: params.to,
    replyTo: params.replyTo,
    subject,
    text: textLines.join('\n'),
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #111827;">
        <div style="border-bottom: 2px solid #111827; padding-bottom: 14px; margin-bottom: 20px;">
          <p style="margin: 0; font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em; color: #6b7280; font-weight: 700;">Invoice from ${safeBizHtml}</p>
          <h2 style="margin: 6px 0 0; font-size: 22px; font-weight: 800;">Invoice ${safeInvNo}</h2>
        </div>

        <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px; background: #f9fafb; border: 1px solid #e5e7eb;">
          <tr>
            <td style="padding: 12px 16px; font-size: 12px; color: #6b7280; text-transform: uppercase; font-weight: 700;">Amount Due</td>
            <td style="padding: 12px 16px; font-size: 18px; font-weight: 800; text-align: right; color: #111827;">${safeAmount}</td>
          </tr>
          ${
            params.dueDateFormatted
              ? `<tr>
                  <td style="padding: 8px 16px 12px; font-size: 12px; color: #6b7280; text-transform: uppercase; font-weight: 700; border-top: 1px solid #e5e7eb;">Due Date</td>
                  <td style="padding: 8px 16px 12px; font-size: 13px; font-weight: 600; text-align: right; color: #374151; border-top: 1px solid #e5e7eb;">${safeDue}</td>
                </tr>`
              : ''
          }
        </table>

        ${safeNoteHtml}

        ${attachmentsListHtml}

        <div style="margin: 22px 0;">
          ${safePayButton}
          <a href="${safeHosted}" style="display: inline-block; background: #111827; color: #ffffff; text-decoration: none; padding: 12px 20px; border-radius: 4px; font-weight: 700; font-size: 14px;">
            View &amp; Download Invoice
          </a>
        </div>

        <p style="margin: 24px 0 0; font-size: 12px; color: #6b7280; line-height: 1.5; border-top: 1px solid #e5e7eb; padding-top: 14px;">
          A PDF copy is attached to this email. Reply directly to this email to reach ${safeBizHtml} (${escapeHtmlAttr(params.replyTo)}).
          <br />Sent via <a href="https://www.freeinvoice.live" style="color: #6b7280;">freeinvoice.live</a>.
        </p>
      </div>
    `,
    attachments: [
      {
        filename: params.pdfFilename,
        content: params.pdfBuffer,
      },
      ...extraAttachments,
    ],
  });

  if (error) {
    console.error('[email] Resend sendInvoiceEmail error:', error);
    throw new Error(error.message || 'Failed to deliver invoice email.');
  }

  return { id: data?.id ?? null };
}

export async function sendPaymentReceiptEmail(params: {
  to: string;
  replyTo?: string;
  businessName: string;
  invoiceNumber: string;
  paymentAmountFormatted: string;
  remainingBalanceFormatted: string;
  paidAtFormatted: string;
  methodLabel: string;
  reference?: string;
  hostedUrl?: string;
  pdfFilename?: string;
  pdfBuffer?: Buffer;
}): Promise<{ delivered: boolean; skipped: boolean; id: string | null }> {
  const apiKey = process.env.RESEND_API_KEY;
  const safeBizDisplay = sanitizeDisplayName(params.businessName);
  const safeInvHeader = params.invoiceNumber.replace(/[\r\n\u0000-\u001F\u007F]+/g, ' ').trim();
  const safeAmtHeader = params.paymentAmountFormatted.replace(/[\r\n\u0000-\u001F\u007F]+/g, ' ').trim();
  const subject = `Payment receipt for ${safeInvHeader} (${safeAmtHeader})`;

  let safeHostedUrl = '';
  if (params.hostedUrl && params.hostedUrl.trim()) {
    safeHostedUrl = sanitizeSafeUrl(params.hostedUrl, ['https:', 'http:']) ?? '';
  }

  if (!apiKey) {
    if (process.env.NODE_ENV === 'production') {
      console.warn('[email] RESEND_API_KEY missing; skipping payment receipt email.');
      return { delivered: false, skipped: true, id: null };
    }
    const devId = `dev_rcpt_${Date.now()}`;
    console.info(
      `\n[email][dev-receipt] To: ${params.to} | Invoice: ${params.invoiceNumber} | Amount: ${params.paymentAmountFormatted} | Remaining: ${params.remainingBalanceFormatted}\n`
    );
    return { delivered: true, skipped: true, id: devId };
  }

  const resend = new Resend(apiKey);
  const fromDomain = process.env.RESEND_EMAIL_DOMAIN?.trim() || 'mail.freeinvoice.live';
  const fromAddress =
    process.env.EMAIL_FROM_INVOICES ||
    `${safeBizDisplay} via FreeInvoice <invoices@${fromDomain}>`;

  const safeBizHtml = escapeHtml(safeBizDisplay);
  const safeInvNo = escapeHtml(params.invoiceNumber);
  const safePaid = escapeHtml(params.paymentAmountFormatted);
  const safeRemaining = escapeHtml(params.remainingBalanceFormatted);
  const safeDate = escapeHtml(params.paidAtFormatted);
  const safeMethod = escapeHtml(params.methodLabel);
  const safeRef = params.reference?.trim() ? escapeHtml(params.reference.trim()) : '';

  const textLines = [
    `Payment received by ${safeBizDisplay}`,
    `Invoice: ${params.invoiceNumber}`,
    `Amount paid: ${params.paymentAmountFormatted}`,
    `Remaining balance: ${params.remainingBalanceFormatted}`,
    `Date: ${params.paidAtFormatted}`,
    `Method: ${params.methodLabel}`,
    params.reference?.trim() ? `Reference: ${params.reference.trim()}` : '',
    safeHostedUrl ? `View invoice: ${safeHostedUrl}` : '',
  ].filter(Boolean);

  const { data, error } = await resend.emails.send({
    from: fromAddress,
    to: params.to,
    ...(params.replyTo ? { replyTo: params.replyTo } : {}),
    subject,
    text: textLines.join('\n'),
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; color: #111827;">
        <div style="border-bottom: 2px solid #047857; padding-bottom: 12px; margin-bottom: 18px;">
          <p style="margin: 0; font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em; color: #047857; font-weight: 700;">Payment Receipt</p>
          <h2 style="margin: 6px 0 0; font-size: 20px; font-weight: 700;">Thank you for your payment to ${safeBizHtml}</h2>
        </div>
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 18px; background: #f9fafb; border: 1px solid #e5e7eb;">
          <tr>
            <td style="padding: 10px 14px; font-size: 13px; color: #4b5563;">Invoice</td>
            <td style="padding: 10px 14px; font-size: 13px; font-weight: 600; text-align: right;">${safeInvNo}</td>
          </tr>
          <tr>
            <td style="padding: 10px 14px; font-size: 13px; color: #4b5563; border-top: 1px solid #e5e7eb;">Amount Received</td>
            <td style="padding: 10px 14px; font-size: 15px; font-weight: 700; text-align: right; color: #047857; border-top: 1px solid #e5e7eb;">${safePaid}</td>
          </tr>
          <tr>
            <td style="padding: 10px 14px; font-size: 13px; color: #4b5563; border-top: 1px solid #e5e7eb;">Remaining Balance</td>
            <td style="padding: 10px 14px; font-size: 13px; font-weight: 600; text-align: right; border-top: 1px solid #e5e7eb;">${safeRemaining}</td>
          </tr>
          <tr>
            <td style="padding: 10px 14px; font-size: 13px; color: #4b5563; border-top: 1px solid #e5e7eb;">Date</td>
            <td style="padding: 10px 14px; font-size: 13px; text-align: right; border-top: 1px solid #e5e7eb;">${safeDate}</td>
          </tr>
          <tr>
            <td style="padding: 10px 14px; font-size: 13px; color: #4b5563; border-top: 1px solid #e5e7eb;">Method</td>
            <td style="padding: 10px 14px; font-size: 13px; text-align: right; border-top: 1px solid #e5e7eb;">${safeMethod}</td>
          </tr>
          ${
            safeRef
              ? `<tr>
                  <td style="padding: 10px 14px; font-size: 13px; color: #4b5563; border-top: 1px solid #e5e7eb;">Reference</td>
                  <td style="padding: 10px 14px; font-size: 13px; text-align: right; border-top: 1px solid #e5e7eb;">${safeRef}</td>
                </tr>`
              : ''
          }
        </table>
        ${
          safeHostedUrl
            ? `<div style="margin: 18px 0;">
                <a href="${escapeHtmlAttr(safeHostedUrl)}" style="display: inline-block; background: #111827; color: #ffffff; text-decoration: none; padding: 10px 18px; border-radius: 4px; font-weight: 600; font-size: 14px;">View Invoice</a>
              </div>`
            : ''
        }
        <p style="margin: 20px 0 0; font-size: 12px; color: #6b7280; border-top: 1px solid #e5e7eb; padding-top: 12px;">
          Sent via <a href="https://www.freeinvoice.live" style="color: #6b7280;">freeinvoice.live</a>.
        </p>
      </div>
    `,
    ...(params.pdfFilename && params.pdfBuffer && params.pdfBuffer.length > 0
      ? {
          attachments: [
            {
              filename: params.pdfFilename,
              content: params.pdfBuffer,
            },
          ],
        }
      : {}),
  });

  if (error) {
    console.error('[email] Resend sendPaymentReceiptEmail error:', error);
    return { delivered: false, skipped: false, id: null };
  }

  return { delivered: true, skipped: false, id: data?.id ?? null };
}
