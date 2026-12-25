import { randomBytes } from 'node:crypto';
import { calculateInvoiceTotals } from '../calculations';
import {
  ALL_DOCUMENT_TYPES,
  CURRENCIES,
  type BusinessProfile,
  type Client,
  type DocumentType,
  type Invoice,
  type InvoiceAttachment,
  type InvoiceLanguage,
  type InvoiceStatus,
  type LineItem,
  type PdfTemplateStyle,
  type ReusableItem,
} from '../types';
import type * as schema from './db/schema';
import { isInvoiceApprovalValid, type InvoiceApprovalSummary } from './approvals';
import {
  bpsToPercent,
  fromMinorUnits,
  milliToQuantity,
  percentToBps,
  percentToPpm,
  ppmToPercent,
  quantityToMilli,
  resolveEffectiveTaxRatePercent,
  toMinorUnits,
} from './money';
import { computeNetPayableMu } from './payments';
import type { InvoiceWriteInput } from './schemas';

export type ProfileRow = typeof schema.businessProfiles.$inferSelect;
export type ClientRow = typeof schema.clients.$inferSelect;
export type ItemRow = typeof schema.reusableItems.$inferSelect;
export type InvoiceRow = Omit<
  typeof schema.invoices.$inferSelect,
  | 'estimateSignatureType'
  | 'estimateSignatureData'
  | 'estimateSignerTitle'
  | 'estimateSignerEmail'
  | 'estimateSignedIpHash'
  | 'taxRatePpm'
  | 'reminderSnoozedUntil'
> &
  Partial<
    Pick<
      typeof schema.invoices.$inferSelect,
      | 'estimateSignatureType'
      | 'estimateSignatureData'
      | 'estimateSignerTitle'
      | 'estimateSignerEmail'
      | 'estimateSignedIpHash'
      | 'taxRatePpm'
      | 'reminderSnoozedUntil'
    >
  >;
export type LineItemRow = typeof schema.invoiceLineItems.$inferSelect;
export type AttachmentRow = typeof schema.invoiceAttachments.$inferSelect;

export function normalizePhoneE164(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/[\s().-]/g, '');
  if (/^\+[1-9]\d{7,14}$/.test(cleaned)) {
    return cleaned;
  }
  return null;
}

export function generatePublicToken(): string {
  return randomBytes(20).toString('base64url');
}

export function buildLogoUrl(
  logoStorageKey: string | null | undefined,
  logoUpdatedAt: Date | null | undefined
): string | null {
  if (!logoStorageKey) return null;
  const version = logoUpdatedAt ? logoUpdatedAt.getTime() : 1;
  return `/api/v1/logo?v=${version}`;
}

export function serializeProfile(row: ProfileRow | null): BusinessProfile {
  if (!row) {
    return {
      name: '',
      ownerName: '',
      email: '',
      phone: '',
      website: '',
      address: '',
      taxId: '',
      logoBase64: '',
      logoUrl: null,
      defaultCurrency: 'USD',
      defaultCurrencySymbol: '$',
      defaultTaxRate: 0,
      defaultPaymentTerms: 'Net 15 Days',
      defaultNotes: '',
      defaultTerms: '',
      defaultTemplateStyle: 'classic',
      defaultInvoiceLanguage: 'en',
      emailVerified: false,
      defaultPaymentLink: '',
      brandAccentColor: '#111827',
      invoiceNumberPrefix: 'INV-',
    };
  }

  return {
    name: row.name,
    ownerName: row.ownerName,
    email: row.email,
    emailVerified: row.emailVerified,
    phone: row.phone,
    website: row.website,
    address: row.address,
    taxId: row.taxId,
    logoBase64: '',
    logoUrl: buildLogoUrl(row.logoStorageKey, row.logoUpdatedAt),
    defaultCurrency: row.defaultCurrency.trim() || 'USD',
    defaultCurrencySymbol: row.defaultCurrencySymbol || '$',
    defaultTaxRate: bpsToPercent(row.defaultTaxRateBps),
    defaultPaymentTerms: row.defaultPaymentTerms,
    defaultNotes: row.defaultNotes,
    defaultTerms: row.defaultTerms,
    defaultTemplateStyle: (row.defaultTemplateStyle || 'classic') as PdfTemplateStyle,
    defaultInvoiceLanguage: (row.defaultInvoiceLanguage.trim() || 'en') as InvoiceLanguage,
    defaultPaymentLink: row.defaultPaymentLink || '',
    brandAccentColor: row.brandAccentColor || '#111827',
    invoiceNumberPrefix: row.invoiceNumberPrefix || 'INV-',
  };
}

export function serializeClient(row: ClientRow): Client {
  return {
    id: row.id,
    name: row.name,
    company: row.company,
    email: row.email,
    phone: row.phone,
    taxId: row.taxId,
    address: row.address,
    notes: row.notes,
    statementToken: row.statementToken ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializeAttachment(row: AttachmentRow): InvoiceAttachment {
  return {
    id: row.id,
    fileName: row.fileName,
    contentType: row.contentType,
    sizeBytes: row.sizeBytes,
    createdAt: row.createdAt.toISOString(),
  };
}

export function serializeItem(row: ItemRow): ReusableItem {
  const currency = row.currencyCode.trim() || 'USD';
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    unitType: row.unitType,
    defaultUnitPrice: fromMinorUnits(row.defaultUnitPriceMu, currency),
    taxable: row.taxable,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export interface InvoiceV17Meta {
  documentType?: DocumentType;
  serviceDate?: string;
  reverseCharge?: boolean;
  smallBusinessExempt?: boolean;
  secondaryTaxLabel?: string;
  secondaryTaxRate?: number;
}

function normalizeDocumentType(raw: unknown): DocumentType | undefined {
  return typeof raw === 'string' && (ALL_DOCUMENT_TYPES as string[]).includes(raw)
    ? (raw as DocumentType)
    : undefined;
}

function normalizeV17Meta(meta?: InvoiceV17Meta): InvoiceV17Meta {
  if (!meta) return {};
  const out: InvoiceV17Meta = {};
  const docType = normalizeDocumentType(meta.documentType);
  if (docType) out.documentType = docType;
  const serviceDate = meta.serviceDate?.trim();
  if (serviceDate) out.serviceDate = serviceDate;
  if (meta.reverseCharge === true) out.reverseCharge = true;
  if (meta.smallBusinessExempt === true) out.smallBusinessExempt = true;
  const secondaryTaxLabel = meta.secondaryTaxLabel?.trim();
  if (secondaryTaxLabel) out.secondaryTaxLabel = secondaryTaxLabel;
  if (
    typeof meta.secondaryTaxRate === 'number' &&
    Number.isFinite(meta.secondaryTaxRate) &&
    meta.secondaryTaxRate > 0
  ) {
    out.secondaryTaxRate = Math.min(100, meta.secondaryTaxRate);
  }
  return out;
}

export function serializeInvoice(
  row: InvoiceRow,
  lineRows: LineItemRow[],
  attachmentRows?: AttachmentRow[],
  internalApproval?: InvoiceApprovalSummary | null
): Invoice {
  const currencyCode = row.currencyCode.trim() || 'USD';
  const invoiceLanguage = (row.invoiceLanguage.trim() || 'en') as InvoiceLanguage;
  const status: InvoiceStatus = row.status as InvoiceStatus;
  const snap = row.clientSnapshot ?? { name: '', address: '' };
  // shortcut: stored in existing issuerSnapshot jsonb for zero-migration prod safety; promote to columns in next planned DB migration.
  const v17 = normalizeV17Meta(row.issuerSnapshot ?? undefined);

  const lineItems: LineItem[] = lineRows.map((li) => ({
    id: li.id,
    description: li.description,
    quantity: milliToQuantity(li.quantityMilli),
    unitType: li.unitType,
    unitPrice: fromMinorUnits(li.unitPriceMu, currencyCode),
    discount: fromMinorUnits(li.discountMu, currencyCode),
    taxable: li.taxable,
  }));

  const invoiceDiscountValue =
    row.discountType === 'percent'
      ? bpsToPercent(row.discountValue)
      : fromMinorUnits(row.discountValue, currencyCode);

  const taxMode: 'exclusive' | 'inclusive' =
    row.taxMode === 'inclusive' ? 'inclusive' : 'exclusive';
  const withholdingRateBps = row.withholdingRateBps ?? 0;
  const safeGrandMu = Math.max(0, row.grandTotalMu);
  const netPayableMu = computeNetPayableMu(safeGrandMu, withholdingRateBps);
  const withholdingMu = Math.max(0, safeGrandMu - netPayableMu);

  const effectiveTaxRatePpm =
    typeof row.taxRatePpm === 'number' && Number.isSafeInteger(row.taxRatePpm) && row.taxRatePpm >= 0
      ? row.taxRatePpm
      : row.taxRateBps * 100;
  const effectiveTaxRate = resolveEffectiveTaxRatePercent(row.taxRateBps, row.taxRatePpm);

  const taxableSubtotal = fromMinorUnits(row.taxableSubtotalMu, currencyCode);
  let secondaryTaxTotal = 0;
  if (!v17.reverseCharge && !v17.smallBusinessExempt && v17.secondaryTaxRate) {
    const computed = calculateInvoiceTotals(
      lineItems,
      row.discountType,
      invoiceDiscountValue,
      effectiveTaxRate,
      fromMinorUnits(row.shippingFeeMu, currencyCode),
      fromMinorUnits(row.amountPaidMu, currencyCode),
      status,
      currencyCode,
      {
        reverseCharge: v17.reverseCharge,
        smallBusinessExempt: v17.smallBusinessExempt,
        secondaryTaxRate: v17.secondaryTaxRate,
        taxInclusive: taxMode === 'inclusive',
        withholdingTaxRate: bpsToPercent(withholdingRateBps),
        ratePpm: effectiveTaxRatePpm,
      }
    );
    secondaryTaxTotal = computed.secondaryTaxTotal ?? 0;
  }

  return {
    id: row.id,
    invoiceNumber: row.invoiceNumber,
    publicToken: row.publicToken,
    date: row.issueDate,
    dueDate: row.dueDate ?? '',
    paymentTerms: row.paymentTerms,
    status,
    clientId: row.clientId ?? undefined,
    clientName: snap.name ?? '',
    clientCompany: snap.company ?? '',
    clientEmail: snap.email ?? '',
    clientPhone: snap.phone ?? '',
    clientTaxId: snap.taxId ?? '',
    clientAddress: snap.address ?? '',
    projectTitle: row.projectTitle,
    poNumber: row.poNumber,
    ...(v17.documentType ? { documentType: v17.documentType } : {}),
    ...(v17.serviceDate ? { serviceDate: v17.serviceDate } : {}),
    ...(v17.reverseCharge ? { reverseCharge: true } : {}),
    ...(v17.smallBusinessExempt ? { smallBusinessExempt: true } : {}),
    ...(v17.secondaryTaxLabel ? { secondaryTaxLabel: v17.secondaryTaxLabel } : {}),
    ...(v17.secondaryTaxRate !== undefined ? { secondaryTaxRate: v17.secondaryTaxRate } : {}),
    templateStyle: row.templateStyle as PdfTemplateStyle,
    invoiceLanguage,
    currencyCode,
    currencySymbol: row.currencySymbol,
    lineItems,
    invoiceDiscountType: row.discountType,
    invoiceDiscountValue,
    taxRate: effectiveTaxRate,
    taxRatePpm: effectiveTaxRatePpm,
    shippingFee: fromMinorUnits(row.shippingFeeMu, currencyCode),
    amountPaid: fromMinorUnits(row.amountPaidMu, currencyCode),
    notes: row.notes,
    paymentInstructions: row.paymentInstructions,
    paymentLink: row.paymentLink || '',
    terms: row.terms,
    sentAt: row.sentAt ? row.sentAt.toISOString() : null,
    lastViewedAt: row.lastViewedAt ? row.lastViewedAt.toISOString() : null,
    ...(row.voidedAt ? { voidedAt: row.voidedAt.toISOString() } : {}),
    ...(row.voidReason ? { voidReason: row.voidReason } : {}),
    subtotal: fromMinorUnits(row.subtotalMu, currencyCode),
    discountTotal: fromMinorUnits(row.discountTotalMu, currencyCode),
    taxableSubtotal,
    taxTotal: fromMinorUnits(row.taxTotalMu, currencyCode),
    secondaryTaxTotal,
    grandTotal: fromMinorUnits(row.grandTotalMu, currencyCode),
    balanceDue: fromMinorUnits(row.balanceDueMu, currencyCode),
    taxMode,
    withholdingRateBps,
    withholdingTaxTotal: fromMinorUnits(withholdingMu, currencyCode),
    netPayable: fromMinorUnits(netPayableMu, currencyCode),
    depositRequired:
      row.depositRequiredMu !== null && row.depositRequiredMu !== undefined
        ? fromMinorUnits(row.depositRequiredMu, currencyCode)
        : null,
    reminderEnabled: row.reminderEnabled ?? true,
    reminderSnoozedUntil: row.reminderSnoozedUntil ?? null,
    estimateApprovedAt: row.estimateApprovedAt ? row.estimateApprovedAt.toISOString() : null,
    estimateApprovedBy: row.estimateApprovedBy ?? null,
    estimateSignatureType:
      row.estimateSignatureType === 'typed' || row.estimateSignatureType === 'drawn'
        ? row.estimateSignatureType
        : null,
    estimateSignatureData: row.estimateSignatureData ?? null,
    estimateSignerTitle: row.estimateSignerTitle ?? null,
    estimateSignerEmail: row.estimateSignerEmail ?? null,
    ...(attachmentRows ? { attachments: attachmentRows.map(serializeAttachment) } : {}),
    convertedFromId: row.convertedFromId ?? null,
    ...(internalApproval &&
    !row.voidedAt &&
    row.status !== 'Cancelled' &&
    isInvoiceApprovalValid(internalApproval, row, lineRows)
      ? {
          internalApprovedAt: internalApproval.approvedAt,
          internalApprovedBy: internalApproval.approvedByName,
          internalApprovedByRole: internalApproval.approvedByRole,
          internalApprovalNote: internalApproval.note,
        }
      : {}),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function resolveCurrencySymbol(
  currencyCode: string,
  explicitSymbol?: string,
  fallbackSymbol = '$'
): string {
  if (explicitSymbol && explicitSymbol.trim()) return explicitSymbol.trim();
  const matched = CURRENCIES.find((c) => c.code === currencyCode);
  return matched?.symbol || fallbackSymbol || '$';
}

export function applyIssuerSnapshot(
  profile: BusinessProfile,
  snapshot: schema.IssuerSnapshot | null | undefined
): BusinessProfile {
  if (!snapshot) return profile;
  const hasIssuerIdentity =
    Boolean(
      snapshot.name ||
        snapshot.ownerName ||
        snapshot.email ||
        snapshot.phone ||
        snapshot.website ||
        snapshot.address
    ) || snapshot.taxId !== undefined;
  if (!hasIssuerIdentity) return profile;

  return {
    ...profile,
    name: snapshot.name ?? profile.name,
    ownerName: snapshot.ownerName ?? profile.ownerName,
    email: snapshot.email ?? profile.email,
    phone: snapshot.phone ?? profile.phone,
    website: snapshot.website ?? profile.website,
    address: snapshot.address ?? profile.address,
    taxId: 'taxId' in snapshot ? (snapshot.taxId ?? '') : profile.taxId,
  };
}

export function buildIssuerSnapshot(
  profile: ProfileRow | null,
  v17Meta?: InvoiceV17Meta
): schema.IssuerSnapshot | null {
  // shortcut: stored in existing issuerSnapshot jsonb for zero-migration prod safety; promote to columns in next planned DB migration.
  const v17 = normalizeV17Meta(v17Meta);
  const hasV17 = Object.keys(v17).length > 0;
  if (!profile && !hasV17) return null;
  if (!profile) {
    return {
      name: '',
      ownerName: '',
      email: '',
      phone: '',
      website: '',
      address: '',
      ...v17,
    };
  }
  return {
    name: profile.name,
    ownerName: profile.ownerName,
    email: profile.email,
    phone: profile.phone,
    website: profile.website,
    address: profile.address,
    taxId: profile.taxId ?? '',
    ...v17,
  };
}

export interface EncodedInvoiceRecord {
  invoiceValues: Omit<
    typeof schema.invoices.$inferInsert,
    'id' | 'publicToken' | 'organizationId' | 'createdByUserId'
  >;
  lineItemValues: Array<
    Omit<typeof schema.invoiceLineItems.$inferInsert, 'id' | 'invoiceId' | 'organizationId'>
  >;
}

/**
 * Recomputes all invoice financials server-side and encodes monetary fields
 * into integer minor units / basis points / milli-quantities.
 */
export function encodeInvoiceWrite(
  input: InvoiceWriteInput,
  opts: {
    defaultProfile: ProfileRow | null;
    verifiedClientId: string | null;
  }
): EncodedInvoiceRecord {
  const currencyCode = (
    input.currencyCode ||
    opts.defaultProfile?.defaultCurrency.trim() ||
    'USD'
  ).toUpperCase();
  const currencySymbol = resolveCurrencySymbol(
    currencyCode,
    input.currencySymbol,
    opts.defaultProfile?.defaultCurrencySymbol || '$'
  );

  const normalizedLines: LineItem[] = input.lineItems.map((li, idx) => ({
    id: li.id || `line-${idx}`,
    description: li.description,
    quantity: li.quantity,
    unitType: li.unitType,
    unitPrice: li.unitPrice,
    discount: li.discount,
    taxable: li.taxable,
  }));

  const taxMode: 'exclusive' | 'inclusive' =
    input.taxMode === 'inclusive' ? 'inclusive' : 'exclusive';
  const withholdingRateBps = input.withholdingRateBps ?? 0;
  const resolvedTaxRatePpm =
    typeof input.taxRatePpm === 'number' && Number.isSafeInteger(input.taxRatePpm)
      ? input.taxRatePpm
      : percentToPpm(input.taxRate);
  const resolvedTaxRatePercent = ppmToPercent(resolvedTaxRatePpm);

  const totals = calculateInvoiceTotals(
    normalizedLines,
    input.invoiceDiscountType,
    input.invoiceDiscountValue,
    resolvedTaxRatePercent,
    input.shippingFee,
    input.amountPaid,
    input.status,
    currencyCode,
    {
      reverseCharge: input.reverseCharge,
      smallBusinessExempt: input.smallBusinessExempt,
      secondaryTaxRate: input.secondaryTaxRate,
      taxInclusive: taxMode === 'inclusive',
      withholdingTaxRate: bpsToPercent(withholdingRateBps),
      ratePpm: resolvedTaxRatePpm,
    }
  );

  const discountValueEncoded =
    input.invoiceDiscountType === 'percent'
      ? percentToBps(Math.min(100, input.invoiceDiscountValue))
      : toMinorUnits(input.invoiceDiscountValue, currencyCode);

  const grandTotalMu = toMinorUnits(totals.grandTotal, currencyCode);
  const netPayableMu = computeNetPayableMu(grandTotalMu, withholdingRateBps);
  const amountPaidMu =
    input.status === 'Paid'
      ? netPayableMu
      : toMinorUnits(input.amountPaid, currencyCode);
  const balanceDueMu = toMinorUnits(totals.balanceDue, currencyCode);

  const clientSnapshot: schema.ClientSnapshot = {
    name: input.clientName,
    company: input.clientCompany || undefined,
    email: input.clientEmail || undefined,
    phone: input.clientPhone || undefined,
    taxId: input.clientTaxId || undefined,
    address: input.clientAddress,
  };

  return {
    invoiceValues: {
      businessProfileId: opts.defaultProfile?.id ?? null,
      clientId: opts.verifiedClientId,
      invoiceNumber: input.invoiceNumber,
      status: input.status,
      issueDate: input.date,
      dueDate: input.dueDate ? input.dueDate : null,
      paymentTerms: input.paymentTerms,
      currencyCode,
      currencySymbol,
      templateStyle:
        input.templateStyle ||
        (opts.defaultProfile?.defaultTemplateStyle as PdfTemplateStyle) ||
        'classic',
      invoiceLanguage:
        input.invoiceLanguage ||
        (opts.defaultProfile?.defaultInvoiceLanguage.trim() as InvoiceLanguage) ||
        'en',
      clientSnapshot,
      issuerSnapshot: buildIssuerSnapshot(opts.defaultProfile, {
        documentType: input.documentType,
        serviceDate: input.serviceDate,
        reverseCharge: input.reverseCharge,
        smallBusinessExempt: input.smallBusinessExempt,
        secondaryTaxLabel: input.secondaryTaxLabel,
        secondaryTaxRate: input.secondaryTaxRate,
      }),
      projectTitle: input.projectTitle,
      poNumber: input.poNumber,
      discountType: input.invoiceDiscountType,
      discountValue: discountValueEncoded,
      taxRateBps: percentToBps(resolvedTaxRatePercent),
      taxRatePpm: resolvedTaxRatePpm,
      shippingFeeMu: toMinorUnits(input.shippingFee, currencyCode),
      subtotalMu: toMinorUnits(totals.subtotal, currencyCode),
      discountTotalMu: toMinorUnits(totals.discountTotal, currencyCode),
      taxableSubtotalMu: toMinorUnits(totals.taxableSubtotal, currencyCode),
      taxTotalMu: toMinorUnits(totals.taxTotal, currencyCode),
      grandTotalMu,
      amountPaidMu,
      balanceDueMu,
      notes: input.notes,
      paymentInstructions: input.paymentInstructions,
      paymentLink: input.paymentLink ?? '',
      terms: input.terms,
      taxMode,
      withholdingRateBps,
      depositRequiredMu:
        input.depositRequired && input.depositRequired > 0
          ? toMinorUnits(input.depositRequired, currencyCode)
          : null,
      reminderEnabled: input.reminderEnabled ?? true,
      reminderSnoozedUntil:
        input.reminderSnoozedUntil && input.reminderSnoozedUntil.trim()
          ? input.reminderSnoozedUntil.trim()
          : null,
    },
    lineItemValues: normalizedLines.map((li, position) => ({
      position,
      description: li.description,
      quantityMilli: quantityToMilli(li.quantity),
      unitType: li.unitType,
      unitPriceMu: toMinorUnits(li.unitPrice, currencyCode),
      discountMu: toMinorUnits(li.discount, currencyCode),
      taxable: li.taxable,
    })),
  };
}
