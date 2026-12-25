import { createHash } from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { DbOrTx } from './db';
import * as schema from './db/schema';
import type { ClientSnapshot, IssuerSnapshot } from './db/schema';

export interface InvoiceApprovalSummary {
  invoiceId: string;
  approvedAt: string;
  approvedByUserId: string | null;
  approvedByName: string;
  approvedByRole: string;
  note: string | null;
  grandTotalMu?: number;
  approvalFingerprint?: string;
  auditLogId: string;
}

export type ApprovalFingerprintInvoice = {
  invoiceNumber: string;
  issueDate: string;
  dueDate?: string | null;
  paymentTerms?: string | null;
  projectTitle?: string | null;
  poNumber?: string | null;
  currencyCode: string;
  currencySymbol: string;
  invoiceLanguage?: string | null;
  clientSnapshot: ClientSnapshot | null | undefined;
  issuerSnapshot: IssuerSnapshot | null | undefined;
  discountType: string;
  discountValue: number;
  taxRateBps: number;
  shippingFeeMu: number;
  taxMode?: string | null;
  withholdingRateBps?: number | null;
  depositRequiredMu?: number | null;
  grandTotalMu: number;
  notes: string;
  paymentInstructions: string;
  paymentLink?: string | null;
  terms: string;
};

export type ApprovalFingerprintLineItem = Pick<
  typeof schema.invoiceLineItems.$inferSelect,
  | 'position'
  | 'description'
  | 'quantityMilli'
  | 'unitType'
  | 'unitPriceMu'
  | 'discountMu'
  | 'taxable'
>;

export function computeInvoiceApprovalFingerprint(
  invoiceRow: ApprovalFingerprintInvoice,
  lineItems: readonly ApprovalFingerprintLineItem[]
): string {
  const cs = invoiceRow.clientSnapshot;
  const is = invoiceRow.issuerSnapshot;
  const payload = {
    invoiceNumber: invoiceRow.invoiceNumber,
    documentType: is?.documentType ?? 'invoice',
    date: invoiceRow.issueDate,
    dueDate: invoiceRow.dueDate ?? '',
    paymentTerms: invoiceRow.paymentTerms ?? '',
    projectTitle: invoiceRow.projectTitle ?? '',
    poNumber: invoiceRow.poNumber ?? '',
    currencyCode: (invoiceRow.currencyCode || 'USD').trim() || 'USD',
    currencySymbol: invoiceRow.currencySymbol,
    invoiceLanguage: invoiceRow.invoiceLanguage?.trim() || 'en',
    clientSnapshot: {
      name: cs?.name ?? '',
      company: cs?.company ?? '',
      email: cs?.email ?? '',
      phone: cs?.phone ?? '',
      taxId: cs?.taxId ?? '',
      address: cs?.address ?? '',
    },
    issuerSnapshot: {
      name: is?.name ?? '',
      ownerName: is?.ownerName ?? '',
      email: is?.email ?? '',
      phone: is?.phone ?? '',
      website: is?.website ?? '',
      address: is?.address ?? '',
      taxId: is?.taxId ?? '',
      documentType: is?.documentType ?? 'invoice',
      serviceDate: is?.serviceDate ?? '',
      reverseCharge: Boolean(is?.reverseCharge),
      smallBusinessExempt: Boolean(is?.smallBusinessExempt),
      secondaryTaxLabel: is?.secondaryTaxLabel ?? '',
      secondaryTaxRate:
        typeof is?.secondaryTaxRate === 'number' && Number.isFinite(is.secondaryTaxRate)
          ? is.secondaryTaxRate
          : 0,
    },
    discountType: invoiceRow.discountType,
    discountValueMu: invoiceRow.discountValue,
    taxRateBps: invoiceRow.taxRateBps,
    shippingFeeMu: invoiceRow.shippingFeeMu,
    taxMode: invoiceRow.taxMode ?? 'exclusive',
    withholdingRateBps: invoiceRow.withholdingRateBps ?? 0,
    depositRequiredMu: invoiceRow.depositRequiredMu ?? null,
    grandTotalMu: invoiceRow.grandTotalMu,
    notes: invoiceRow.notes,
    paymentInstructions: invoiceRow.paymentInstructions,
    paymentLink: invoiceRow.paymentLink ?? '',
    terms: invoiceRow.terms,
    lineItems: [...lineItems]
      .sort((a, b) => a.position - b.position)
      .map((li) => ({
        description: li.description,
        quantityMilli: li.quantityMilli,
        unitType: li.unitType,
        unitPriceMu: li.unitPriceMu,
        discountMu: li.discountMu,
        taxable: li.taxable,
      })),
  };

  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

export function isInvoiceApprovalValid(
  approval: InvoiceApprovalSummary | null | undefined,
  invoiceRow: ApprovalFingerprintInvoice,
  lineItems: readonly ApprovalFingerprintLineItem[]
): boolean {
  if (!approval) return false;
  if (approval.approvalFingerprint) {
    return (
      approval.approvalFingerprint ===
      computeInvoiceApprovalFingerprint(invoiceRow, lineItems)
    );
  }
  return (
    approval.grandTotalMu === undefined ||
    approval.grandTotalMu === invoiceRow.grandTotalMu
  );
}

/**
 * Resolves the most recent `invoice.approved` audit log entry for each requested
 * invoice ID within a single organization. Zero extra schema migrations needed.
 */
export async function getLatestInvoiceApprovals(
  executor: DbOrTx,
  organizationId: string,
  invoiceIds: readonly string[]
): Promise<Map<string, InvoiceApprovalSummary>> {
  const result = new Map<string, InvoiceApprovalSummary>();
  if (invoiceIds.length === 0) return result;

  const rows = await executor
    .select({
      id: schema.auditLogs.id,
      entityId: schema.auditLogs.entityId,
      actorUserId: schema.auditLogs.actorUserId,
      actorRole: schema.auditLogs.actorRole,
      diffJson: schema.auditLogs.diffJson,
      createdAt: schema.auditLogs.createdAt,
      userName: schema.user.name,
      userEmail: schema.user.email,
    })
    .from(schema.auditLogs)
    .leftJoin(schema.user, eq(schema.auditLogs.actorUserId, schema.user.id))
    .where(
      and(
        eq(schema.auditLogs.organizationId, organizationId),
        eq(schema.auditLogs.entityType, 'invoice'),
        eq(schema.auditLogs.action, 'invoice.approved'),
        inArray(schema.auditLogs.entityId, [...invoiceIds])
      )
    )
    .orderBy(desc(schema.auditLogs.createdAt), desc(schema.auditLogs.id));

  for (const row of rows) {
    if (result.has(row.entityId)) continue;
    const diff =
      row.diffJson && typeof row.diffJson === 'object'
        ? (row.diffJson as Record<string, unknown>)
        : null;
    const diffName =
      typeof diff?.approvedByName === 'string' && diff.approvedByName.trim()
        ? diff.approvedByName.trim()
        : null;
    const approvedByName =
      diffName ||
      row.userName?.trim() ||
      row.userEmail?.trim() ||
      row.actorRole ||
      'Team member';
    const note =
      typeof diff?.note === 'string' && diff.note.trim() ? diff.note.trim() : null;
    const grandTotalMu =
      typeof diff?.grandTotalMu === 'number' && Number.isFinite(diff.grandTotalMu)
        ? diff.grandTotalMu
        : undefined;
    const approvalFingerprint =
      typeof diff?.approvalFingerprint === 'string' && diff.approvalFingerprint.trim()
        ? diff.approvalFingerprint.trim()
        : undefined;

    result.set(row.entityId, {
      invoiceId: row.entityId,
      approvedAt: row.createdAt.toISOString(),
      approvedByUserId: row.actorUserId ?? null,
      approvedByName,
      approvedByRole: row.actorRole || 'approver',
      note,
      ...(grandTotalMu !== undefined ? { grandTotalMu } : {}),
      ...(approvalFingerprint !== undefined ? { approvalFingerprint } : {}),
      auditLogId: row.id,
    });
  }

  return result;
}
