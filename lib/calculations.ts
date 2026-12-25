import {
  LineItem,
  DiscountType,
  CURRENCIES,
  Invoice,
  BusinessProfile,
  DocumentType,
  InvoiceLanguage,
} from './types';
import { currencyFactor } from './server/money';

export const REVERSE_CHARGE_NOTICE =
  'Reverse charge — VAT payable by recipient (Art. 196 EU VAT Directive)';

const REVERSE_CHARGE_NOTICES: Record<InvoiceLanguage, string> = {
  en: REVERSE_CHARGE_NOTICE,
  de: 'Steuerschuldnerschaft des Leistungsempfängers (§13b UStG / Art. 196 MwStSystRL)',
  fr: 'Autoliquidation — TVA due par le preneur (art. 196 directive TVA)',
  es: 'Inversión del sujeto pasivo — IVA a cargo del destinatario (art. 196 Directiva IVA)',
};

const SMALL_BUSINESS_NOTICES: Record<InvoiceLanguage, string> = {
  en: 'VAT exempt — Small business scheme (e.g. German §19 UStG).',
  de: 'Gemäß §19 UStG wird keine Umsatzsteuer berechnet (Kleinunternehmerregelung).',
  fr: 'TVA non applicable — régime de la petite entreprise (ex. §19 UStG).',
  es: 'Exento de IVA — régimen de pequeña empresa (p. ej. §19 UStG).',
};

export function getReverseChargeNotice(lang?: InvoiceLanguage): string {
  return (lang && REVERSE_CHARGE_NOTICES[lang]) || REVERSE_CHARGE_NOTICES.en;
}

export function getSmallBusinessNotice(lang?: InvoiceLanguage): string {
  return (lang && SMALL_BUSINESS_NOTICES[lang]) || SMALL_BUSINESS_NOTICES.en;
}

export interface InvoiceCalculations {
  subtotal: number;
  discountTotal: number;
  taxableSubtotal: number;
  taxTotal: number;
  secondaryTaxTotal?: number;
  grandTotal: number;
  withholdingTaxTotal?: number;
  netPayable?: number;
  balanceDue: number;
}

export interface InvoiceCalculationOptions {
  reverseCharge?: boolean;
  smallBusinessExempt?: boolean;
  secondaryTaxRate?: number;
  taxInclusive?: boolean;
  withholdingTaxRate?: number;
  /** Optional exact parts-per-million primary tax rate (e.g. 88750 = 8.875%, 99750 = 9.975%). */
  ratePpm?: number | null;
}

const DOCUMENT_TYPE_TITLES: Record<Exclude<DocumentType, 'invoice'>, Record<InvoiceLanguage, string>> = {
  quote: {
    en: 'QUOTE',
    es: 'PRESUPUESTO',
    fr: 'DEVIS',
    de: 'ANGEBOT',
  },
  estimate: {
    en: 'ESTIMATE',
    es: 'ESTIMACIÓN',
    fr: 'ESTIMATION',
    de: 'KOSTENVORANSCHLAG',
  },
  receipt: {
    en: 'RECEIPT',
    es: 'RECIBO',
    fr: 'REÇU',
    de: 'QUITTUNG',
  },
};

const VALID_UNTIL_LABELS: Record<InvoiceLanguage, string> = {
  en: 'VALID UNTIL',
  es: 'VÁLIDO HASTA',
  fr: "VALABLE JUSQU'AU",
  de: 'GÜLTIG BIS',
};

const RECEIPT_DATE_LABELS: Record<InvoiceLanguage, string> = {
  en: 'DATE',
  es: 'FECHA',
  fr: 'DATE',
  de: 'DATUM',
};

const SERVICE_DATE_LABELS: Record<InvoiceLanguage, string> = {
  en: 'SUPPLY / DELIVERY DATE',
  es: 'FECHA DE ENTREGA',
  fr: 'DATE DE LIVRAISON',
  de: 'LEISTUNGSDATUM',
};

export function getDocumentLabels(
  documentType: DocumentType | undefined,
  lang: InvoiceLanguage | undefined,
  fallback: { title: string; dateDue: string }
): { title: string; dateDue: string; serviceDate: string } {
  const safeLang: InvoiceLanguage =
    lang && lang in SERVICE_DATE_LABELS ? lang : 'en';
  const type: DocumentType = documentType || 'invoice';
  const title = type === 'invoice' ? fallback.title : DOCUMENT_TYPE_TITLES[type][safeLang];
  const dateDue =
    type === 'quote' || type === 'estimate'
      ? VALID_UNTIL_LABELS[safeLang]
      : type === 'receipt'
        ? RECEIPT_DATE_LABELS[safeLang]
        : fallback.dateDue;
  return {
    title,
    dateDue,
    serviceDate: SERVICE_DATE_LABELS[safeLang],
  };
}

export function getSecondaryTaxLabel(label?: string): string {
  return label?.trim() || 'Tax 2';
}

export function roundToCurrency(amount: number, currencyCode = 'USD'): number {
  const factor = currencyFactor(currencyCode);
  const safe = Number.isFinite(amount) ? amount : 0;
  const scaled = (safe + Math.sign(safe) * Number.EPSILON * Math.max(1, Math.abs(safe))) * factor;
  const rounded = Math.round(scaled) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function calculateLineItemTotal(item: LineItem, currencyCode = 'USD'): number {
  const qty = Math.max(0, item.quantity || 0);
  const price = Math.max(0, item.unitPrice || 0);
  const discount = Math.max(0, item.discount || 0);
  return Math.max(0, roundToCurrency(qty * price - discount, currencyCode));
}

export function calculateInvoiceTotals(
  lineItems: LineItem[],
  invoiceDiscountType: DiscountType,
  invoiceDiscountValue: number,
  taxRate: number,
  shippingFee: number,
  amountPaid: number,
  status?: string,
  currencyCode = 'USD',
  options?: InvoiceCalculationOptions
): InvoiceCalculations {
  const safeItems = lineItems || [];
  const r = (n: number) => roundToCurrency(n, currencyCode);

  // 1. Calculate line item subtotal and raw taxable subtotal
  let subtotal = 0;
  let rawTaxableSubtotal = 0;

  safeItems.forEach(item => {
    const lineTotal = calculateLineItemTotal(item, currencyCode);
    subtotal += lineTotal;
    if (item.taxable === true || String(item.taxable) === 'true') {
      rawTaxableSubtotal += lineTotal;
    }
  });

  subtotal = r(subtotal);
  rawTaxableSubtotal = r(rawTaxableSubtotal);

  // 2. Invoice Level Discount
  const safeDiscountVal = Math.max(0, invoiceDiscountValue || 0);
  let discountTotal = 0;

  if (invoiceDiscountType === 'percent') {
    discountTotal = (subtotal * safeDiscountVal) / 100;
  } else {
    discountTotal = safeDiscountVal;
  }
  discountTotal = Math.min(subtotal, Math.max(0, discountTotal));
  discountTotal = r(discountTotal);

  // 3. Taxable Subtotal (Apply proportional discount if subtotal > 0)
  let taxableSubtotal = rawTaxableSubtotal;
  if (subtotal > 0 && discountTotal > 0) {
    const discountRatio = discountTotal / subtotal;
    taxableSubtotal = rawTaxableSubtotal * (1 - discountRatio);
  }
  taxableSubtotal = Math.max(0, r(taxableSubtotal));

  // 4. Tax Total (additive non-compound dual tax; reverse charge / §19 UStG force both taxes to 0)
  const isTaxExempt =
    options?.reverseCharge === true || options?.smallBusinessExempt === true;
  const hasExplicitPpm =
    typeof options?.ratePpm === 'number' &&
    Number.isFinite(options.ratePpm) &&
    options.ratePpm >= 0;
  const safeRatePpm = isTaxExempt
    ? 0
    : hasExplicitPpm
      ? Math.min(1_000_000, Math.round(options.ratePpm!))
      : null;
  const safeTaxRate = isTaxExempt
    ? 0
    : safeRatePpm !== null
      ? safeRatePpm / 10_000
      : Math.max(0, taxRate || 0);
  const safeSecondaryTaxRate = isTaxExempt ? 0 : Math.max(0, options?.secondaryTaxRate || 0);
  const isTaxInclusive = options?.taxInclusive === true;

  let taxableNetSubtotal = taxableSubtotal;
  let taxTotal = 0;
  let secondaryTaxTotal = 0;

  if (isTaxInclusive) {
    const totalRatePct = safeTaxRate + safeSecondaryTaxRate;
    if (totalRatePct > 0 && taxableSubtotal > 0) {
      const combinedTaxTotal = r(taxableSubtotal - taxableSubtotal / (1 + totalRatePct / 100));
      taxTotal = r((combinedTaxTotal * safeTaxRate) / totalRatePct);
      secondaryTaxTotal = r(combinedTaxTotal - taxTotal);
      taxableNetSubtotal = Math.max(0, r(taxableSubtotal - combinedTaxTotal));
    }
  } else {
    taxTotal =
      safeRatePpm !== null
        ? r((taxableSubtotal * safeRatePpm) / 1_000_000)
        : r((taxableSubtotal * safeTaxRate) / 100);
    secondaryTaxTotal = r((taxableSubtotal * safeSecondaryTaxRate) / 100);
  }

  // 5. Grand Total, Withholding Tax & Balance Due
  const safeShipping = Math.max(0, r(shippingFee || 0));
  const grandTotal = Math.max(
    0,
    isTaxInclusive
      ? r(subtotal - discountTotal + safeShipping)
      : r(subtotal - discountTotal + taxTotal + secondaryTaxTotal + safeShipping)
  );

  const rawWithholdingRate = options?.withholdingTaxRate ?? 0;
  const safeWithholdingRate = Number.isFinite(rawWithholdingRate)
    ? Math.min(100, Math.max(0, rawWithholdingRate))
    : 0;
  const withholdingTaxTotal = r((grandTotal * safeWithholdingRate) / 100);
  const netPayable = Math.max(0, r(grandTotal - withholdingTaxTotal));

  let effectiveAmountPaid = Math.max(0, r(amountPaid || 0));
  if (status === 'Paid') {
    effectiveAmountPaid = netPayable;
  }

  const balanceDue = Math.max(0, r(netPayable - effectiveAmountPaid));

  return {
    subtotal: r(subtotal),
    discountTotal: r(discountTotal),
    taxableSubtotal: r(taxableNetSubtotal),
    taxTotal: r(taxTotal),
    secondaryTaxTotal: r(secondaryTaxTotal),
    grandTotal: r(grandTotal),
    withholdingTaxTotal: r(withholdingTaxTotal),
    netPayable: r(netPayable),
    balanceDue: r(balanceDue),
  };
}

export function formatCurrency(amount: number, currencyCode = 'USD', symbol = '$'): string {
  const safeAmount = isNaN(amount) ? 0 : amount;
  
  try {
    const matchedCurr = CURRENCIES.find(c => c.code === currencyCode);
    const locale = matchedCurr?.locale || 'en-US';
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: currencyCode,
    }).format(safeAmount);
  } catch {
    return `${symbol}${safeAmount.toFixed(2)}`;
  }
}

/**
 * Parse a `YYYY-MM-DD` string as a LOCAL calendar date (not UTC midnight),
 * so dates never shift by a day in timezones west of UTC.
 */
export function parseLocalDate(dateStr: string): Date | null {
  if (!dateStr) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (m) {
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }
  const d = new Date(dateStr);
  return isNaN(d.getTime()) ? null : d;
}

/** Format a Date as a local `YYYY-MM-DD` string. */
export function toLocalISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Today's date as a local `YYYY-MM-DD` string. */
export function localToday(): string {
  return toLocalISODate(new Date());
}

/** Resolve the currency for an invoice: its own snapshot first, then the profile default. */
export function getInvoiceCurrency(
  invoice: Pick<Invoice, 'currencyCode' | 'currencySymbol'>,
  profile: Pick<BusinessProfile, 'defaultCurrency' | 'defaultCurrencySymbol'>
): { code: string; symbol: string } {
  const code = invoice.currencyCode || profile.defaultCurrency || 'USD';
  const symbol =
    invoice.currencySymbol ||
    CURRENCIES.find((c) => c.code === code)?.symbol ||
    profile.defaultCurrencySymbol ||
    '$';
  return { code, symbol };
}

export function formatDate(dateStr: string): string {
  if (!dateStr) return '';
  try {
    const d = parseLocalDate(dateStr);
    if (!d) return dateStr;
    return d.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return dateStr;
  }
}
