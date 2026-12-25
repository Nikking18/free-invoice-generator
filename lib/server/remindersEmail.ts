import { Resend } from 'resend';
import { sanitizeSafeUrl } from './schemas';

export type DefaultReminderBucket = '-3d' | '+1d' | '+7d' | '+14d';
export type ReminderBucket = DefaultReminderBucket | (string & {});

export interface ArEmailSendResult {
  id: string | null;
  delivered: boolean;
  simulated?: boolean;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function sanitizeHeaderText(raw: string, fallback = 'FreeInvoice'): string {
  const cleaned = raw.replace(/[\r\n\t\u0000-\u001F\u007F]+/g, ' ').trim();
  return (cleaned || fallback).slice(0, 120);
}

function resolveFromAddress(businessName: string): string {
  const explicit = process.env.RESEND_FROM_EMAIL?.trim();
  if (explicit) return explicit;
  const legacy = process.env.EMAIL_FROM_INVOICES?.trim();
  if (legacy) return legacy;
  const fromDomain = process.env.RESEND_EMAIL_DOMAIN?.trim() || 'mail.freeinvoice.live';
  return `${sanitizeHeaderText(businessName)} via FreeInvoice <invoices@${fromDomain}>`;
}

function interpolateReminderTemplate(
  template: string,
  vars: {
    invoiceNumber: string;
    businessName: string;
    amount: string;
    dueDate: string;
    clientName: string;
  }
): string {
  return template
    .replaceAll('{{invoiceNumber}}', vars.invoiceNumber)
    .replaceAll('{{businessName}}', vars.businessName)
    .replaceAll('{{amount}}', vars.amount)
    .replaceAll('{{dueDate}}', vars.dueDate)
    .replaceAll('{{clientName}}', vars.clientName);
}

function parseBucketDays(bucket: string): number | null {
  const m = /^([+-]?\d+)d$/i.exec(bucket.trim());
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isSafeInteger(n) ? n : null;
}

function reminderCopy(bucket: ReminderBucket, invoiceNumber: string, businessName: string): {
  subject: string;
  heading: string;
  intro: string;
  accentColor: string;
} {
  switch (bucket) {
    case '-3d':
      return {
        subject: `Friendly reminder: Invoice ${invoiceNumber} from ${businessName} is due in 3 days`,
        heading: `Upcoming payment due`,
        intro: `This is a friendly reminder that invoice ${invoiceNumber} from ${businessName} is due in 3 days.`,
        accentColor: '#111827',
      };
    case '+1d':
      return {
        subject: `Payment reminder: Invoice ${invoiceNumber} from ${businessName} is 1 day overdue`,
        heading: `Payment reminder`,
        intro: `Invoice ${invoiceNumber} from ${businessName} was due yesterday and still has an open balance.`,
        accentColor: '#b45309',
      };
    case '+7d':
      return {
        subject: `Overdue reminder: Invoice ${invoiceNumber} from ${businessName} is 7 days past due`,
        heading: `Invoice 7 days past due`,
        intro: `Invoice ${invoiceNumber} from ${businessName} is now 7 days past due. Please review and arrange payment at your earliest convenience.`,
        accentColor: '#c2410c',
      };
    case '+14d':
      return {
        subject: `Urgent reminder: Invoice ${invoiceNumber} from ${businessName} is 14 days past due`,
        heading: `Urgent: 14 days past due`,
        intro: `Invoice ${invoiceNumber} from ${businessName} is now 14 days past due. If you have already paid, please reply to let us know.`,
        accentColor: '#b91c1c',
      };
    default: {
      const days = parseBucketDays(bucket);
      if (days !== null && days < 0) {
        const absDays = Math.abs(days);
        const unit = absDays === 1 ? 'day' : 'days';
        return {
          subject: `Friendly reminder: Invoice ${invoiceNumber} from ${businessName} is due in ${absDays} ${unit}`,
          heading: `Upcoming payment due`,
          intro: `This is a friendly reminder that invoice ${invoiceNumber} from ${businessName} is due in ${absDays} ${unit}.`,
          accentColor: '#111827',
        };
      }
      if (days === 0) {
        return {
          subject: `Payment due today: Invoice ${invoiceNumber} from ${businessName}`,
          heading: `Payment due today`,
          intro: `Invoice ${invoiceNumber} from ${businessName} is due today.`,
          accentColor: '#b45309',
        };
      }
      if (days !== null && days > 0) {
        const unit = days === 1 ? 'day' : 'days';
        return {
          subject: `Overdue reminder: Invoice ${invoiceNumber} from ${businessName} is ${days} ${unit} past due`,
          heading: `Invoice ${days} ${unit} past due`,
          intro: `Invoice ${invoiceNumber} from ${businessName} is now ${days} ${unit} past due. Please review and arrange payment at your earliest convenience.`,
          accentColor: days >= 14 ? '#b91c1c' : '#c2410c',
        };
      }
      return {
        subject: `Payment reminder: Invoice ${invoiceNumber} from ${businessName}`,
        heading: `Payment reminder`,
        intro: `This is a payment reminder for invoice ${invoiceNumber} from ${businessName}.`,
        accentColor: '#111827',
      };
    }
  }
}

export async function sendReminderEmail(params: {
  to: string;
  replyTo?: string;
  businessName: string;
  clientName?: string;
  invoiceNumber: string;
  amountFormatted: string;
  dueDate: string;
  bucket: ReminderBucket;
  hostedUrl: string;
  paymentLink?: string;
  subjectTemplate?: string;
  bodyTemplate?: string;
}): Promise<ArEmailSendResult> {
  const safeBiz = sanitizeHeaderText(params.businessName || 'Your Vendor', 'Your Vendor');
  const safeInvNo = sanitizeHeaderText(params.invoiceNumber, 'Invoice');
  const safeAmount = sanitizeHeaderText(params.amountFormatted, '');
  const safeDue = sanitizeHeaderText(params.dueDate, '');
  const safeClient = sanitizeHeaderText(params.clientName || 'there', 'there');

  const safeHostedUrl = sanitizeSafeUrl(params.hostedUrl, ['https:', 'http:']);
  if (!safeHostedUrl) {
    throw new Error('Invalid hosted invoice URL for reminder email.');
  }

  let safePaymentLink = '';
  if (params.paymentLink?.trim()) {
    const validated = sanitizeSafeUrl(params.paymentLink, ['https:', 'http:', 'upi:']);
    if (validated) safePaymentLink = validated;
  }

  const baseCopy = reminderCopy(params.bucket, safeInvNo, safeBiz);
  const templateVars = {
    invoiceNumber: safeInvNo,
    businessName: safeBiz,
    amount: safeAmount,
    dueDate: safeDue,
    clientName: safeClient,
  };
  const copy = {
    ...baseCopy,
    subject: params.subjectTemplate?.trim()
      ? sanitizeHeaderText(
          interpolateReminderTemplate(params.subjectTemplate, templateVars),
          baseCopy.subject
        ).slice(0, 200)
      : baseCopy.subject,
    intro: params.bodyTemplate?.trim()
      ? interpolateReminderTemplate(params.bodyTemplate, templateVars).slice(0, 1200)
      : baseCopy.intro,
  };
  const apiKey = process.env.RESEND_API_KEY?.trim();

  if (!apiKey) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('RESEND_API_KEY is required in production to send AR reminder emails.');
    }
    const devId = `dev_rem_${Date.now()}`;
    console.info(
      `[email][dev-reminder] bucket=${params.bucket} to=${params.to} subject="${copy.subject}" url=${safeHostedUrl}`
    );
    return { id: devId, delivered: true, simulated: true };
  }

  const resend = new Resend(apiKey);
  const from = resolveFromAddress(safeBiz);
  const payButton = safePaymentLink
    ? `<a href="${escapeHtml(safePaymentLink)}" style="display:inline-block;background:#047857;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:4px;font-weight:700;font-size:14px;margin-right:10px;">Pay Now</a>`
    : '';

  const text = [
    `Hi ${safeClient},`,
    '',
    copy.intro,
    `Invoice: ${safeInvNo}`,
    `Balance due: ${safeAmount}`,
    `Due date: ${safeDue}`,
    '',
    `View invoice: ${safeHostedUrl}`,
    safePaymentLink ? `Pay online: ${safePaymentLink}` : '',
    '',
    `If you have already sent payment, thank you and please disregard this reminder.`,
    `Sent via FreeInvoice (https://www.freeinvoice.live).`,
  ]
    .filter((line) => line !== undefined)
    .join('\n');

  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#111827;">
      <div style="border-bottom:2px solid ${copy.accentColor};padding-bottom:14px;margin-bottom:20px;">
        <p style="margin:0;font-size:11px;text-transform:uppercase;letter-spacing:0.08em;color:#6b7280;font-weight:700;">${escapeHtml(safeBiz)}</p>
        <h2 style="margin:6px 0 0;font-size:20px;font-weight:800;color:${copy.accentColor};">${escapeHtml(copy.heading)}</h2>
      </div>
      <p style="margin:0 0 14px;font-size:14px;line-height:1.5;color:#374151;">Hi ${escapeHtml(safeClient)},</p>
      <p style="margin:0 0 18px;font-size:14px;line-height:1.5;color:#374151;">${escapeHtml(copy.intro)}</p>
      <table style="width:100%;border-collapse:collapse;margin-bottom:20px;background:#f9fafb;border:1px solid #e5e7eb;">
        <tr>
          <td style="padding:10px 14px;font-size:12px;color:#6b7280;font-weight:700;text-transform:uppercase;">Invoice</td>
          <td style="padding:10px 14px;font-size:14px;font-weight:700;text-align:right;color:#111827;">${escapeHtml(safeInvNo)}</td>
        </tr>
        <tr>
          <td style="padding:10px 14px;font-size:12px;color:#6b7280;font-weight:700;text-transform:uppercase;border-top:1px solid #e5e7eb;">Balance Due</td>
          <td style="padding:10px 14px;font-size:16px;font-weight:800;text-align:right;color:#111827;border-top:1px solid #e5e7eb;">${escapeHtml(safeAmount)}</td>
        </tr>
        <tr>
          <td style="padding:10px 14px;font-size:12px;color:#6b7280;font-weight:700;text-transform:uppercase;border-top:1px solid #e5e7eb;">Due Date</td>
          <td style="padding:10px 14px;font-size:13px;font-weight:600;text-align:right;color:#374151;border-top:1px solid #e5e7eb;">${escapeHtml(safeDue)}</td>
        </tr>
      </table>
      <div style="margin:22px 0;">
        ${payButton}
        <a href="${escapeHtml(safeHostedUrl)}" style="display:inline-block;background:#111827;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:4px;font-weight:700;font-size:14px;">View Invoice</a>
      </div>
      <p style="margin:24px 0 0;font-size:12px;color:#6b7280;line-height:1.5;border-top:1px solid #e5e7eb;padding-top:12px;">
        If you have already paid this invoice, please disregard this reminder.
        Sent via <a href="https://www.freeinvoice.live" style="color:#6b7280;">freeinvoice.live</a>.
      </p>
    </div>
  `;

  const { data, error } = await resend.emails.send({
    from,
    to: params.to,
    replyTo: params.replyTo?.trim() || undefined,
    subject: copy.subject,
    text,
    html,
  });

  if (error) {
    throw new Error(error.message || 'Failed to send AR reminder email.');
  }
  return { id: data?.id ?? null, delivered: true };
}

export async function sendRecurringInvoiceNoticeEmail(params: {
  to: string;
  replyTo?: string;
  businessName: string;
  clientName?: string;
  invoiceNumber: string;
  amountFormatted: string;
  dueDate?: string | null;
  hostedUrl: string;
  paymentLink?: string;
  pdfFilename?: string;
  pdfBuffer?: Buffer;
}): Promise<ArEmailSendResult> {
  const safeBiz = sanitizeHeaderText(params.businessName || 'Your Vendor', 'Your Vendor');
  const safeInvNo = sanitizeHeaderText(params.invoiceNumber, 'Invoice');
  const safeAmount = sanitizeHeaderText(params.amountFormatted, '');
  const safeDue = params.dueDate ? sanitizeHeaderText(params.dueDate, '') : '';
  const safeClient = sanitizeHeaderText(params.clientName || 'there', 'there');

  const safeHostedUrl = sanitizeSafeUrl(params.hostedUrl, ['https:', 'http:']);
  if (!safeHostedUrl) {
    throw new Error('Invalid hosted invoice URL for recurring invoice email.');
  }

  let safePaymentLink = '';
  if (params.paymentLink?.trim()) {
    const validated = sanitizeSafeUrl(params.paymentLink, ['https:', 'http:', 'upi:']);
    if (validated) safePaymentLink = validated;
  }

  const subject = `Invoice ${safeInvNo} from ${safeBiz} (${safeAmount})`;
  const apiKey = process.env.RESEND_API_KEY?.trim();

  if (!apiKey) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('RESEND_API_KEY is required in production to send recurring invoice emails.');
    }
    const devId = `dev_rec_${Date.now()}`;
    console.info(
      `[email][dev-recurring] to=${params.to} subject="${subject}" url=${safeHostedUrl}`
    );
    return { id: devId, delivered: true, simulated: true };
  }

  const resend = new Resend(apiKey);
  const from = resolveFromAddress(safeBiz);
  const payButton = safePaymentLink
    ? `<a href="${escapeHtml(safePaymentLink)}" style="display:inline-block;background:#047857;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:4px;font-weight:700;font-size:14px;margin-right:10px;">Pay Now</a>`
    : '';

  const text = [
    `Hi ${safeClient},`,
    '',
    `A new recurring invoice ${safeInvNo} from ${safeBiz} is ready.`,
    `Amount due: ${safeAmount}`,
    safeDue ? `Due date: ${safeDue}` : '',
    '',
    `View & download invoice: ${safeHostedUrl}`,
    safePaymentLink ? `Pay online: ${safePaymentLink}` : '',
    '',
    `Sent via FreeInvoice (https://www.freeinvoice.live).`,
  ]
    .filter(Boolean)
    .join('\n');

  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#111827;">
      <div style="border-bottom:2px solid #111827;padding-bottom:14px;margin-bottom:20px;">
        <p style="margin:0;font-size:11px;text-transform:uppercase;letter-spacing:0.08em;color:#6b7280;font-weight:700;">Recurring invoice from ${escapeHtml(safeBiz)}</p>
        <h2 style="margin:6px 0 0;font-size:20px;font-weight:800;">Invoice ${escapeHtml(safeInvNo)}</h2>
      </div>
      <p style="margin:0 0 16px;font-size:14px;line-height:1.5;color:#374151;">Hi ${escapeHtml(safeClient)}, a new scheduled invoice is ready for review and payment.</p>
      <table style="width:100%;border-collapse:collapse;margin-bottom:20px;background:#f9fafb;border:1px solid #e5e7eb;">
        <tr>
          <td style="padding:10px 14px;font-size:12px;color:#6b7280;font-weight:700;text-transform:uppercase;">Amount Due</td>
          <td style="padding:10px 14px;font-size:16px;font-weight:800;text-align:right;color:#111827;">${escapeHtml(safeAmount)}</td>
        </tr>
        ${
          safeDue
            ? `<tr>
                <td style="padding:10px 14px;font-size:12px;color:#6b7280;font-weight:700;text-transform:uppercase;border-top:1px solid #e5e7eb;">Due Date</td>
                <td style="padding:10px 14px;font-size:13px;font-weight:600;text-align:right;color:#374151;border-top:1px solid #e5e7eb;">${escapeHtml(safeDue)}</td>
              </tr>`
            : ''
        }
      </table>
      <div style="margin:22px 0;">
        ${payButton}
        <a href="${escapeHtml(safeHostedUrl)}" style="display:inline-block;background:#111827;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:4px;font-weight:700;font-size:14px;">View &amp; Download Invoice</a>
      </div>
      <p style="margin:24px 0 0;font-size:12px;color:#6b7280;line-height:1.5;border-top:1px solid #e5e7eb;padding-top:12px;">
        Sent via <a href="https://www.freeinvoice.live" style="color:#6b7280;">freeinvoice.live</a>.
      </p>
    </div>
  `;

  const { data, error } = await resend.emails.send({
    from,
    to: params.to,
    replyTo: params.replyTo?.trim() || undefined,
    subject,
    text,
    html,
    ...(params.pdfFilename && params.pdfBuffer && params.pdfBuffer.byteLength > 0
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
    throw new Error(error.message || 'Failed to send recurring invoice email.');
  }
  return { id: data?.id ?? null, delivered: true };
}
