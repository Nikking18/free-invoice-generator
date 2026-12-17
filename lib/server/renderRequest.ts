import { createHash } from 'node:crypto';
import { z } from 'zod';
import { ALL_TEMPLATE_STYLES } from '../types';

const str = (max: number) => z.string().max(max).default('');
const optStr = (max: number) => z.string().max(max).optional();
const money = z.number().finite().min(0).max(1e12);

export const LineItemSchema = z.object({
  id: z.string().max(100),
  description: str(1000),
  quantity: z.number().finite().min(0).max(1e9),
  unitType: z.string().max(40),
  unitPrice: money,
  discount: money.default(0),
  taxable: z.boolean(),
});

export const InvoiceSchema = z.object({
  id: z.string().max(100),
  invoiceNumber: z.string().min(1).max(60),
  date: z.string().max(30),
  dueDate: str(30),
  paymentTerms: str(60),
  status: z.enum(['Draft', 'Sent', 'Viewed', 'Paid', 'Overdue', 'Cancelled']),
  clientId: optStr(100),
  clientName: str(200),
  clientCompany: optStr(200),
  clientEmail: optStr(320),
  clientPhone: optStr(60),
  clientTaxId: optStr(80),
  clientAddress: str(1000),
  projectTitle: optStr(200),
  poNumber: optStr(80),
  templateStyle: z.enum(ALL_TEMPLATE_STYLES as [string, ...string[]]).optional(),
  invoiceLanguage: z.enum(['en', 'es', 'fr', 'de']).optional(),
  currencyCode: z.string().regex(/^[A-Z]{3}$/).optional(),
  currencySymbol: optStr(8),
  lineItems: z.array(LineItemSchema).max(100),
  invoiceDiscountType: z.enum(['flat', 'percent']),
  invoiceDiscountValue: money.default(0),
  taxRate: z.number().finite().min(0).max(100).default(0),
  shippingFee: money.default(0),
  amountPaid: money.default(0),
  notes: str(3000),
  paymentInstructions: str(3000),
  paymentLink: optStr(500),
  terms: str(3000),
  subtotal: money.default(0),
  discountTotal: money.default(0),
  taxableSubtotal: money.default(0),
  taxTotal: money.default(0),
  grandTotal: money.default(0),
  balanceDue: money.default(0),
  createdAt: str(40),
  updatedAt: str(40),
});

export const ProfileSchema = z.object({
  name: str(200),
  ownerName: str(200),
  email: str(320),
  phone: str(60),
  website: str(300),
  address: str(1000),
  taxId: optStr(80),
  // ~2 MB image as base64 (only used on plans that allow logos on exports)
  logoBase64: z.string().max(2_900_000).optional(),
  defaultCurrency: z.string().max(3).default('USD'),
  defaultCurrencySymbol: z.string().max(8).default('$'),
  defaultTaxRate: z.number().finite().min(0).max(100).default(0),
  defaultPaymentTerms: str(60),
  defaultNotes: str(3000),
  defaultTerms: str(3000),
  defaultTemplateStyle: z.enum(ALL_TEMPLATE_STYLES as [string, ...string[]]).optional(),
  defaultInvoiceLanguage: z.enum(['en', 'es', 'fr', 'de']).optional(),
  defaultPaymentLink: optStr(500),
  brandAccentColor: optStr(16),
  invoiceNumberPrefix: optStr(20),
});

export const RenderRequestSchema = z.object({
  invoice: InvoiceSchema,
  profile: ProfileSchema,
  turnstileToken: z.string().max(4096).optional(),
});

export type RenderRequest = z.infer<typeof RenderRequestSchema>;

/** Hard cap on request size (bytes). */
export const MAX_RENDER_BODY_BYTES = 3_500_000;

/** Stable hash of the invoice content, used to recognise an exact re-download. */
export function invoiceContentHash(invoice: unknown): string {
  return createHash('sha256').update(JSON.stringify(invoice)).digest('hex').slice(0, 24);
}

/** Make a filename-safe slug from an invoice number. */
export function safeFileName(invoiceNumber: string): string {
  const cleaned = invoiceNumber.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '');
  return `Invoice_${cleaned || 'Draft'}.pdf`;
}
