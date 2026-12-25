import { z } from 'zod';
import { ALL_TEMPLATE_STYLES, SAFE_PNG_DATA_URI_RE } from '../types';

export { SAFE_PNG_DATA_URI_RE };

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoCalendarDate(raw: string): boolean {
  if (!ISO_DATE_RE.test(raw)) return false;
  const [y, m, d] = raw.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}
const CURRENCY_CODE_RE = /^[A-Z]{3}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;

export function sanitizeSafeUrl(
  raw: string | undefined | null,
  allowedProtocols: readonly string[] = ['https:', 'http:']
): string | null {
  if (raw === undefined || raw === null) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (CONTROL_CHARS_RE.test(trimmed)) return null;

  let candidate = trimmed;
  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate);
  if (!hasScheme) {
    if (
      allowedProtocols.includes('https:') &&
      !candidate.startsWith('//') &&
      candidate.includes('.')
    ) {
      candidate = `https://${candidate}`;
    } else {
      return null;
    }
  }

  try {
    const parsed = new URL(candidate);
    if (!allowedProtocols.includes(parsed.protocol)) {
      return null;
    }
    if (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      !parsed.hostname
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

const str = (max: number) => z.string().max(max).optional().default('');
const money = z.number().finite().min(0).max(1e11);

const TemplateStyleSchema = z.enum(
  ALL_TEMPLATE_STYLES as ['classic', 'minimal', 'compact', 'modern', 'bold']
);
const DocumentTypeSchema = z.enum(['invoice', 'quote', 'estimate', 'receipt']);
const InvoiceLanguageSchema = z.enum(['en', 'es', 'fr', 'de']);
const InvoiceStatusSchema = z.enum(['Draft', 'Sent', 'Viewed', 'Paid', 'Overdue', 'Cancelled']);
const ACCENT_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const PREFIX_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,14}-?$/;

const PaymentLinkSchema = z
  .string()
  .trim()
  .max(500)
  .optional()
  .default('')
  .transform((val, ctx) => {
    if (!val) return '';
    const safe = sanitizeSafeUrl(val, ['https:', 'http:', 'upi:']);
    if (safe === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Payment link must be a valid https://, http://, or upi:// URL',
      });
      return z.NEVER;
    }
    return safe;
  });

const WebsiteSchema = z
  .string()
  .trim()
  .max(300)
  .optional()
  .default('')
  .transform((val, ctx) => {
    if (!val) return '';
    const safe = sanitizeSafeUrl(val, ['https:', 'http:']);
    if (safe === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Website must be a valid https:// or http:// URL',
      });
      return z.NEVER;
    }
    return safe;
  });

const OptionalWebsiteSchema = z
  .string()
  .trim()
  .max(300)
  .optional()
  .transform((val, ctx) => {
    if (val === undefined) return undefined;
    if (!val) return '';
    const safe = sanitizeSafeUrl(val, ['https:', 'http:']);
    if (safe === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Website must be a valid https:// or http:// URL',
      });
      return z.NEVER;
    }
    return safe;
  });

export const ProfileUpdateSchema = z.object({
  name: str(200),
  ownerName: str(200),
  email: z
    .string()
    .trim()
    .max(320)
    .optional()
    .default('')
    .refine((v) => v === '' || EMAIL_RE.test(v), 'Invalid email address'),
  phone: str(60),
  website: WebsiteSchema,
  address: str(1000),
  taxId: str(80),
  defaultCurrency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(CURRENCY_CODE_RE, 'Currency code must be a 3-letter ISO code')
    .optional()
    .default('USD'),
  defaultCurrencySymbol: z.string().max(8).optional().default('$'),
  defaultTaxRate: z.number().finite().min(0).max(100).optional().default(0),
  defaultPaymentTerms: z.string().max(60).optional().default('Net 15 Days'),
  defaultNotes: str(3000),
  defaultTerms: str(3000),
  defaultTemplateStyle: TemplateStyleSchema.optional().default('classic'),
  defaultInvoiceLanguage: InvoiceLanguageSchema.optional().default('en'),
  defaultPaymentLink: PaymentLinkSchema,
  brandAccentColor: z
    .string()
    .trim()
    .regex(ACCENT_COLOR_RE, 'Accent color must be a hex color like #111827')
    .optional()
    .default('#111827'),
  invoiceNumberPrefix: z
    .string()
    .trim()
    .max(16)
    .optional()
    .default('INV-')
    .refine((v) => v === '' || PREFIX_RE.test(v), 'Prefix must use letters, numbers, - or _'),
  clearLogo: z.boolean().optional(),
});

export type ProfileUpdateInput = z.infer<typeof ProfileUpdateSchema>;

export const ClientWriteSchema = z.object({
  name: z.string().trim().min(1, 'Client name is required').max(200),
  company: str(200),
  email: z
    .string()
    .trim()
    .max(320)
    .optional()
    .default('')
    .refine((v) => v === '' || EMAIL_RE.test(v), 'Invalid email address'),
  phone: str(60),
  taxId: str(80),
  address: str(1000),
  notes: str(3000),
});

export type ClientWriteInput = z.infer<typeof ClientWriteSchema>;

export const ItemWriteSchema = z.object({
  name: z.string().trim().min(1, 'Item name is required').max(200),
  description: str(1000),
  unitType: z.string().trim().min(1).max(40).optional().default('hour'),
  defaultUnitPrice: money.optional().default(0),
  taxable: z.boolean().optional().default(false),
});

export type ItemWriteInput = z.infer<typeof ItemWriteSchema>;

export const InvoiceLineItemWriteSchema = z.object({
  id: z.string().max(100).optional(),
  description: str(1000),
  quantity: z.number().finite().min(0).max(1e9).default(1),
  unitType: z.string().max(40).optional().default('hour'),
  unitPrice: money.default(0),
  discount: money.optional().default(0),
  taxable: z.boolean().optional().default(false),
});

export const InvoiceWriteSchema = z
  .object({
    invoiceNumber: z.string().trim().min(1, 'Invoice number is required').max(60),
    date: z.string().regex(ISO_DATE_RE, 'Issue date must be YYYY-MM-DD'),
    dueDate: z
      .union([z.literal(''), z.string().regex(ISO_DATE_RE, 'Due date must be YYYY-MM-DD')])
      .optional()
      .default(''),
    paymentTerms: z.string().max(60).optional().default('Net 15 Days'),
    status: InvoiceStatusSchema.optional().default('Draft'),
    clientId: z.string().max(100).nullable().optional(),
    clientName: str(200),
    clientCompany: str(200),
    clientEmail: str(320),
    clientPhone: str(60),
    clientTaxId: str(80),
    clientAddress: str(1000),
    projectTitle: str(200),
    poNumber: str(80),
    documentType: DocumentTypeSchema.optional(),
    serviceDate: z
      .union([
        z.literal(''),
        z.string().regex(ISO_DATE_RE, 'Supply / delivery date must be YYYY-MM-DD'),
      ])
      .optional(),
    reverseCharge: z.boolean().optional(),
    smallBusinessExempt: z.boolean().optional(),
    secondaryTaxLabel: z.string().trim().max(40).optional(),
    secondaryTaxRate: z.number().finite().min(0).max(100).optional(),
    templateStyle: TemplateStyleSchema.optional(),
    invoiceLanguage: InvoiceLanguageSchema.optional(),
    currencyCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(CURRENCY_CODE_RE)
      .optional(),
    currencySymbol: z.string().max(8).optional(),
    lineItems: z.array(InvoiceLineItemWriteSchema).max(100),
    invoiceDiscountType: z.enum(['flat', 'percent']).optional().default('flat'),
    invoiceDiscountValue: money.optional().default(0),
    taxRate: z.number().finite().min(0).max(100).optional().default(0),
    taxRatePpm: z.number().int().min(0).max(1_000_000).nullable().optional(),
    shippingFee: money.optional().default(0),
    amountPaid: money.optional().default(0),
    taxMode: z.enum(['exclusive', 'inclusive']).optional().default('exclusive'),
    withholdingRateBps: z.number().int().min(0).max(10_000).optional().default(0),
    depositRequired: z.number().finite().min(0).max(1e11).nullable().optional(),
    reminderEnabled: z.boolean().optional().default(true),
    reminderSnoozedUntil: z
      .union([
        z.literal(''),
        z
          .string()
          .refine(isValidIsoCalendarDate, 'Reminder snooze date must be a valid YYYY-MM-DD calendar date'),
      ])
      .nullable()
      .optional(),
    notes: str(3000),
    paymentInstructions: str(3000),
    paymentLink: PaymentLinkSchema,
    terms: str(3000),
  })
  .refine(
    (data) =>
      data.invoiceDiscountType !== 'percent' || data.invoiceDiscountValue <= 100,
    {
      path: ['invoiceDiscountValue'],
      message: 'Percentage discount cannot exceed 100%.',
    }
  );

export type InvoiceWriteInput = z.infer<typeof InvoiceWriteSchema>;

export const InvoicePatchSchema = z
  .object({
    status: InvoiceStatusSchema.optional(),
    amountPaid: money.optional(),
    reason: z.string().trim().max(500).optional(),
    reminderSnoozedUntil: z
      .union([
        z.literal(''),
        z
          .string()
          .refine(isValidIsoCalendarDate, 'Reminder snooze date must be a valid YYYY-MM-DD calendar date'),
      ])
      .nullable()
      .optional(),
  })
  .refine(
    (data) =>
      data.status !== undefined ||
      data.amountPaid !== undefined ||
      data.reminderSnoozedUntil !== undefined,
    {
      message: 'Provide at least status, amountPaid, or reminderSnoozedUntil.',
    }
  );

export type InvoicePatchInput = z.infer<typeof InvoicePatchSchema>;

export const EstimateApproveSchema = z
  .object({
    approverName: z
      .string()
      .trim()
      .min(1, 'Please enter your name to approve this estimate.')
      .max(120),
    signatureType: z.enum(['typed', 'drawn']).optional().default('typed'),
    signatureData: z.string().trim().max(220_000).optional(),
    signerTitle: z.string().trim().max(120).optional(),
    signerEmail: z
      .string()
      .trim()
      .max(320)
      .optional()
      .refine((v) => !v || EMAIL_RE.test(v), 'Invalid signer email address'),
  })
  .superRefine((val, ctx) => {
    if (val.signatureType === 'drawn') {
      if (!val.signatureData || !SAFE_PNG_DATA_URI_RE.test(val.signatureData)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['signatureData'],
          message: 'Drawn signature must be a valid PNG data URI.',
        });
      }
    } else if (val.signatureData !== undefined && val.signatureData.length > 120) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['signatureData'],
        message: 'Typed signature must be 120 characters or fewer.',
      });
    }
  });

export type EstimateApproveInput = z.infer<typeof EstimateApproveSchema>;

// ============================================================================
// Lenient Migration / JSON Backup Import Schemas
// ============================================================================
const MigrationProfileSchema = z
  .object({
    name: z.string().max(200).optional(),
    ownerName: z.string().max(200).optional(),
    email: z.string().max(320).optional(),
    phone: z.string().max(60).optional(),
    website: OptionalWebsiteSchema,
    address: z.string().max(1000).optional(),
    taxId: z.string().max(80).optional(),
    logoBase64: z.string().max(2_900_000).optional(),
    logoUrl: z.string().max(500).nullable().optional(),
    defaultCurrency: z.string().max(10).optional(),
    defaultCurrencySymbol: z.string().max(8).optional(),
    defaultTaxRate: z.number().finite().min(0).max(100).optional(),
    defaultPaymentTerms: z.string().max(60).optional(),
    defaultNotes: z.string().max(3000).optional(),
    defaultTerms: z.string().max(3000).optional(),
    defaultTemplateStyle: TemplateStyleSchema.optional(),
    defaultInvoiceLanguage: InvoiceLanguageSchema.optional(),
  })
  .passthrough();

const MigrationClientSchema = z
  .object({
    id: z.string().max(120).optional(),
    name: z.string().max(200).optional().default(''),
    company: z.string().max(200).optional().default(''),
    email: z.string().max(320).optional().default(''),
    phone: z.string().max(60).optional().default(''),
    taxId: z.string().max(80).optional().default(''),
    address: z.string().max(1000).optional().default(''),
    notes: z.string().max(3000).optional().default(''),
    createdAt: z.string().max(60).optional(),
    updatedAt: z.string().max(60).optional(),
  })
  .passthrough();

const MigrationItemSchema = z
  .object({
    id: z.string().max(120).optional(),
    name: z.string().max(200).optional().default(''),
    description: z.string().max(1000).optional().default(''),
    unitType: z.string().max(40).optional().default('hour'),
    defaultUnitPrice: z.number().finite().min(0).max(1e11).optional().default(0),
    taxable: z.boolean().optional().default(false),
    createdAt: z.string().max(60).optional(),
    updatedAt: z.string().max(60).optional(),
  })
  .passthrough();

const MigrationLineItemSchema = z
  .object({
    id: z.string().max(120).optional(),
    description: z.string().max(1000).optional().default(''),
    quantity: z.number().finite().min(0).max(1e9).optional().default(1),
    unitType: z.string().max(40).optional().default('hour'),
    unitPrice: z.number().finite().min(0).max(1e11).optional().default(0),
    discount: z.number().finite().min(0).max(1e11).optional().default(0),
    taxable: z.boolean().optional().default(false),
  })
  .passthrough();

const MigrationInvoiceSchema = z
  .object({
    id: z.string().max(120).optional(),
    invoiceNumber: z.string().max(60).optional().default('INV-0001'),
    date: z.string().max(40).optional().default(''),
    dueDate: z.string().max(40).optional().default(''),
    paymentTerms: z.string().max(60).optional().default('Net 15 Days'),
    status: InvoiceStatusSchema.optional().default('Draft'),
    clientId: z.string().max(120).nullable().optional(),
    clientName: z.string().max(200).optional().default(''),
    clientCompany: z.string().max(200).optional().default(''),
    clientEmail: z.string().max(320).optional().default(''),
    clientPhone: z.string().max(60).optional().default(''),
    clientTaxId: z.string().max(80).optional().default(''),
    clientAddress: z.string().max(1000).optional().default(''),
    projectTitle: z.string().max(200).optional().default(''),
    poNumber: z.string().max(80).optional().default(''),
    documentType: DocumentTypeSchema.optional(),
    serviceDate: z.string().max(40).optional(),
    reverseCharge: z.boolean().optional(),
    smallBusinessExempt: z.boolean().optional(),
    secondaryTaxLabel: z.string().max(40).optional(),
    secondaryTaxRate: z.number().finite().min(0).max(100).optional(),
    templateStyle: TemplateStyleSchema.optional(),
    invoiceLanguage: InvoiceLanguageSchema.optional(),
    currencyCode: z.string().max(10).optional(),
    currencySymbol: z.string().max(8).optional(),
    lineItems: z.array(MigrationLineItemSchema).max(100).optional().default([]),
    invoiceDiscountType: z.enum(['flat', 'percent']).optional().default('flat'),
    invoiceDiscountValue: z.number().finite().min(0).max(1e11).optional().default(0),
    taxRate: z.number().finite().min(0).max(100).optional().default(0),
    taxRatePpm: z.number().int().min(0).max(1_000_000).nullable().optional(),
    shippingFee: z.number().finite().min(0).max(1e11).optional().default(0),
    amountPaid: z.number().finite().min(0).max(1e11).optional().default(0),
    taxMode: z.enum(['exclusive', 'inclusive']).optional().default('exclusive'),
    withholdingRateBps: z.number().int().min(0).max(10_000).optional().default(0),
    depositRequired: z.number().finite().min(0).max(1e11).nullable().optional(),
    reminderEnabled: z.boolean().optional().default(true),
    notes: z.string().max(3000).optional().default(''),
    paymentInstructions: z.string().max(3000).optional().default(''),
    paymentLink: PaymentLinkSchema,
    terms: z.string().max(3000).optional().default(''),
    createdAt: z.string().max(60).optional(),
    updatedAt: z.string().max(60).optional(),
  })
  .passthrough();

export const MigrationImportSchema = z.object({
  source: z.enum(['browser_migration', 'json_backup']),
  chunkIndex: z.number().int().min(0).max(10_000).optional().default(0),
  claimTrial: z.boolean().optional().default(false),
  skipUnmodifiedStarterPresets: z.boolean().optional().default(true),
  businessProfile: MigrationProfileSchema.nullable().optional(),
  clients: z.array(MigrationClientSchema).max(500).optional().default([]),
  items: z.array(MigrationItemSchema).max(500).optional().default([]),
  invoices: z.array(MigrationInvoiceSchema).max(100).optional().default([]),
});

export type MigrationImportInput = z.infer<typeof MigrationImportSchema>;
export type MigrationProfileInput = z.infer<typeof MigrationProfileSchema>;
export type MigrationClientInput = z.infer<typeof MigrationClientSchema>;
export type MigrationItemInput = z.infer<typeof MigrationItemSchema>;
export type MigrationInvoiceInput = z.infer<typeof MigrationInvoiceSchema>;
