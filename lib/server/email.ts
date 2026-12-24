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
    ? email.html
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

  const textLines = [
    `Invoice ${params.invoiceNumber} from ${safeBizDisplay}`,
    `Amount due: ${params.amountFormatted}`,
    params.dueDateFormatted ? `Due date: ${params.dueDateFormatted}` : '',
    params.personalNote ? `\n${params.personalNote}\n` : '',
    `View & download invoice: ${safeHostedUrl}`,
    safePaymentLink ? `Pay online: ${safePaymentLink}` : '',
    '',
    `The PDF invoice is also attached to this email. Reply directly to contact ${safeBizDisplay}.`,
  ].filter(Boolean);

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
