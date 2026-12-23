import { eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { writeAuditLog } from '../../../../../../lib/server/audit';
import { getDb } from '../../../../../../lib/server/db';
import { withOrgScope } from '../../../../../../lib/server/db/orgScope';
import * as schema from '../../../../../../lib/server/db/schema';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseJsonBody,
  parseUuidParam,
} from '../../../../../../lib/server/http';
import { assertPermission } from '../../../../../../lib/server/permissions';
import { serializeInvoice } from '../../../../../../lib/server/serializers';
import { requireOrgContext } from '../../../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VoidInvoiceSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, 'Please enter a short reason for voiding this invoice.')
    .max(500),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'invoice:void');

    const { id } = await context.params;
    const validId = parseUuidParam(id);
    const { reason } = await parseJsonBody(req, VoidInvoiceSchema, 8_000);
    const db = getDb();
    const now = new Date();

    const updated = await db.transaction(async (tx) => {
      const scoped = withOrgScope(ctx.organization.id, tx);
      const record = await scoped.getInvoiceWithItems(validId, { forUpdate: true });
      if (!record) {
        throw new ApiError(404, 'not_found', 'Invoice not found.');
      }
      if (record.invoice.voidedAt) {
        throw new ApiError(409, 'already_voided', 'This invoice has already been voided.');
      }

      const [voided] = await tx
        .update(schema.invoices)
        .set({
          status: 'Cancelled',
          voidedAt: now,
          voidReason: reason,
          balanceDueMu: 0,
          updatedAt: now,
        })
        .where(
          scoped.whereOrg(
            schema.invoices,
            eq(schema.invoices.id, validId),
            isNull(schema.invoices.voidedAt)
          )
        )
        .returning();

      if (!voided) {
        throw new ApiError(409, 'already_voided', 'This invoice has already been voided.');
      }

      await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: 'invoice.voided',
          entityType: 'invoice',
          entityId: validId,
          diff: {
            invoiceNumber: record.invoice.invoiceNumber,
            previousStatus: record.invoice.status,
            nextStatus: 'Cancelled',
            previousBalanceDueMu: record.invoice.balanceDueMu,
            voidReason: reason,
          },
          req,
        },
        tx
      );

      return { invoice: voided, lineItems: record.lineItems };
    });

    return jsonNoStore({
      ok: true,
      invoice: serializeInvoice(updated.invoice, updated.lineItems),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
