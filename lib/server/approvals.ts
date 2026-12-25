import { and, desc, eq, inArray } from 'drizzle-orm';
import type { DbOrTx } from './db';
import * as schema from './db/schema';

export interface InvoiceApprovalSummary {
  invoiceId: string;
  approvedAt: string;
  approvedByUserId: string | null;
  approvedByName: string;
  approvedByRole: string;
  note: string | null;
  grandTotalMu?: number;
  auditLogId: string;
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

    result.set(row.entityId, {
      invoiceId: row.entityId,
      approvedAt: row.createdAt.toISOString(),
      approvedByUserId: row.actorUserId ?? null,
      approvedByName,
      approvedByRole: row.actorRole || 'approver',
      note,
      ...(grandTotalMu !== undefined ? { grandTotalMu } : {}),
      auditLogId: row.id,
    });
  }

  return result;
}
