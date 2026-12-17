import { BusinessProfile, Invoice, PAYMENT_TERMS_OPTIONS, CURRENCIES } from './types';
import { calculateInvoiceTotals, localToday, parseLocalDate, toLocalISODate } from './calculations';

/** Compute a due date from an issue date + payment terms label (e.g. "Net 30 Days"). */
export function computeDueDate(issueDate: string, paymentTerms: string, fallbackDays = 15): string {
  const term = PAYMENT_TERMS_OPTIONS.find((t) => t.label === paymentTerms);
  const days = term && term.days >= 0 ? term.days : fallbackDays;
  const base = parseLocalDate(issueDate) ?? new Date();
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
  const totals = calculateInvoiceTotals(lineItems, 'flat', 0, taxRate, 0, 0, 'Draft');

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
    notes: profile.defaultNotes || '',
    paymentInstructions: '',
    paymentLink: profile.defaultPaymentLink || '',
    terms: profile.defaultTerms || '',
    ...totals,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
}
