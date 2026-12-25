import { AppLanguage, InvoiceLanguage } from './i18n/translations';

export type { AppLanguage, InvoiceLanguage };

export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const SAFE_PNG_DATA_URI_RE =
  /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/i;

export type InvoiceStatus = 'Draft' | 'Sent' | 'Viewed' | 'Paid' | 'Overdue' | 'Cancelled';

export type PdfTemplateStyle = 'classic' | 'minimal' | 'compact' | 'modern' | 'bold';

export const ALL_TEMPLATE_STYLES: PdfTemplateStyle[] = ['classic', 'minimal', 'compact', 'modern', 'bold'];

export type DocumentType = 'invoice' | 'quote' | 'estimate' | 'receipt';

export const ALL_DOCUMENT_TYPES: DocumentType[] = ['invoice', 'quote', 'estimate', 'receipt'];

export type UnitType = 
  | 'hour' 
  | 'item' 
  | 'service' 
  | 'day' 
  | 'flat' 
  | 'sq ft' 
  | 'mile' 
  | 'custom';

export type DiscountType = 'flat' | 'percent';

export interface BusinessProfile {
  name: string;
  ownerName: string;
  email: string;
  /** Whether the business email is verified for Stage 4 Reply-To invoice sending. */
  emailVerified?: boolean;
  phone: string;
  website: string;
  address: string;
  taxId?: string;
  logoBase64?: string;
  /** Cloud-synced logo URL (e.g. '/api/v1/logo?v=...'). Null when no cloud logo is set. */
  logoUrl?: string | null;
  defaultCurrency: string;
  defaultCurrencySymbol: string;
  defaultTaxRate: number;
  defaultPaymentTerms: string;
  defaultNotes: string;
  defaultTerms: string;
  defaultTemplateStyle?: PdfTemplateStyle;
  defaultInvoiceLanguage?: InvoiceLanguage;
  /** Optional default Pay Now URL (PayPal, Wise, UPI, or hosted payment link). */
  defaultPaymentLink?: string;
  /** Pro/Business brand accent color hex (e.g. '#111827', '#059669'). */
  brandAccentColor?: string;
  /** Pro/Business invoice number prefix (default 'INV-'). */
  invoiceNumberPrefix?: string;
}

/** Resolve the displayable logo source (cloud URL first, local base64 fallback). */
export function getProfileLogoSrc(
  profile: Pick<BusinessProfile, 'logoUrl' | 'logoBase64'>
): string | undefined {
  const url = profile.logoUrl?.trim();
  if (url) return url;
  const base64 = profile.logoBase64?.trim();
  if (base64) return base64;
  return undefined;
}

export interface Client {
  id: string;
  name: string;
  company?: string;
  email: string;
  phone?: string;
  taxId?: string;
  address: string;
  notes?: string;
  statementToken?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InvoiceAttachment {
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  createdAt: string;
}

export interface ReusableItem {
  id: string;
  name: string;
  description: string;
  unitType: UnitType | string;
  defaultUnitPrice: number;
  taxable: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LineItem {
  id: string;
  description: string;
  quantity: number;
  unitType: UnitType | string;
  unitPrice: number;
  discount: number;
  taxable: boolean;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  /** Cryptographically random URL-safe token for Stage 4 shareable invoice links. */
  publicToken?: string;
  date: string;
  dueDate: string;
  paymentTerms: string;
  status: InvoiceStatus;
  
  // Client Info
  clientId?: string;
  clientName: string;
  clientCompany?: string;
  clientEmail?: string;
  clientPhone?: string;
  clientTaxId?: string;
  clientAddress: string;

  // Project Info
  projectTitle?: string;
  poNumber?: string;

  // Document metadata (optional, backward-compatible with older invoices)
  documentType?: DocumentType;
  /** Optional ISO YYYY-MM-DD supply / delivery date. */
  serviceDate?: string;
  /** EU/UK reverse charge: forces taxTotal and secondaryTaxTotal to 0. */
  reverseCharge?: boolean;
  /** Small business VAT exemption (e.g. German §19 UStG): forces both taxes to 0. */
  smallBusinessExempt?: boolean;
  /** Optional additive second tax (e.g. PST/QST) applied on taxableSubtotal. */
  secondaryTaxLabel?: string;
  secondaryTaxRate?: number;

  // Template Style & Language
  templateStyle?: PdfTemplateStyle;
  invoiceLanguage?: InvoiceLanguage;

  // Currency snapshot (older invoices fall back to the business profile default)
  currencyCode?: string;
  currencySymbol?: string;

  // Line items & Financials
  lineItems: LineItem[];
  invoiceDiscountType: DiscountType;
  invoiceDiscountValue: number;
  taxRate: number;
  /** Exact parts-per-million primary tax rate (e.g. 88750 for 8.875%). */
  taxRatePpm?: number | null;
  shippingFee: number;
  amountPaid: number;

  // Notes & Footer
  notes: string;
  paymentInstructions: string;
  /** Optional clickable Pay Now URL shown on hosted invoice page and PDF. */
  paymentLink?: string;
  terms: string;
  sentAt?: string | null;
  lastViewedAt?: string | null;
  voidedAt?: string | null;
  voidReason?: string | null;

  // Computed fields saved for quick listing
  subtotal: number;
  discountTotal: number;
  taxableSubtotal: number;
  taxTotal: number;
  secondaryTaxTotal?: number;
  grandTotal: number;
  balanceDue: number;

  // R2a tax mode, withholding, deposit, reminders & estimate/conversion metadata
  taxMode?: 'exclusive' | 'inclusive';
  withholdingRateBps?: number;
  withholdingTaxTotal?: number;
  netPayable?: number;
  depositRequired?: number | null;
  reminderEnabled?: boolean;
  /** Optional ISO YYYY-MM-DD date until which AR payment reminders are paused. */
  reminderSnoozedUntil?: string | null;
  estimateApprovedAt?: string | null;
  estimateApprovedBy?: string | null;
  estimateSignatureType?: 'typed' | 'drawn' | null;
  estimateSignatureData?: string | null;
  estimateSignerTitle?: string | null;
  estimateSignerEmail?: string | null;
  attachments?: InvoiceAttachment[];
  convertedFromId?: string | null;

  // Internal team approval status (derived from immutable audit_logs)
  internalApprovedAt?: string | null;
  internalApprovedBy?: string | null;
  internalApprovedByRole?: string | null;
  internalApprovalNote?: string | null;

  createdAt: string;
  updatedAt: string;
}

export interface BackupData {
  version: string;
  exportedAt: string;
  businessProfile: BusinessProfile;
  clients: Client[];
  items: ReusableItem[];
  invoices: Invoice[];
}

export type AutoBackupInterval = 'off' | '30m' | '1h' | '12h' | '1d' | '7d';

export interface AutoBackupConfig {
  enabled: boolean;
  interval: AutoBackupInterval;
  folderName: string;
  lastBackupTime: string | null;
  nextBackupTime: string | null;
}

export interface AutoBackupSnapshot {
  id: string;
  timestamp: string;
  fileName: string;
  invoiceCount: number;
  clientCount: number;
  itemCount: number;
  data: BackupData;
}

export interface CurrencyOption {
  code: string;
  symbol: string;
  name: string;
  locale: string;
}

export const CURRENCIES: CurrencyOption[] = [
  { code: 'USD', symbol: '$', name: 'US Dollar ($)', locale: 'en-US' },
  { code: 'EUR', symbol: '€', name: 'Euro (€)', locale: 'de-DE' },
  { code: 'GBP', symbol: '£', name: 'British Pound (£)', locale: 'en-GB' },
  { code: 'CAD', symbol: 'CA$', name: 'Canadian Dollar (CA$)', locale: 'en-CA' },
  { code: 'AUD', symbol: 'A$', name: 'Australian Dollar (A$)', locale: 'en-AU' },
  { code: 'JPY', symbol: '¥', name: 'Japanese Yen (¥)', locale: 'ja-JP' },
  { code: 'INR', symbol: '₹', name: 'Indian Rupee (₹)', locale: 'en-IN' },
  { code: 'CNY', symbol: '¥', name: 'Chinese Yuan (CNY ¥)', locale: 'zh-CN' },
  { code: 'CHF', symbol: 'CHF', name: 'Swiss Franc (CHF)', locale: 'de-CH' },
  { code: 'SGD', symbol: 'S$', name: 'Singapore Dollar (S$)', locale: 'en-SG' },
  { code: 'BRL', symbol: 'R$', name: 'Brazilian Real (R$)', locale: 'pt-BR' },
  { code: 'MXN', symbol: 'MX$', name: 'Mexican Peso (MX$)', locale: 'es-MX' },
  { code: 'ZAR', symbol: 'R', name: 'South African Rand (R)', locale: 'en-ZA' },
  { code: 'NZD', symbol: 'NZ$', name: 'New Zealand Dollar (NZ$)', locale: 'en-NZ' },
  { code: 'AED', symbol: 'AED', name: 'UAE Dirham (AED)', locale: 'en-AE' },
  { code: 'SEK', symbol: 'kr', name: 'Swedish Krona (SEK)', locale: 'sv-SE' },
  { code: 'DKK', symbol: 'kr', name: 'Danish Krone (DKK)', locale: 'da-DK' },
  { code: 'NOK', symbol: 'kr', name: 'Norwegian Krone (NOK)', locale: 'nb-NO' },
];

export const UNIT_TYPES: { label: string; value: UnitType }[] = [
  { label: 'Hours', value: 'hour' },
  { label: 'Items / Qty', value: 'item' },
  { label: 'Services', value: 'service' },
  { label: 'Days', value: 'day' },
  { label: 'Flat Fee', value: 'flat' },
  { label: 'Sq Ft', value: 'sq ft' },
  { label: 'Miles', value: 'mile' },
  { label: 'Custom', value: 'custom' },
];

export const PAYMENT_TERMS_OPTIONS = [
  { label: 'Due on Receipt', days: 0 },
  { label: 'Net 7 Days', days: 7 },
  { label: 'Net 15 Days', days: 15 },
  { label: 'Net 30 Days', days: 30 },
  { label: 'Net 60 Days', days: 60 },
  { label: 'Custom Date', days: -1 },
];
