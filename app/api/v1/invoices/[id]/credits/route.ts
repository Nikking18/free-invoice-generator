import { z } from 'zod';
import { writeAuditLog } from '../../../../../../lib/server/audit';
import { getDb } from '../../../../../../lib/server/db';
import { withOrgScope } from '../../../../../../lib/server/db/orgScope';
import * as schema from '../../../../../../lib/server/db/schema';
import {
  ApiError,
  assertSameOrigin,
  extractPgErrorCode,
  handleApiError,
  jsonNoStore,
  parseJsonBody,
  parseUuidParam,
} from '../../../../../../lib/server/http';
import { toMinorUnits } from '../../../../../../lib/server/money';
import {
  computeNetPayableMu,
  computeNextCreditNoteNumber,
  ensureLegacyPaymentBackfill,
  recomputeInvoiceSettlement,
  serializeCreditNote,
  sumInvoiceSettledAmounts,
} from '../../../../../../lib/server/payments';
import { assertPermission, hasPermission } from '../../../../../../lib/server/permissions';
import { serializeInvoice } from '../../../../../../lib/server/serializers';
import { requireOrgContext } from '../../../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

const IssueCreditNoteSchema = z.object({
  amount: z.number().finite().positive('Credit amount must be greater than 0.').max(1e11),
  reason: z
    .string()
    .trim()
    .min(2, 'Please provide a short reason for this credit note.')
    .max(500),
});

export async function POST(req: Request, context: RouteContext) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    if (
      !hasPermission(ctx.role, 'invoice:void') &&
      !hasPermission(ctx.role, 'invoice:privileged_state')
    ) {
      assertPermission(ctx, 'invoice:void');
    }

    const { id } = await context.params;
    const validId = parseUuidParam(id);
    const input = await parseJsonBody(req, IssueCreditNoteSchema, 16_000);
    const db = getDb();
    const now = new Date();

    const result = await db.transaction(async (tx) => {
      const scoped = withOrgScope(ctx.organization.id, tx);
      // Serialize sequential CN-XXXX numbering per organization
      await scoped.lockOrgForUpdate();

      const record = await scoped.getInvoiceWithItems(validId, { forUpdate: true });
      if (!record) {
        throw new ApiError(404, 'not_found', 'Invoice not found.');
      }

      const inv = record.invoice;
      if (inv.voidedAt || inv.status === 'Cancelled') {
        throw new ApiError(
          409,
          'already_voided',
          'Cannot issue a credit note against a voided invoice.'
        );
      }

      const currencyCode = inv.currencyCode.trim() || 'USD';
      const amountMu = toMinorUnits(input.amount, currencyCode);
      if (amountMu <= 0) {
        throw new ApiError(400, 'validation_error', 'Credit amount must be greater than 0.');
      }

      await ensureLegacyPaymentBackfill(tx, inv);

      const settledBefore = await sumInvoiceSettledAmounts(tx, ctx.organization.id, validId);
      const netPayableMu = computeNetPayableMu(inv.grandTotalMu, inv.withholdingRateBps);
      const remainingBeforeMu = Math.max(0, netPayableMu - settledBefore.totalSettledMu);
      if (amountMu > remainingBeforeMu) {
        throw new ApiError(
          400,
          'validation_error',
          'Credit note amount exceeds the remaining invoice balance.'
        );
      }

      const creditNoteNumber = await computeNextCreditNoteNumber(tx, ctx.organization.id);
      const [creditRow] = await tx
        .insert(schema.creditNotes)
        .values({
          organizationId: ctx.organization.id,
          invoiceId: validId,
          clientId: inv.clientId,
          creditNoteNumber,
          reason: input.reason,
          currencyCode,
          amountMu,
          status: 'applied',
          appliedAt: now,
          issuedByUserId: ctx.user.id,
        })
        .returning();

      const recomputed = await recomputeInvoiceSettlement(tx, ctx.organization.id, validId);
      if (!recomputed) {
        throw new ApiError(404, 'not_found', 'Invoice not found.');
      }

      await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: 'credit_note.issued',
          entityType: 'credit_note',
          entityId: creditRow.id,
          diff: {
            creditNoteNumber,
            invoiceId: validId,
            invoiceNumber: inv.invoiceNumber,
            amountMu,
            currencyCode,
            reason: input.reason,
            previousStatus: inv.status,
            nextStatus: recomputed.invoice.status,
            nextBalanceDueMu: recomputed.balanceDueMu,
          },
          req,
        },
        tx
      );

      return {
        creditNote: creditRow,
        invoice: recomputed.invoice,
        lineItems: record.lineItems,
      };
    });

    return jsonNoStore(
      {
        creditNote: serializeCreditNote(result.creditNote),
        invoice: serializeInvoice(result.invoice, result.lineItems),
      },
      201
    );
  } catch (err) {
    if (extractPgErrorCode(err) === '23505') {
      return handleApiError(
        new ApiError(409, 'conflict', 'Credit note numbering conflict. Please retry.')
      );
    }
    return handleApiError(err);
  }
}
