import { getInvoiceCurrency, toLocalISODate } from './calculations';
import { sanitizeISODate } from './invoiceDefaults';
import type { BusinessProfile, Invoice } from './types';

/** UTF-8 Byte Order Mark so Microsoft Excel opens Unicode characters (€, £, ₹, accents) cleanly. */
export const UTF8_BOM = '\uFEFF';

export const INVOICE_CSV_HEADERS = [
  'Invoice Number',
  'Status',
  'Issue Date',
  'Due Date',
  'Client Name',
  'Client Email',
  'Currency',
  'Subtotal',
  'Discount',
  'Tax',
  'Shipping',
  'Grand Total',
  'Amount Paid',
  'Balance Due',
  'Payment Terms',
] as const;

/**
 * Matches spreadsheet formula-injection triggers per OWASP CSV Injection guidance:
 * leading `=`, `+`, `-`, `@`, `\t`, `\r` (plus leading ASCII spaces before formula operators).
 */
const FORMULA_INJECTION_RE = /^(?:[=+\-@\t\r]| +[=+\-@])/;

const CURRENCY_DECIMALS_CACHE = new Map<string, number>();

/**
 * Neutralizes CSV / spreadsheet formula injection by prefixing dangerous leading
 * characters (`=`, `+`, `-`, `@`, `\t`, `\r`) with a single quote (`'`).
 */
export function neutralizeCsvFormula(raw: string): string {
  if (!raw) return '';
  return FORMULA_INJECTION_RE.test(raw) ? `'${raw}` : raw;
}

/**
 * Serializes a single cell according to RFC-4180 with formula-injection neutralization:
 * 1. Neutralizes formula triggers first.
 * 2. Quotes fields containing commas, double quotes, CR, or LF, escaping `"` as `""`.
 */
export function escapeCsvField(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const raw =
    typeof value === 'number'
      ? Number.isFinite(value)
        ? String(value)
        : ''
      : String(value);

  const safe = neutralizeCsvFormula(raw);

  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * Resolves standard ISO-4217 minor-unit precision for a currency code (e.g. USD=2, JPY=0, KWD=3).
 */
export function getCurrencyFractionDigits(currencyCode = 'USD'): number {
  const code = (currencyCode || 'USD').trim().toUpperCase();
  const cached = CURRENCY_DECIMALS_CACHE.get(code);
  if (cached !== undefined) return cached;

  let digits = 2;
  if (/^[A-Z]{3}$/.test(code)) {
    try {
      const resolved = new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: code,
      }).resolvedOptions();
      if (typeof resolved.maximumFractionDigits === 'number') {
        digits = resolved.maximumFractionDigits;
      }
    } catch {
      digits = 2;
    }
  }

  CURRENCY_DECIMALS_CACHE.set(code, digits);
  return digits;
}

/**
 * Formats a numeric invoice amount as a plain decimal string (no currency symbols or
 * thousands separators) respecting the currency's ISO-4217 precision so spreadsheets
 * and accounting tools (Excel, QuickBooks, Xero) can sum columns directly.
 */
export function formatCsvAmount(value: unknown, currencyCode = 'USD'): string {
  const num = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  const decimals = getCurrencyFractionDigits(currencyCode);
  const factor = 10 ** decimals;
  const rounded = Math.round((num + Math.sign(num) * Number.EPSILON) * factor) / factor;
  const normalized = Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
  return normalized.toFixed(decimals);
}

const ISO_DATE_PREFIX_RE = /^\d{4}-\d{2}-\d{2}(?:$|[T ])/;

/**
 * Normalizes an invoice date to unambiguous ISO `YYYY-MM-DD` for clean spreadsheet sorting
 * across US/EU locales. Returns `''` for missing or invalid dates (never `"Invalid Date"`).
 */
export function formatCsvDate(dateStr: unknown): string {
  if (typeof dateStr !== 'string') return '';
  const trimmed = dateStr.trim();
  if (!trimmed) return '';

  const iso = sanitizeISODate(trimmed, '');
  if (iso) return iso;

  // Reject impossible ISO-shaped calendar dates (e.g. 2026-02-31) instead of letting Date roll over
  if (ISO_DATE_PREFIX_RE.test(trimmed)) {
    return '';
  }

  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return toLocalISODate(parsed);
  }
  return '';
}

function nonNegativeNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;
}

/**
 * Pure RFC-4180 invoice ledger CSV serializer with UTF-8 BOM and formula neutralization.
 */
export function serializeInvoicesToCsv(
  invoices: readonly Invoice[],
  businessProfile?: Pick<BusinessProfile, 'defaultCurrency' | 'defaultCurrencySymbol'>
): string {
  const fallbackProfile: Pick<BusinessProfile, 'defaultCurrency' | 'defaultCurrencySymbol'> =
    businessProfile ?? {
      defaultCurrency: 'USD',
      defaultCurrencySymbol: '$',
    };

  const headerLine = INVOICE_CSV_HEADERS.map((h) => escapeCsvField(h)).join(',');
  if (!invoices || invoices.length === 0) {
    return `${UTF8_BOM}${headerLine}`;
  }

  const rows = invoices.map((inv) => {
    const resolvedCurrency = getInvoiceCurrency(inv, fallbackProfile);
    const currency = (resolvedCurrency.code || 'USD').trim().toUpperCase();

    const subtotal = nonNegativeNumber(inv.subtotal);
    const discount = nonNegativeNumber(inv.discountTotal);
    const tax = nonNegativeNumber(inv.taxTotal);
    const shipping = nonNegativeNumber(inv.shippingFee);
    const grandTotal = nonNegativeNumber(inv.grandTotal);
    const amountPaid =
      inv.status === 'Paid'
        ? nonNegativeNumber(inv.netPayable ?? grandTotal)
        : nonNegativeNumber(inv.amountPaid);
    const balanceDue = inv.status === 'Paid' ? 0 : nonNegativeNumber(inv.balanceDue);

    const cells: string[] = [
      inv.invoiceNumber || '',
      inv.status || 'Draft',
      formatCsvDate(inv.date),
      formatCsvDate(inv.dueDate),
      inv.clientName || '',
      inv.clientEmail || '',
      currency,
      formatCsvAmount(subtotal, currency),
      formatCsvAmount(discount, currency),
      formatCsvAmount(tax, currency),
      formatCsvAmount(shipping, currency),
      formatCsvAmount(grandTotal, currency),
      formatCsvAmount(amountPaid, currency),
      formatCsvAmount(balanceDue, currency),
      inv.paymentTerms || '',
    ];

    return cells.map((cell) => escapeCsvField(cell)).join(',');
  });

  return `${UTF8_BOM}${[headerLine, ...rows].join('\r\n')}`;
}

export function buildInvoicesCsvFilename(now: Date = new Date()): string {
  return `freeinvoice-ledger-${toLocalISODate(now)}.csv`;
}

/**
 * Triggers a client-side download of the serialized invoice CSV ledger.
 */
export function downloadInvoicesCsv(
  invoices: readonly Invoice[],
  businessProfile?: Pick<BusinessProfile, 'defaultCurrency' | 'defaultCurrencySymbol'>,
  options?: { filename?: string; now?: Date }
): { filename: string; rowCount: number } {
  const csv = serializeInvoicesToCsv(invoices, businessProfile);
  const filename = options?.filename ?? buildInvoicesCsvFilename(options?.now);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);

  return { filename, rowCount: invoices.length };
}
