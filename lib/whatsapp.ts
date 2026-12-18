import { formatCurrency, formatDate, getInvoiceCurrency } from './calculations';
import type { BusinessProfile, Invoice } from './types';

/**
 * Strips formatting from a phone number to return pure E.164 digits (without leading '+')
 * suitable for `https://wa.me/<digits>`. Returns null if too short.
 */
export function normalizeWhatsAppPhone(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  return digits;
}

export function buildWhatsAppInvoiceMessage(params: {
  invoice: Invoice;
  profile: BusinessProfile;
  hostedUrl: string;
  customNote?: string;
}): string {
  const { invoice, profile, hostedUrl, customNote } = params;
  const { code, symbol } = getInvoiceCurrency(invoice, profile);
  const amountDue = invoice.status === 'Paid' ? 0 : Math.max(0, invoice.balanceDue);
  const amountText = formatCurrency(amountDue, code, symbol);
  const bizName = profile.name?.trim() || 'Our Business';
  const greetingName = invoice.clientName?.trim();

  const lines: string[] = [];
  lines.push(greetingName ? `Hi ${greetingName},` : 'Hello,');
  lines.push(
    invoice.status === 'Paid'
      ? `Here is your paid invoice *${invoice.invoiceNumber}* from *${bizName}* (Amount due: *${amountText}*).`
      : `Here is invoice *${invoice.invoiceNumber}* from *${bizName}* — amount due: *${amountText}*.`
  );
  if (invoice.dueDate) {
    lines.push(`Due date: ${formatDate(invoice.dueDate)}`);
  }
  if (customNote?.trim()) {
    lines.push('');
    lines.push(customNote.trim());
  }
  lines.push('');
  lines.push(`View & download PDF: ${hostedUrl}`);
  if (invoice.paymentLink?.trim()) {
    lines.push(`Pay online: ${invoice.paymentLink.trim()}`);
  }
  lines.push('');
  lines.push('Thank you!');
  return lines.join('\n');
}

export function buildWhatsAppUrl(phoneRaw: string | undefined | null, message: string): string {
  const digits = normalizeWhatsAppPhone(phoneRaw);
  const encoded = encodeURIComponent(message);
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function canSharePdfFiles(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.canShare !== 'function') {
    return false;
  }
  try {
    const probe = new File(['%PDF-1.4'], 'probe.pdf', { type: 'application/pdf' });
    return navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}
