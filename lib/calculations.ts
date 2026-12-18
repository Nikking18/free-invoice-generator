import { LineItem, DiscountType, CURRENCIES, Invoice, BusinessProfile } from './types';
import { currencyFactor } from './server/money';

export interface InvoiceCalculations {
  subtotal: number;
  discountTotal: number;
  taxableSubtotal: number;
  taxTotal: number;
  grandTotal: number;
  balanceDue: number;
}

function roundToCurrency(amount: number, currencyCode = 'USD'): number {
  const factor = currencyFactor(currencyCode);
  const scaled = (amount + Math.sign(amount) * Number.EPSILON * Math.max(1, Math.abs(amount))) * factor;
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
  currencyCode = 'USD'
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

  // 4. Tax Total
  const safeTaxRate = Math.max(0, taxRate || 0);
  const taxTotal = r((taxableSubtotal * safeTaxRate) / 100);

  // 5. Grand Total & Balance Due
  const safeShipping = Math.max(0, r(shippingFee || 0));
  const grandTotal = Math.max(0, r(subtotal - discountTotal + taxTotal + safeShipping));

  let effectiveAmountPaid = Math.max(0, r(amountPaid || 0));
  if (status === 'Paid') {
    effectiveAmountPaid = grandTotal;
  }

  const balanceDue = Math.max(0, r(grandTotal - effectiveAmountPaid));

  return {
    subtotal: r(subtotal),
    discountTotal: r(discountTotal),
    taxableSubtotal: r(taxableSubtotal),
    taxTotal: r(taxTotal),
    grandTotal: r(grandTotal),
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
