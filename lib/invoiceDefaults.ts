import {
  ALL_DOCUMENT_TYPES,
  ALL_TEMPLATE_STYLES,
  BusinessProfile,
  Client,
  CURRENCIES,
  DocumentType,
  Invoice,
  InvoiceLanguage,
  InvoiceStatus,
  LineItem,
  PAYMENT_TERMS_OPTIONS,
  PdfTemplateStyle,
  ReusableItem,
} from './types';
import { calculateInvoiceTotals, localToday, parseLocalDate, toLocalISODate } from './calculations';
import type { ImportBackupInput } from './repo/types';

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const VALID_DOCUMENT_TYPES = new Set<DocumentType>(ALL_DOCUMENT_TYPES);
const VALID_STATUSES = new Set<InvoiceStatus>([
  'Draft',
  'Sent',
  'Viewed',
  'Paid',
  'Overdue',
  'Cancelled',
]);
const VALID_TEMPLATES = new Set<PdfTemplateStyle>(ALL_TEMPLATE_STYLES);
const VALID_LANGUAGES = new Set<InvoiceLanguage>(['en', 'es', 'fr', 'de']);
const CURRENCY_RE = /^[A-Z]{3}$/;

/** Strictly validates a real calendar YYYY-MM-DD string (rejects empty, malformed, and impossible dates like 2026-02-31). */
export function isValidISODate(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  const match = ISO_DATE_RE.exec(trimmed);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const d = new Date(year, month - 1, day);
  return (
    !Number.isNaN(d.getTime()) &&
    d.getFullYear() === year &&
    d.getMonth() === month - 1 &&
    d.getDate() === day
  );
}

/** Normalizes a date value to a valid YYYY-MM-DD string, or returns fallback. */
export function sanitizeISODate(value: unknown, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  if (isValidISODate(trimmed)) return trimmed;
  // Accept valid ISO timestamps like 2026-12-18T10:00:00.000Z by checking date prefix + valid Date
  const prefix = trimmed.slice(0, 10);
  if (trimmed.length > 10 && isValidISODate(prefix)) {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) return prefix;
  }
  return fallback;
}

/** Formats a date string safely for UI display — never renders "Invalid Date" or garbage. */
export function formatSafeDate(dateStr: unknown, fallback = '—'): string {
  if (typeof dateStr !== 'string') return fallback;
  const trimmed = dateStr.trim();
  if (!trimmed) return fallback;

  if (ISO_DATE_RE.test(trimmed)) {
    if (!isValidISODate(trimmed)) return fallback;
    const d = parseLocalDate(trimmed);
    if (!d || Number.isNaN(d.getTime())) return fallback;
    return d.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  }

  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return fallback;
  return d.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

/** Formats a timestamp safely with locale date+time — never renders "Invalid Date". */
export function formatSafeDateTime(iso: unknown, fallback = '—'): string {
  if (typeof iso !== 'string' && typeof iso !== 'number') return fallback;
  if (typeof iso === 'string' && !iso.trim()) return fallback;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return fallback;
  return d.toLocaleString();
}

/**
 * Generates clean sequential duplicate invoice numbers:
 *   INV-0001 -> INV-0001-COPY -> INV-0001-COPY-2 -> INV-0001-COPY-3 ...
 * Skips any number already present in `existingNumbers`.
 */
export function generateSequentialCopyNumber(
  baseNumber: string,
  existingNumbers: Iterable<string> = []
): string {
  const existingSet = new Set<string>();
  for (const num of existingNumbers) {
    if (typeof num === 'string' && num.trim()) {
      existingSet.add(num.trim().toLowerCase());
    }
  }

  const trimmed = (baseNumber || '').trim() || 'INV-0001';
  const suffixMatch = /^(.*?)-COPY(?:-(\d+))?$/i.exec(trimmed);
  const rawRoot = (suffixMatch ? suffixMatch[1] : trimmed).trim() || 'INV-0001';
  const root = rawRoot.slice(0, 50);

  // If duplicating an existing -COPY or -COPY-N, start after its sequence index
  if (suffixMatch) {
    const startN = suffixMatch[2] ? Math.max(2, parseInt(suffixMatch[2], 10) + 1) : 2;
    for (let n = startN; n < 10_000; n += 1) {
      const candidate = `${root}-COPY-${n}`;
      if (!existingSet.has(candidate.toLowerCase())) return candidate;
    }
  } else {
    const first = `${root}-COPY`;
    if (!existingSet.has(first.toLowerCase())) return first;
    for (let n = 2; n < 10_000; n += 1) {
      const candidate = `${root}-COPY-${n}`;
      if (!existingSet.has(candidate.toLowerCase())) return candidate;
    }
  }

  return `${root}-COPY-${Date.now().toString().slice(-4)}`;
}

/** Compute a due date from an issue date + payment terms label (e.g. "Net 30 Days"). */
export function computeDueDate(issueDate: string, paymentTerms: string, fallbackDays = 15): string {
  const term = PAYMENT_TERMS_OPTIONS.find((t) => t.label === paymentTerms);
  const days = term && term.days >= 0 ? term.days : fallbackDays;
  const base = isValidISODate(issueDate) ? (parseLocalDate(issueDate) ?? new Date()) : new Date();
  const due = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
  return toLocalISODate(due);
}

interface BlankInvoiceOptions {
  /** Pre-fill a starter line item (used for the very first invoice a visitor sees). */
  withSampleItem?: boolean;
  now?: Date;
}

/**
 * Single source of truth for creating a new invoice draft.
 * Respects the profile's default payment terms, tax rate, template, language and currency,
 * and stores correctly computed totals.
 */
export function createBlankInvoice(
  profile: BusinessProfile,
  invoiceNumber: string,
  opts: BlankInvoiceOptions = {}
): Invoice {
  const now = opts.now ?? new Date();
  const stamp = now.getTime();
  const today = opts.now ? toLocalISODate(now) : localToday();
  const paymentTerms = profile.defaultPaymentTerms || 'Net 15 Days';
  const currencyCode = profile.defaultCurrency || 'USD';
  const currencySymbol =
    profile.defaultCurrencySymbol || CURRENCIES.find((c) => c.code === currencyCode)?.symbol || '$';

  const lineItems = [
    {
      id: `item-1-${stamp}`,
      description: opts.withSampleItem ? 'Professional Services' : '',
      quantity: 1,
      unitType: 'hour',
      unitPrice: opts.withSampleItem ? 100 : 0,
      discount: 0,
      taxable: true,
    },
  ];

  const taxRate = profile.defaultTaxRate || 0;
  const totals = calculateInvoiceTotals(
    lineItems,
    'flat',
    0,
    taxRate,
    0,
    0,
    'Draft',
    currencyCode,
    { taxInclusive: false, withholdingTaxRate: 0 }
  );

  return {
    id: `inv-${stamp}`,
    invoiceNumber,
    date: today,
    dueDate: computeDueDate(today, paymentTerms),
    paymentTerms,
    status: 'Draft',
    clientName: '',
    clientCompany: '',
    clientEmail: '',
    clientPhone: '',
    clientTaxId: '',
    clientAddress: '',
    templateStyle: profile.defaultTemplateStyle || 'classic',
    invoiceLanguage: profile.defaultInvoiceLanguage || 'en',
    currencyCode,
    currencySymbol,
    lineItems,
    invoiceDiscountType: 'flat',
    invoiceDiscountValue: 0,
    taxRate,
    shippingFee: 0,
    amountPaid: 0,
    taxMode: 'exclusive',
    withholdingRateBps: 0,
    reminderEnabled: true,
    notes: profile.defaultNotes || '',
    paymentInstructions: '',
    paymentLink: profile.defaultPaymentLink || '',
    terms: profile.defaultTerms || '',
    ...totals,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
}

// ============================================================================
// Backup Validation & Corrupt Row Sanitization
// ============================================================================

export interface BackupSanitizationResult {
  sanitized: ImportBackupInput;
  skippedCorrupt: {
    clients: number;
    items: number;
    invoices: number;
    total: number;
  };
  warnings: string[];
  hasValidData: boolean;
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function safeStr(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.length > maxLen ? val.slice(0, maxLen) : val;
}

function safeIsoTimestamp(val: unknown, fallbackIso: string): string {
  if (typeof val !== 'string' || !val.trim()) return fallbackIso;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? fallbackIso : d.toISOString();
}

function sanitizeClientSafeUrl(
  raw: unknown,
  allowedProtocols: readonly string[]
): { value: string; stripped: boolean } {
  if (typeof raw !== 'string') return { value: '', stripped: false };
  const trimmed = raw.trim();
  if (!trimmed) return { value: '', stripped: false };
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return { value: '', stripped: true };

  let candidate = trimmed;
  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate);
  if (!hasScheme) {
    if (allowedProtocols.includes('https:') && !candidate.startsWith('//') && candidate.includes('.')) {
      candidate = `https://${candidate}`;
    } else {
      return { value: '', stripped: true };
    }
  }
  try {
    const parsed = new URL(candidate);
    if (!allowedProtocols.includes(parsed.protocol)) {
      return { value: '', stripped: true };
    }
    if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && !parsed.hostname) {
      return { value: '', stripped: true };
    }
    return { value: parsed.toString().slice(0, 500), stripped: false };
  } catch {
    return { value: '', stripped: true };
  }
}

function isFiniteNonNeg(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0 && val <= 1e11;
}

/**
 * Validates and cleans a backup JSON payload for both Cloud and Local restore.
 * Gracefully skips corrupt/malformed rows, repairs unsafe dates/URLs, and returns
 * a clear warning summary so valid rows still import cleanly.
 */
export function sanitizeBackupPayload(raw: unknown): BackupSanitizationResult {
  const nowIso = new Date().toISOString();
  const today = localToday();
  const warnings: string[] = [];
  const skippedCorrupt = { clients: 0, items: 0, invoices: 0, total: 0 };

  if (!isPlainRecord(raw)) {
    return {
      sanitized: {
        version: '1.0',
        exportedAt: nowIso,
        clients: [],
        items: [],
        invoices: [],
      },
      skippedCorrupt,
      warnings: ['Backup file is not a valid JSON object.'],
      hasValidData: false,
    };
  }

  // 1. Business Profile
  let sanitizedProfile: BusinessProfile | undefined;
  if (raw.businessProfile !== undefined && raw.businessProfile !== null) {
    if (!isPlainRecord(raw.businessProfile)) {
      warnings.push('Skipped malformed business profile section.');
    } else {
      const bp = raw.businessProfile;
      const webCheck = sanitizeClientSafeUrl(bp.website, ['https:', 'http:']);
      if (webCheck.stripped) {
        warnings.push('Cleared an invalid website URL from the imported business profile.');
      }
      const payLinkCheck = sanitizeClientSafeUrl(bp.defaultPaymentLink, ['https:', 'http:', 'upi:']);
      if (payLinkCheck.stripped) {
        warnings.push('Cleared an invalid default payment link from the imported business profile.');
      }

      const rawCurrency = safeStr(bp.defaultCurrency, 10).trim().toUpperCase();
      const defaultCurrency = CURRENCY_RE.test(rawCurrency) ? rawCurrency : 'USD';
      const defaultTaxRate =
        typeof bp.defaultTaxRate === 'number' &&
        Number.isFinite(bp.defaultTaxRate) &&
        bp.defaultTaxRate >= 0 &&
        bp.defaultTaxRate <= 100
          ? bp.defaultTaxRate
          : 0;
      const templateCandidate = safeStr(bp.defaultTemplateStyle, 20) as PdfTemplateStyle;
      const langCandidate = safeStr(bp.defaultInvoiceLanguage, 10) as InvoiceLanguage;
      const accentCandidate = safeStr(bp.brandAccentColor, 20).trim();

      sanitizedProfile = {
        name: safeStr(bp.name, 200),
        ownerName: safeStr(bp.ownerName, 200),
        email: safeStr(bp.email, 320).trim(),
        phone: safeStr(bp.phone, 60),
        website: webCheck.value.slice(0, 300),
        address: safeStr(bp.address, 1000),
        taxId: safeStr(bp.taxId, 80),
        logoBase64: typeof bp.logoBase64 === 'string' ? bp.logoBase64 : '',
        logoUrl: typeof bp.logoUrl === 'string' ? bp.logoUrl.slice(0, 500) : null,
        defaultCurrency,
        defaultCurrencySymbol:
          safeStr(bp.defaultCurrencySymbol, 8) ||
          CURRENCIES.find((c) => c.code === defaultCurrency)?.symbol ||
          '$',
        defaultTaxRate,
        defaultPaymentTerms: safeStr(bp.defaultPaymentTerms, 60) || 'Net 15 Days',
        defaultNotes: safeStr(bp.defaultNotes, 3000),
        defaultTerms: safeStr(bp.defaultTerms, 3000),
        defaultTemplateStyle: VALID_TEMPLATES.has(templateCandidate) ? templateCandidate : 'classic',
        defaultInvoiceLanguage: VALID_LANGUAGES.has(langCandidate) ? langCandidate : 'en',
        defaultPaymentLink: payLinkCheck.value,
        brandAccentColor: /^#[0-9a-fA-F]{6}$/.test(accentCandidate) ? accentCandidate : '#111827',
        invoiceNumberPrefix: safeStr(bp.invoiceNumberPrefix, 16) || 'INV-',
      };
    }
  }

  // 2. Clients
  const cleanClients: Client[] = [];
  if (raw.clients !== undefined) {
    if (!Array.isArray(raw.clients)) {
      warnings.push('Skipped malformed clients list (expected an array).');
    } else {
      raw.clients.forEach((entry, idx) => {
        if (!isPlainRecord(entry) || typeof entry.name !== 'string' || !entry.name.trim()) {
          skippedCorrupt.clients += 1;
          return;
        }
        cleanClients.push({
          id: safeStr(entry.id, 120).trim() || `cli-imp-${Date.now()}-${idx}`,
          name: entry.name.trim().slice(0, 200),
          company: safeStr(entry.company, 200),
          email: safeStr(entry.email, 320).trim(),
          phone: safeStr(entry.phone, 60),
          taxId: safeStr(entry.taxId, 80),
          address: safeStr(entry.address, 1000),
          notes: safeStr(entry.notes, 3000),
          createdAt: safeIsoTimestamp(entry.createdAt, nowIso),
          updatedAt: safeIsoTimestamp(entry.updatedAt, nowIso),
        });
      });
    }
  }

  // 3. Reusable Items
  const cleanItems: ReusableItem[] = [];
  if (raw.items !== undefined) {
    if (!Array.isArray(raw.items)) {
      warnings.push('Skipped malformed items list (expected an array).');
    } else {
      raw.items.forEach((entry, idx) => {
        if (!isPlainRecord(entry) || typeof entry.name !== 'string' || !entry.name.trim()) {
          skippedCorrupt.items += 1;
          return;
        }
        const price = entry.defaultUnitPrice === undefined ? 0 : entry.defaultUnitPrice;
        if (!isFiniteNonNeg(price)) {
          skippedCorrupt.items += 1;
          return;
        }
        cleanItems.push({
          id: safeStr(entry.id, 120).trim() || `itm-imp-${Date.now()}-${idx}`,
          name: entry.name.trim().slice(0, 200),
          description: safeStr(entry.description, 1000),
          unitType: safeStr(entry.unitType, 40).trim() || 'hour',
          defaultUnitPrice: price,
          taxable: Boolean(entry.taxable),
          createdAt: safeIsoTimestamp(entry.createdAt, nowIso),
          updatedAt: safeIsoTimestamp(entry.updatedAt, nowIso),
        });
      });
    }
  }

  // 4. Invoices
  const cleanInvoices: Invoice[] = [];
  let repairedDateCount = 0;
  let strippedPaymentLinkCount = 0;
  let truncatedLineItemInvoices = 0;

  if (raw.invoices !== undefined) {
    if (!Array.isArray(raw.invoices)) {
      warnings.push('Skipped malformed invoices list (expected an array).');
    } else {
      raw.invoices.forEach((entry, idx) => {
        if (!isPlainRecord(entry)) {
          skippedCorrupt.invoices += 1;
          return;
        }
        if (typeof entry.invoiceNumber !== 'string' || !entry.invoiceNumber.trim()) {
          skippedCorrupt.invoices += 1;
          return;
        }
        if (entry.lineItems !== undefined && !Array.isArray(entry.lineItems)) {
          skippedCorrupt.invoices += 1;
          return;
        }

        const taxRate = entry.taxRate === undefined ? 0 : entry.taxRate;
        const shippingFee = entry.shippingFee === undefined ? 0 : entry.shippingFee;
        const amountPaid = entry.amountPaid === undefined ? 0 : entry.amountPaid;
        const discountVal =
          entry.invoiceDiscountValue === undefined ? 0 : entry.invoiceDiscountValue;
        const discountType: 'flat' | 'percent' =
          entry.invoiceDiscountType === 'percent' ? 'percent' : 'flat';

        if (
          typeof taxRate !== 'number' ||
          !Number.isFinite(taxRate) ||
          taxRate < 0 ||
          taxRate > 100 ||
          !isFiniteNonNeg(shippingFee) ||
          !isFiniteNonNeg(amountPaid) ||
          !isFiniteNonNeg(discountVal)
        ) {
          skippedCorrupt.invoices += 1;
          return;
        }

        const rawLines = Array.isArray(entry.lineItems) ? entry.lineItems : [];
        const validLines: LineItem[] = [];
        for (let liIdx = 0; liIdx < rawLines.length; liIdx += 1) {
          const li = rawLines[liIdx];
          if (!isPlainRecord(li)) continue;
          const qty = li.quantity === undefined ? 1 : li.quantity;
          const unitPrice = li.unitPrice === undefined ? 0 : li.unitPrice;
          const discount = li.discount === undefined ? 0 : li.discount;
          if (
            typeof qty !== 'number' ||
            !Number.isFinite(qty) ||
            qty < 0 ||
            qty > 1e9 ||
            !isFiniteNonNeg(unitPrice) ||
            !isFiniteNonNeg(discount)
          ) {
            continue;
          }
          validLines.push({
            id: safeStr(li.id, 100).trim() || `line-${idx}-${liIdx}`,
            description: safeStr(li.description, 1000),
            quantity: qty,
            unitType: safeStr(li.unitType, 40) || 'hour',
            unitPrice,
            discount,
            taxable: Boolean(li.taxable),
          });
        }

        if (rawLines.length > 0 && validLines.length === 0) {
          skippedCorrupt.invoices += 1;
          return;
        }

        const cappedLines = validLines.slice(0, 100);
        if (validLines.length > 100) {
          truncatedLineItemInvoices += 1;
        }

        const createdAt = safeIsoTimestamp(entry.createdAt, nowIso);
        const updatedAt = safeIsoTimestamp(entry.updatedAt, createdAt);
        const fallbackDate = sanitizeISODate(createdAt, today) || today;
        const cleanDate = sanitizeISODate(entry.date, '');
        if (!cleanDate) {
          repairedDateCount += 1;
        }
        const rawDueDate = typeof entry.dueDate === 'string' ? entry.dueDate.trim() : '';
        const cleanDueDate = sanitizeISODate(rawDueDate, '');
        if (rawDueDate && !cleanDueDate) {
          repairedDateCount += 1;
        }
        const rawServiceDate = typeof entry.serviceDate === 'string' ? entry.serviceDate.trim() : '';
        const cleanServiceDate = sanitizeISODate(rawServiceDate, '');
        if (rawServiceDate && !cleanServiceDate) {
          repairedDateCount += 1;
        }

        const docTypeCandidate = safeStr(entry.documentType, 20) as DocumentType;
        const documentType = VALID_DOCUMENT_TYPES.has(docTypeCandidate)
          ? docTypeCandidate
          : undefined;
        const reverseCharge = entry.reverseCharge === true ? true : undefined;
        const smallBusinessExempt =
          entry.smallBusinessExempt === true ? true : undefined;
        const secondaryTaxLabel = safeStr(entry.secondaryTaxLabel, 40).trim() || undefined;
        const secondaryTaxRate =
          typeof entry.secondaryTaxRate === 'number' &&
          Number.isFinite(entry.secondaryTaxRate) &&
          entry.secondaryTaxRate > 0
            ? Math.min(100, entry.secondaryTaxRate)
            : undefined;

        const statusCandidate = safeStr(entry.status, 20) as InvoiceStatus;
        const status: InvoiceStatus = VALID_STATUSES.has(statusCandidate)
          ? statusCandidate
          : 'Draft';

        const templateCandidate = safeStr(entry.templateStyle, 20) as PdfTemplateStyle;
        const langCandidate = safeStr(entry.invoiceLanguage, 10) as InvoiceLanguage;
        const rawCurr = safeStr(entry.currencyCode, 10).trim().toUpperCase();
        const currencyCode = CURRENCY_RE.test(rawCurr)
          ? rawCurr
          : sanitizedProfile?.defaultCurrency || 'USD';
        const currencySymbol =
          safeStr(entry.currencySymbol, 8) ||
          CURRENCIES.find((c) => c.code === currencyCode)?.symbol ||
          sanitizedProfile?.defaultCurrencySymbol ||
          '$';

        const clampedDiscount = discountType === 'percent' ? Math.min(100, discountVal) : discountVal;
        const payLinkCheck = sanitizeClientSafeUrl(entry.paymentLink, ['https:', 'http:', 'upi:']);
        if (payLinkCheck.stripped) {
          strippedPaymentLinkCount += 1;
        }

        const taxMode: 'exclusive' | 'inclusive' =
          entry.taxMode === 'inclusive' ? 'inclusive' : 'exclusive';
        const withholdingRateBps =
          typeof entry.withholdingRateBps === 'number' &&
          Number.isFinite(entry.withholdingRateBps) &&
          entry.withholdingRateBps >= 0 &&
          entry.withholdingRateBps <= 10_000
            ? Math.round(entry.withholdingRateBps)
            : 0;
        const depositRequired =
          entry.depositRequired === null
            ? null
            : isFiniteNonNeg(entry.depositRequired) && entry.depositRequired > 0
              ? entry.depositRequired
              : undefined;
        const reminderEnabled =
          typeof entry.reminderEnabled === 'boolean' ? entry.reminderEnabled : true;

        const totals = calculateInvoiceTotals(
          cappedLines,
          discountType,
          clampedDiscount,
          taxRate,
          shippingFee,
          amountPaid,
          status,
          currencyCode,
          {
            reverseCharge,
            smallBusinessExempt,
            secondaryTaxRate,
            taxInclusive: taxMode === 'inclusive',
            withholdingTaxRate: withholdingRateBps / 100,
          }
        );

        cleanInvoices.push({
          id: safeStr(entry.id, 120).trim() || `inv-imp-${Date.now()}-${idx}`,
          invoiceNumber: entry.invoiceNumber.trim().slice(0, 60),
          date: cleanDate || fallbackDate,
          dueDate: cleanDueDate,
          paymentTerms: safeStr(entry.paymentTerms, 60) || 'Net 15 Days',
          status,
          clientId: typeof entry.clientId === 'string' ? entry.clientId.trim().slice(0, 120) : undefined,
          clientName: safeStr(entry.clientName, 200),
          clientCompany: safeStr(entry.clientCompany, 200),
          clientEmail: safeStr(entry.clientEmail, 320).trim(),
          clientPhone: safeStr(entry.clientPhone, 60),
          clientTaxId: safeStr(entry.clientTaxId, 80),
          clientAddress: safeStr(entry.clientAddress, 1000),
          projectTitle: safeStr(entry.projectTitle, 200),
          poNumber: safeStr(entry.poNumber, 80),
          ...(documentType ? { documentType } : {}),
          ...(cleanServiceDate ? { serviceDate: cleanServiceDate } : {}),
          ...(reverseCharge ? { reverseCharge: true } : {}),
          ...(smallBusinessExempt ? { smallBusinessExempt: true } : {}),
          ...(secondaryTaxLabel ? { secondaryTaxLabel } : {}),
          ...(secondaryTaxRate !== undefined ? { secondaryTaxRate } : {}),
          templateStyle: VALID_TEMPLATES.has(templateCandidate) ? templateCandidate : undefined,
          invoiceLanguage: VALID_LANGUAGES.has(langCandidate) ? langCandidate : undefined,
          currencyCode,
          currencySymbol,
          lineItems: cappedLines,
          invoiceDiscountType: discountType,
          invoiceDiscountValue: clampedDiscount,
          taxRate,
          shippingFee,
          amountPaid: status === 'Paid' ? (totals.netPayable ?? totals.grandTotal) : amountPaid,
          taxMode,
          withholdingRateBps,
          ...(depositRequired !== undefined ? { depositRequired } : {}),
          reminderEnabled,
          notes: safeStr(entry.notes, 3000),
          paymentInstructions: safeStr(entry.paymentInstructions, 3000),
          paymentLink: payLinkCheck.value,
          terms: safeStr(entry.terms, 3000),
          ...totals,
          createdAt,
          updatedAt,
        });
      });
    }
  }

  skippedCorrupt.total =
    skippedCorrupt.clients + skippedCorrupt.items + skippedCorrupt.invoices;

  if (skippedCorrupt.total > 0) {
    const parts: string[] = [];
    if (skippedCorrupt.invoices > 0) {
      parts.push(`${skippedCorrupt.invoices} ${skippedCorrupt.invoices === 1 ? 'invoice' : 'invoices'}`);
    }
    if (skippedCorrupt.clients > 0) {
      parts.push(`${skippedCorrupt.clients} ${skippedCorrupt.clients === 1 ? 'client' : 'clients'}`);
    }
    if (skippedCorrupt.items > 0) {
      parts.push(`${skippedCorrupt.items} ${skippedCorrupt.items === 1 ? 'item' : 'items'}`);
    }
    warnings.push(`Skipped ${skippedCorrupt.total} corrupt or incomplete rows (${parts.join(', ')}).`);
  }
  if (repairedDateCount > 0) {
    warnings.push(
      `Repaired ${repairedDateCount} missing or malformed invoice ${repairedDateCount === 1 ? 'date' : 'dates'}.`
    );
  }
  if (strippedPaymentLinkCount > 0) {
    warnings.push(
      `Cleared ${strippedPaymentLinkCount} invalid payment ${strippedPaymentLinkCount === 1 ? 'link' : 'links'} during import.`
    );
  }
  if (truncatedLineItemInvoices > 0) {
    warnings.push(
      `Capped line items to 100 rows on ${truncatedLineItemInvoices} ${truncatedLineItemInvoices === 1 ? 'invoice' : 'invoices'}.`
    );
  }

  const hasValidData = Boolean(
    sanitizedProfile || cleanClients.length > 0 || cleanItems.length > 0 || cleanInvoices.length > 0
  );

  return {
    sanitized: {
      version: safeStr(raw.version, 20) || '1.0',
      exportedAt: safeIsoTimestamp(raw.exportedAt, nowIso),
      businessProfile: sanitizedProfile,
      clients: cleanClients,
      items: cleanItems,
      invoices: cleanInvoices,
    },
    skippedCorrupt,
    warnings,
    hasValidData,
  };
}
