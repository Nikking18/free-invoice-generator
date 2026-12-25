import { z } from 'zod';
import {
  computeInvoiceApprovalFingerprint,
  getLatestInvoiceApprovals,
  isInvoiceApprovalValid,
  type InvoiceApprovalSummary,
} from '../../../../../../lib/server/approvals';
import { writeAuditLog } from '../../../../../../lib/server/audit';
import { getDb } from '../../../../../../lib/server/db';
import { withOrgScope } from '../../../../../../lib/server/db/orgScope';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseUuidParam,
} from '../../../../../../lib/server/http';
import { hasPermission } from '../../../../../../lib/server/permissions';
import { enforceRateLimit } from '../../../../../../lib/server/rateLimit';
import { serializeInvoice } from '../../../../../../lib/server/serializers';
import { requireOrgContext } from '../../../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ApproveInvoiceSchema = z.object({
  note: z.string().trim().max(500).optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    if (
      !hasPermission(ctx.role, 'invoice:approve') &&
      !hasPermission(ctx.role, 'invoice:privileged_state')
    ) {
      throw new ApiError(
        403,
        'forbidden',
        'Your workspace role does not allow approving invoices.'
      );
    }

    await enforceRateLimit({
      key: `invoice-approve:${ctx.organization.id}`,
      limit: 60,
      windowSeconds: 60,
      req,
    });

    const { id } = await context.params;
    const validId = parseUuidParam(id);

    const contentLength = Number(req.headers.get('content-length') ?? 0);
    if (Number.isFinite(contentLength) && contentLength > 8_000) {
      throw new ApiError(413, 'payload_too_large', 'Request payload is too large.');
    }
    const rawBody = await req.text();
    if (Buffer.byteLength(rawBody, 'utf8') > 8_000) {
      throw new ApiError(413, 'payload_too_large', 'Request payload is too large.');
    }

    let note: string | undefined;
    if (rawBody.trim()) {
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawBody);
      } catch {
        throw new ApiError(400, 'validation_error', 'Request body must be valid JSON.');
      }
      note = ApproveInvoiceSchema.parse(parsedJson).note || undefined;
    }

    const db = getDb();
    const approverDisplayName =
      ctx.user.name?.trim() || ctx.user.email?.trim() || ctx.role;

    const result = await db.transaction(async (tx) => {
      const scoped = withOrgScope(ctx.organization.id, tx);
      const record = await scoped.getInvoiceWithItems(validId, { forUpdate: true });
      if (!record) {
        throw new ApiError(404, 'not_found', 'Invoice not found.');
      }
      if (record.invoice.voidedAt || record.invoice.status === 'Cancelled') {
        throw new ApiError(
          409,
          'already_voided',
          'Voided or cancelled invoices cannot be approved.'
        );
      }
      if (record.invoice.status === 'Draft' && record.lineItems.length === 0) {
        throw new ApiError(
          400,
          'validation_error',
          'Cannot approve an empty draft invoice with no line items.'
        );
      }

      const existingMap = await getLatestInvoiceApprovals(tx, ctx.organization.id, [
        validId,
      ]);
      const existingApproval = existingMap.get(validId);
      if (isInvoiceApprovalValid(existingApproval, record.invoice, record.lineItems)) {
        throw new ApiError(
          409,
          'conflict',
          'This invoice has already been approved.'
        );
      }

      const approvalFingerprint = computeInvoiceApprovalFingerprint(
        record.invoice,
        record.lineItems
      );

      const auditRow = await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: 'invoice.approved',
          entityType: 'invoice',
          entityId: validId,
          diff: {
            invoiceNumber: record.invoice.invoiceNumber,
            status: record.invoice.status,
            grandTotalMu: record.invoice.grandTotalMu,
            approvalFingerprint,
            currencyCode: record.invoice.currencyCode.trim() || 'USD',
            approvedByName: approverDisplayName,
            ...(note ? { note } : {}),
          },
          req,
        },
        tx
      );

      const approval: InvoiceApprovalSummary = {
        invoiceId: validId,
        approvedAt: auditRow.createdAt.toISOString(),
        approvedByUserId: ctx.user.id,
        approvedByName: approverDisplayName,
        approvedByRole: ctx.role,
        note: note ?? null,
        grandTotalMu: record.invoice.grandTotalMu,
        approvalFingerprint,
        auditLogId: auditRow.id,
      };

      return {
        record,
        approval,
      };
    });

    return jsonNoStore({
      ok: true,
      approval: {
        invoiceId: result.approval.invoiceId,
        invoiceNumber: result.record.invoice.invoiceNumber,
        approvedAt: result.approval.approvedAt,
        approvedByUserId: result.approval.approvedByUserId,
        approvedByName: result.approval.approvedByName,
        approvedByRole: result.approval.approvedByRole,
        note: result.approval.note,
        auditLogId: result.approval.auditLogId,
      },
      invoice: serializeInvoice(
        result.record.invoice,
        result.record.lineItems,
        undefined,
        result.approval
      ),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
