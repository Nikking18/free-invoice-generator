import { calculateInvoiceTotals } from '../calculations';
import {
  getLLMExtractionProvider,
  type ExtractedInvoiceDraft,
} from '../adapters/llmExtractionProvider';
import { parseSmartPasteText } from '../smartPasteParser';
import { CURRENCIES, type LineItem } from '../types';
import { ApiError } from './http';
import { bpsToPercent, toMinorUnits } from './money';
import { enforceRateLimit } from './rateLimit';
import { CONTROL_CHARS_RE, SINGLE_EMAIL_RE } from './schemas';

const ZERO_DECIMAL_CURRENCY_CODES = [
  'BIF',
  'CLP',
  'DJF',
  'GNF',
  'ISK',
  'JPY',
  'KMF',
  'KRW',
  'PYG',
  'RWF',
  'UGX',
  'VND',
  'VUV',
  'XAF',
  'XOF',
  'XPF',
] as const;

const THREE_DECIMAL_CURRENCY_CODES = [
  'BHD',
  'IQD',
  'JOD',
  'KWD',
  'LYD',
  'OMR',
  'TND',
] as const;

const INTL_CURRENCY_CODES =
  typeof Intl !== 'undefined' &&
  typeof (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf ===
    'function'
    ? (Intl as { supportedValuesOf: (key: string) => string[] })
        .supportedValuesOf('currency')
        .map((c) => c.toUpperCase())
    : [];

const VALID_CURRENCY_CODES = new Set([
  ...CURRENCIES.map((c) => c.code.toUpperCase()),
  ...ZERO_DECIMAL_CURRENCY_CODES,
  ...THREE_DECIMAL_CURRENCY_CODES,
  ...INTL_CURRENCY_CODES,
]);

export function resolveValidCurrencyCode(
  preferred?: string | null,
  fallback?: string | null
): string {
  const pref = (preferred || '').trim().toUpperCase();
  if (VALID_CURRENCY_CODES.has(pref)) return pref;
  const fb = (fallback || '').trim().toUpperCase();
  if (VALID_CURRENCY_CODES.has(fb)) return fb;
  return 'USD';
}

export interface DeterministicDraftPreview {
  extractionMode: 'llm' | 'deterministic_fallback';
  modelName: string;
  currencyCode: string;
  taxRatePercent: number;
  taxMode: 'exclusive' | 'inclusive';
  secondaryTaxRate: number;
  secondaryTaxLabel?: string;
  reverseCharge: boolean;
  smallBusinessExempt: boolean;
  withholdingRateBps: number;
  lineItems: LineItem[];
  subtotalMu: number;
  taxableSubtotalMu: number;
  taxTotalMu: number;
  secondaryTaxTotalMu: number;
  grandTotalMu: number;
  withholdingTaxTotalMu: number;
  netPayableMu: number;
  statedTotalMu: number | null;
  statedVsComputedMismatch: boolean;
  confidenceBps: number;
  extracted: ExtractedInvoiceDraft;
}

function parseStatedTotalToMu(
  raw: string | number | null | undefined,
  currencyCode: string
): { statedTotalMu: number | null; invalidOrNegative: boolean } {
  if (raw === null || raw === undefined) {
    return { statedTotalMu: null, invalidOrNegative: false };
  }
  let num: number;
  if (typeof raw === 'number') {
    num = raw;
  } else {
    const cleaned = String(raw).replace(/[^0-9.,-]/g, '').trim();
    if (!cleaned) return { statedTotalMu: null, invalidOrNegative: false };
    // Handle US/UK ("1,234.56") and European ("1.234,56" or "1234,56") decimal marks
    const lastComma = cleaned.lastIndexOf(',');
    const lastDot = cleaned.lastIndexOf('.');
    let normalized: string;
    if (lastComma > -1 && lastDot > -1) {
      normalized =
        lastComma > lastDot
          ? cleaned.replaceAll('.', '').replace(',', '.')
          : cleaned.replaceAll(',', '');
    } else if (/^-?\d+,\d{1,2}$/.test(cleaned)) {
      normalized = cleaned.replace(',', '.');
    } else {
      normalized = cleaned.replaceAll(',', '');
    }
    num = Number(normalized);
  }
  if (!Number.isFinite(num) || num < 0) {
    return { statedTotalMu: null, invalidOrNegative: true };
  }
  try {
    return { statedTotalMu: toMinorUnits(num, currencyCode), invalidOrNegative: false };
  } catch {
    return { statedTotalMu: null, invalidOrNegative: true };
  }
}

/**
 * Computes deterministic integer minor-unit totals for an extracted draft and flags
 * any mismatch between the source text's `statedTotalRaw` and EgretBill's exact math.
 */
export function buildDeterministicPreview(
  extracted: ExtractedInvoiceDraft,
  opts: {
    extractionMode: 'llm' | 'deterministic_fallback';
    modelName: string;
    fallbackCurrency?: string;
    fallbackTaxRate?: number;
    taxMode?: 'exclusive' | 'inclusive';
    secondaryTaxRate?: number;
    secondaryTaxLabel?: string;
    reverseCharge?: boolean;
    smallBusinessExempt?: boolean;
    withholdingRateBps?: number;
    ratePpm?: number | null;
  }
): DeterministicDraftPreview {
  const currencyCode = resolveValidCurrencyCode(
    extracted.currencyCode,
    opts.fallbackCurrency
  );
  const taxRatePercent =
    typeof extracted.taxRatePercent === 'number' && Number.isFinite(extracted.taxRatePercent)
      ? Math.min(100, Math.max(0, extracted.taxRatePercent))
      : opts.fallbackTaxRate ?? 0;

  const taxMode: 'exclusive' | 'inclusive' =
    opts.taxMode === 'inclusive' ? 'inclusive' : 'exclusive';
  const reverseCharge = Boolean(opts.reverseCharge);
  const smallBusinessExempt = Boolean(opts.smallBusinessExempt);
  const secondaryTaxRate =
    typeof opts.secondaryTaxRate === 'number' && Number.isFinite(opts.secondaryTaxRate)
      ? Math.min(100, Math.max(0, opts.secondaryTaxRate))
      : 0;
  const secondaryTaxLabel = opts.secondaryTaxLabel?.trim() || undefined;
  const withholdingRateBps =
    typeof opts.withholdingRateBps === 'number' && Number.isFinite(opts.withholdingRateBps)
      ? Math.min(10_000, Math.max(0, Math.round(opts.withholdingRateBps)))
      : 0;
  const effectiveRatePpm =
    typeof opts.ratePpm === 'number' &&
    Number.isFinite(opts.ratePpm) &&
    extracted.taxRatePercent == null
      ? Math.round(opts.ratePpm)
      : Math.round(taxRatePercent * 10_000);

  const lineItems: LineItem[] = extracted.lineItems.map((item, idx) => ({
    id: `draft_${idx + 1}`,
    description: item.description,
    quantity: item.quantity,
    unitType: item.unitType || 'item',
    unitPrice: item.unitPrice,
    discount: 0,
    taxable: item.taxable !== false,
  }));

  const totals = calculateInvoiceTotals(
    lineItems,
    'flat',
    0,
    taxRatePercent,
    0,
    0,
    'Draft',
    currencyCode,
    {
      reverseCharge,
      smallBusinessExempt,
      secondaryTaxRate,
      taxInclusive: taxMode === 'inclusive',
      withholdingTaxRate: bpsToPercent(withholdingRateBps),
      ratePpm: effectiveRatePpm,
    }
  );

  let subtotalMu: number;
  let taxableSubtotalMu: number;
  let taxTotalMu: number;
  let secondaryTaxTotalMu: number;
  let grandTotalMu: number;
  let withholdingTaxTotalMu: number;
  let netPayableMu: number;
  try {
    subtotalMu = toMinorUnits(totals.subtotal, currencyCode);
    taxableSubtotalMu = toMinorUnits(totals.taxableSubtotal, currencyCode);
    taxTotalMu = toMinorUnits(totals.taxTotal, currencyCode);
    secondaryTaxTotalMu = toMinorUnits(totals.secondaryTaxTotal ?? 0, currencyCode);
    grandTotalMu = toMinorUnits(totals.grandTotal, currencyCode);
    withholdingTaxTotalMu = toMinorUnits(totals.withholdingTaxTotal ?? 0, currencyCode);
    netPayableMu = toMinorUnits(totals.netPayable ?? totals.grandTotal, currencyCode);
  } catch {
    throw new ApiError(400, 'validation_error', 'Monetary amount out of safe bounds.');
  }

  const { statedTotalMu, invalidOrNegative } = parseStatedTotalToMu(
    extracted.statedTotalRaw,
    currencyCode
  );
  const matchesGrandTotal =
    statedTotalMu !== null && Math.abs(statedTotalMu - grandTotalMu) <= 1;
  const matchesNetPayable =
    withholdingTaxTotalMu > 0 &&
    statedTotalMu !== null &&
    Math.abs(statedTotalMu - netPayableMu) <= 1;
  const statedVsComputedMismatch =
    invalidOrNegative ||
    (statedTotalMu !== null && !matchesGrandTotal && !matchesNetPayable);

  // Never allow deterministic fallback drafts to exceed Co-Pilot confidence threshold
  const confidenceBps =
    opts.extractionMode === 'llm'
      ? extracted.overallConfidenceBps
      : Math.min(4900, extracted.overallConfidenceBps);

  return {
    extractionMode: opts.extractionMode,
    modelName: opts.modelName,
    currencyCode,
    taxRatePercent,
    taxMode,
    secondaryTaxRate,
    ...(secondaryTaxLabel ? { secondaryTaxLabel } : {}),
    reverseCharge,
    smallBusinessExempt,
    withholdingRateBps,
    lineItems,
    subtotalMu,
    taxableSubtotalMu,
    taxTotalMu,
    secondaryTaxTotalMu,
    grandTotalMu,
    withholdingTaxTotalMu,
    netPayableMu,
    statedTotalMu,
    statedVsComputedMismatch,
    confidenceBps,
    extracted,
  };
}

const TOTAL_LABEL_RE = /\btotal(?:\s+(?:due|amount))?/gi;
const LEADING_CURRENCY_RE =
  /^(?:CA\$|AU\$|NZ\$|C\$|A\$|JP¥|[A-Z]{3}(?=\s|[0-9])|[$£€₹¥])/i;
const AMOUNT_PREFIX_RE =
  /^(?:\d{1,3}(?:,\d{3})+|\d{1,3}(?:\.\d{3})+|\d{1,12})(?:[.,]\d{1,3})?(?![0-9A-Za-z])/;
const NON_MONEY_UNIT_RE = /^\s*(?:hours?|hrs?|days?|items?|units?|pcs)\b/i;

/**
 * Zero-backtracking linear-time extractor for a stated invoice total (e.g. "Total: $999.00",
 * "Total due: CA$1,250.50"). Inspects at most 48 chars after each "total" label and ignores
 * non-money counts like "Total 40 hours" when no currency symbol or ":"/"=" separator is present.
 */
export function extractStatedTotalRaw(rawText: string): string | null {
  TOTAL_LABEL_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TOTAL_LABEL_RE.exec(rawText)) !== null) {
    const end = match.index + match[0].length;
    const window = rawText.slice(end, end + 48);
    const sepMatch = /^[:=\s]+/.exec(window);
    if (!sepMatch) continue;
    const hasSeparator = /[:=]/.test(sepMatch[0]);
    let rest = window.slice(sepMatch[0].length);
    const currMatch = LEADING_CURRENCY_RE.exec(rest);
    const hasCurrency = Boolean(currMatch);
    if (currMatch) {
      rest = rest.slice(currMatch[0].length).replace(/^[ \t]+/, '');
    }
    const amtMatch = AMOUNT_PREFIX_RE.exec(rest);
    if (!amtMatch) continue;
    const trailing = rest.slice(amtMatch[0].length);
    if (!hasCurrency && !hasSeparator && NON_MONEY_UNIT_RE.test(trailing)) {
      continue;
    }
    return amtMatch[0];
  }
  return null;
}

export function getDailyLlmQuotaLimit(
  plan: string | null | undefined,
  subscriptionStatus?: string | null
): number {
  if (subscriptionStatus === 'trialing') return 15;
  if (plan === 'business') return 150;
  return 50;
}

export async function enforceDailyLlmQuota(opts: {
  organizationId: string;
  effectivePlan: string | null | undefined;
  subscriptionStatus?: string | null;
  req?: Request;
}): Promise<void> {
  const limit = getDailyLlmQuotaLimit(opts.effectivePlan, opts.subscriptionStatus);
  const utcDay = new Date().toISOString().slice(0, 10);
  try {
    await enforceRateLimit({
      key: `llm-extract-day:${opts.organizationId}:${utcDay}`,
      limit,
      windowSeconds: 86_400,
      req: opts.req,
    });
  } catch (err) {
    if (err instanceof ApiError && err.status === 429) {
      throw new ApiError(
        429,
        'quota',
        'Daily AI extraction limit reached for your workspace. Please try again tomorrow or enter invoice details manually.',
        err.extra
      );
    }
    throw err;
  }
}

/**
 * Extracts structured draft fields from untrusted email/paste/change-order text using
 * `LLMExtractionProvider` (default Cloudflare Workers AI `@cf/google/gemma-4-26b-a4b-it`),
 * falling back to deterministic Smart Paste ONLY when `allowDeterministicFallback` is true
 * (and always capping confidence so fallback drafts require 1-tap human approval).
 */
export async function extractAndComputeDraft(input: {
  rawText: string;
  subject?: string;
  fromAddress?: string;
  isChangeOrder?: boolean;
  fallbackCurrency?: string;
  fallbackTaxRate?: number;
  allowDeterministicFallback?: boolean;
  taxMode?: 'exclusive' | 'inclusive';
  secondaryTaxRate?: number;
  secondaryTaxLabel?: string;
  reverseCharge?: boolean;
  smallBusinessExempt?: boolean;
  withholdingRateBps?: number;
  ratePpm?: number | null;
}): Promise<DeterministicDraftPreview> {
  const taxOptions = {
    taxMode: input.taxMode,
    secondaryTaxRate: input.secondaryTaxRate,
    secondaryTaxLabel: input.secondaryTaxLabel,
    reverseCharge: input.reverseCharge,
    smallBusinessExempt: input.smallBusinessExempt,
    withholdingRateBps: input.withholdingRateBps,
    ratePpm: input.ratePpm,
  };
  const llm = getLLMExtractionProvider();
  if (llm.isConfigured()) {
    const extracted = await llm.extractInvoiceDraft({
      text: input.rawText,
      subject: input.subject,
      fromAddress: input.fromAddress,
      isChangeOrder: input.isChangeOrder,
    });
    const hasStatedTotal =
      extracted.statedTotalRaw !== null &&
      extracted.statedTotalRaw !== undefined &&
      String(extracted.statedTotalRaw).trim() !== '';
    const crossCheckTotal = hasStatedTotal ? null : extractStatedTotalRaw(input.rawText);
    const checkedExtracted = crossCheckTotal
      ? { ...extracted, statedTotalRaw: crossCheckTotal }
      : extracted;
    return buildDeterministicPreview(checkedExtracted, {
      extractionMode: 'llm',
      modelName: llm.modelName,
      fallbackCurrency: input.fallbackCurrency,
      fallbackTaxRate: input.fallbackTaxRate,
      ...taxOptions,
    });
  }

  if (!input.allowDeterministicFallback) {
    // Fail closed with 503 via provider call
    await llm.extractInvoiceDraft({ text: input.rawText });
  }

  const parsed = parseSmartPasteText(input.rawText);
  const statedTotalRaw = extractStatedTotalRaw(input.rawText);
  const rawEmail = parsed.clientEmail?.trim() ?? null;
  const safeClientEmail =
    rawEmail && !CONTROL_CHARS_RE.test(rawEmail) && SINGLE_EMAIL_RE.test(rawEmail)
      ? rawEmail
      : null;
  const fallbackExtracted: ExtractedInvoiceDraft = {
    clientName: parsed.clientName ?? null,
    clientEmail: safeClientEmail,
    clientCompany: null,
    poNumber: parsed.poNumber ?? null,
    currencyCode: resolveValidCurrencyCode(parsed.currencyCode, input.fallbackCurrency),
    dueDate: null,
    paymentTerms: parsed.paymentTerms ?? null,
    taxRatePercent: parsed.taxRate ?? input.fallbackTaxRate ?? null,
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
    isChangeOrder: Boolean(input.isChangeOrder),
  };

  return buildDeterministicPreview(fallbackExtracted, {
    extractionMode: 'deterministic_fallback',
    modelName: 'smart_paste_deterministic',
    fallbackCurrency: input.fallbackCurrency,
    fallbackTaxRate: input.fallbackTaxRate,
    ...taxOptions,
  });
}
