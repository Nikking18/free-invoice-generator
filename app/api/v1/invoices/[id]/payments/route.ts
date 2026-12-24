import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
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
  resolveAppOrigin,
} from '../../../../../../lib/server/http';
import { toMinorUnits } from '../../../../../../lib/server/money';
import {
  PAYMENT_METHODS,
  computeNetPayableMu,
  ensureLegacyPaymentBackfill,
  recomputeInvoiceSettlement,
  serializePayment,
  sumInvoiceSettledAmounts,
} from '../../../../../../lib/server/payments';
import { assertPermission } from '../../../../../../lib/server/permissions';
import { enforceRateLimit } from '../../../../../../lib/server/rateLimit';
import { dispatchPaymentReceiptEmail } from '../../../../../../lib/server/receipts';
import { serializeInvoice } from '../../../../../../lib/server/serializers';
import { requireOrgContext } from '../../../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

const RecordPaymentSchema = z.object({
  amount: z.number().finite().positive('Payment amount must be greater than 0.').max(1e11),
  method: z.enum(PAYMENT_METHODS).optional().default('bank_transfer'),
  reference: z.string().trim().max(200).optional().default(''),
  notes: z.string().trim().max(1000).optional().default(''),
  paidAt: z.string().trim().max(40).optional(),
  idempotencyKey: z.string().trim().min(1).max(160).optional(),
  sendReceipt: z.boolean().optional().default(true),
});

function parsePaidAt(raw: string | undefined): Date {
  if (!raw) return new Date();
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    throw new ApiError(400, 'validation_error', 'Invalid payment date.');
  }
  return parsed;
}

export async function GET(req: Request, context: RouteContext) {
  try {
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'invoice:read');

    const { id } = await context.params;
    const validId = parseUuidParam(id);
    const db = getDb();

    const record = await ctx.scoped.getInvoiceWithItems(validId);
    if (!record) {
      throw new ApiError(404, 'not_found', 'Invoice not found.');
    }

    const rows = await db
      .select()
      .from(schema.payments)
      .where(
        ctx.scoped.whereOrg(schema.payments, eq(schema.payments.invoiceId, validId))
      )
      .orderBy(desc(schema.payments.paidAt), desc(schema.payments.createdAt));

    const settled = await sumInvoiceSettledAmounts(db, ctx.organization.id, validId);
    const currencyCode = record.invoice.currencyCode.trim() || 'USD';

    return jsonNoStore({
      payments: rows.map(serializePayment),
      summary: {
        paymentNetMu: settled.paymentNetMu,
        creditAppliedMu: settled.creditAppliedMu,
        totalSettledMu: settled.totalSettledMu,
        balanceDueMu: record.invoice.balanceDueMu,
        currencyCode,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request, context: RouteContext) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'invoice:privileged_state');
    await enforceRateLimit({
      key: `payments-write:${ctx.organization.id}`,
      limit: 60,
      windowSeconds: 60,
      req,
    });

    const { id } = await context.params;
    const validId = parseUuidParam(id);
    const input = await parseJsonBody(req, RecordPaymentSchema, 32_000);
    const headerIdemKey = req.headers.get('idempotency-key')?.trim();
    const idempotencyKey = (input.idempotencyKey || headerIdemKey || `manual:${randomUUID()}`).slice(
      0,
      160
    );
    const paidAt = parsePaidAt(input.paidAt);
    const db = getDb();

    const txResult = await db.transaction(async (tx) => {
      const scoped = withOrgScope(ctx.organization.id, tx);
      const record = await scoped.getInvoiceWithItems(validId, { forUpdate: true });
      if (!record) {
        throw new ApiError(404, 'not_found', 'Invoice not found.');
      }

      const inv = record.invoice;

      // Safe idempotent replay (strictly scoped to THIS organization — no cross-org key oracle)
      const [existingPayment] = await tx
        .select()
        .from(schema.payments)
        .where(
          and(
            eq(schema.payments.organizationId, ctx.organization.id),
            eq(schema.payments.idempotencyKey, idempotencyKey)
          )
        )
        .limit(1);

      if (existingPayment) {
        if (existingPayment.invoiceId !== validId) {
          throw new ApiError(
            409,
            'conflict',
            'This idempotency key has already been used for another payment.'
          );
        }
        return {
          replayed: true,
          payment: existingPayment,
          invoice: inv,
          lineItems: record.lineItems,
          profile: await scoped.getDefaultProfile(),
        };
      }

      if (inv.voidedAt || inv.status === 'Cancelled') {
        throw new ApiError(
          409,
          'already_voided',
          'Cannot record a payment against a voided invoice.'
        );
      }

      const currencyCode = inv.currencyCode.trim() || 'USD';
      const amountMu = toMinorUnits(input.amount, currencyCode);
      if (amountMu <= 0) {
        throw new ApiError(400, 'validation_error', 'Payment amount must be greater than 0.');
      }

      // Preserve any pre-ledger amountPaidMu before inserting the first payment row
      await ensureLegacyPaymentBackfill(tx, inv);

      const settledBefore = await sumInvoiceSettledAmounts(tx, ctx.organization.id, validId);
      const netPayableMu = computeNetPayableMu(inv.grandTotalMu, inv.withholdingRateBps);
      const remainingBeforeMu = Math.max(0, netPayableMu - settledBefore.totalSettledMu);
      if (amountMu > remainingBeforeMu) {
        throw new ApiError(
          400,
          'validation_error',
          'Payment amount exceeds the remaining invoice balance.'
        );
      }

      const [paymentRow] = await tx
        .insert(schema.payments)
        .values({
          organizationId: ctx.organization.id,
          direction: 'inbound',
          invoiceId: validId,
          provider: 'manual',
          providerPaymentId: null,
          idempotencyKey,
          amountMu,
          refundedMu: 0,
          currencyCode,
          method: input.method,
          reference: input.reference,
          status: 'succeeded',
          evidenceType: 'manual_recorded',
          recordedByUserId: ctx.user.id,
          notes: input.notes,
          paidAt,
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
          action: 'payment.recorded',
          entityType: 'payment',
          entityId: paymentRow.id,
          diff: {
            invoiceId: validId,
            invoiceNumber: inv.invoiceNumber,
            amountMu,
            currencyCode,
            method: input.method,
            reference: input.reference,
            idempotencyKey,
            previousStatus: inv.status,
            nextStatus: recomputed.invoice.status,
            nextBalanceDueMu: recomputed.balanceDueMu,
          },
          req,
        },
        tx
      );

      return {
        replayed: false,
        payment: paymentRow,
        invoice: recomputed.invoice,
        lineItems: record.lineItems,
        profile: await scoped.getDefaultProfile(),
      };
    });

    let paymentRow = txResult.payment;
    let receiptSent = false;
    let receiptSkippedReason: string | null = null;

    // Send receipt email strictly AFTER database transaction commit — honoring plan, pause, rate-limit & warm-up cap
    if (!txResult.replayed && input.sendReceipt !== false) {
      const receiptRes = await dispatchPaymentReceiptEmail({
        organizationId: ctx.organization.id,
        invoiceId: validId,
        paymentId: paymentRow.id,
        origin: resolveAppOrigin(req),
        actorUserId: ctx.user.id,
        req,
        organization: ctx.organization,
        invoice: txResult.invoice,
        payment: paymentRow,
        profile: txResult.profile,
        db,
      });
      receiptSent = receiptRes.receiptSent;
      receiptSkippedReason = receiptRes.receiptSkippedReason;
      if (receiptRes.payment) {
        paymentRow = receiptRes.payment;
      }
    }

    return jsonNoStore(
      {
        payment: serializePayment(paymentRow),
        invoice: serializeInvoice(txResult.invoice, txResult.lineItems),
        replayed: txResult.replayed,
        receiptSent,
        receiptSkippedReason,
      },
      txResult.replayed ? 200 : 201
    );
  } catch (err) {
    if (extractPgErrorCode(err) === '23505') {
      return handleApiError(
        new ApiError(409, 'conflict', 'Duplicate payment request detected. Please retry.')
      );
    }
    return handleApiError(err);
  }
}
