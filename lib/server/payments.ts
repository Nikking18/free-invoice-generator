import { and, count, eq, sql } from 'drizzle-orm';
import type { DbOrTx } from './db';
import * as schema from './db/schema';
import { fromMinorUnits } from './money';

export const PAYMENT_METHODS = [
  'bank_transfer',
  'card',
  'ach',
  'sepa',
  'upi',
  'paypal',
  'cash',
  'check',
  'other',
] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

const METHOD_LABELS: Readonly<Record<PaymentMethod, string>> = {
  bank_transfer: 'Bank Transfer',
  card: 'Card',
  ach: 'ACH',
  sepa: 'SEPA',
  upi: 'UPI',
  paypal: 'PayPal',
  cash: 'Cash',
  check: 'Check',
  other: 'Other',
};

export function computeNetPayableMu(
  grandTotalMu: number,
  withholdingRateBps = 0
): number {
  const safeGrand = Math.max(0, Math.round(grandTotalMu || 0));
  const safeBps = Math.min(10_000, Math.max(0, Math.round(withholdingRateBps || 0)));
  const withholdingMu =
    safeBps === 0 ? 0 : Math.round((safeGrand * safeBps) / 10_000);
  return Math.max(0, safeGrand - withholdingMu);
}

export function formatPaymentMethodLabel(method: string): string {
  return (METHOD_LABELS as Record<string, string>)[method] ?? 'Other';
}

export function serializePayment(row: typeof schema.payments.$inferSelect) {
  const currencyCode = row.currencyCode.trim() || 'USD';
  return {
    id: row.id,
    organizationId: row.organizationId,
    direction: row.direction,
    invoiceId: row.invoiceId,
    provider: row.provider,
    providerPaymentId: row.providerPaymentId,
    idempotencyKey: row.idempotencyKey,
    amountMu: row.amountMu,
    refundedMu: row.refundedMu,
    amount: fromMinorUnits(row.amountMu, currencyCode),
    refunded: fromMinorUnits(row.refundedMu, currencyCode),
    currencyCode,
    method: row.method,
    reference: row.reference,
    status: row.status,
    evidenceType: row.evidenceType,
    receiptSentAt: row.receiptSentAt ? row.receiptSentAt.toISOString() : null,
    recordedByUserId: row.recordedByUserId,
    notes: row.notes,
    paidAt: row.paidAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializeCreditNote(row: typeof schema.creditNotes.$inferSelect) {
  const currencyCode = row.currencyCode.trim() || 'USD';
  return {
    id: row.id,
    organizationId: row.organizationId,
    invoiceId: row.invoiceId,
    clientId: row.clientId,
    creditNoteNumber: row.creditNoteNumber,
    reason: row.reason,
    currencyCode,
    amountMu: row.amountMu,
    amount: fromMinorUnits(row.amountMu, currencyCode),
    status: row.status,
    appliedAt: row.appliedAt ? row.appliedAt.toISOString() : null,
    issuedByUserId: row.issuedByUserId,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Safely backfills a pre-ledger `amountPaidMu > 0` balance as a single idempotent
 * `legacy_migration` payment row so subsequent partial payments never erase prior payments.
 * Always invoke BEFORE inserting a new payment or credit note for the same invoice.
 */
export async function ensureLegacyPaymentBackfill(
  tx: DbOrTx,
  inv: typeof schema.invoices.$inferSelect
): Promise<boolean> {
  if (!inv.amountPaidMu || inv.amountPaidMu <= 0) {
    return false;
  }

  const [payCount] = await tx
    .select({ total: count() })
    .from(schema.payments)
    .where(
      and(
        eq(schema.payments.organizationId, inv.organizationId),
        eq(schema.payments.invoiceId, inv.id)
      )
    );
  const [cnCount] = await tx
    .select({ total: count() })
    .from(schema.creditNotes)
    .where(
      and(
        eq(schema.creditNotes.organizationId, inv.organizationId),
        eq(schema.creditNotes.invoiceId, inv.id),
        eq(schema.creditNotes.status, 'applied')
      )
    );

  if (Number(payCount?.total ?? 0) > 0 || Number(cnCount?.total ?? 0) > 0) {
    return false;
  }

  const inserted = await tx
    .insert(schema.payments)
    .values({
      organizationId: inv.organizationId,
      direction: 'inbound',
      invoiceId: inv.id,
      provider: 'legacy_migration',
      providerPaymentId: null,
      idempotencyKey: `legacy_migration:${inv.organizationId}:${inv.id}`,
      amountMu: inv.amountPaidMu,
      refundedMu: 0,
      currencyCode: inv.currencyCode.trim() || 'USD',
      method: 'other',
      reference: 'Legacy balance backfill',
      status: 'succeeded',
      evidenceType: 'manual_recorded',
      recordedByUserId: inv.createdByUserId,
      notes: 'Preserved pre-ledger paid amount during settlement backfill.',
      paidAt: inv.updatedAt ?? new Date(),
    })
    .onConflictDoNothing()
    .returning({ id: schema.payments.id });

  return inserted.length > 0;
}

export async function sumInvoiceSettledAmounts(
  tx: DbOrTx,
  organizationId: string,
  invoiceId: string
): Promise<{ paymentNetMu: number; creditAppliedMu: number; totalSettledMu: number }> {
  const payRes = await tx.execute(sql`
    SELECT COALESCE(SUM(GREATEST(0, amount_mu - refunded_mu)), 0) AS net_paid
    FROM payments
    WHERE organization_id = ${organizationId}
      AND invoice_id = ${invoiceId}
      AND direction = 'inbound'
      AND status = 'succeeded'
  `);
  const cnRes = await tx.execute(sql`
    SELECT COALESCE(SUM(amount_mu), 0) AS applied_credits
    FROM credit_notes
    WHERE organization_id = ${organizationId}
      AND invoice_id = ${invoiceId}
      AND status = 'applied'
  `);

  const paymentNetMu = Number(
    (payRes.rows[0] as { net_paid?: number | string } | undefined)?.net_paid ?? 0
  );
  const creditAppliedMu = Number(
    (cnRes.rows[0] as { applied_credits?: number | string } | undefined)?.applied_credits ?? 0
  );

  return {
    paymentNetMu,
    creditAppliedMu,
    totalSettledMu: paymentNetMu + creditAppliedMu,
  };
}

export interface RecomputeSettlementResult {
  invoice: typeof schema.invoices.$inferSelect;
  paymentNetMu: number;
  creditAppliedMu: number;
  totalSettledMu: number;
  balanceDueMu: number;
  transitionedToPaid: boolean;
}

/**
 * Locks invoice FOR UPDATE, sums succeeded inbound payments (amountMu - refundedMu)
 * plus applied credit notes, updates amountPaidMu & balanceDueMu, and flips to Paid
 * ONLY when balance === 0. Never modifies voided or Cancelled invoices.
 */
export async function recomputeInvoiceSettlement(
  tx: DbOrTx,
  organizationId: string,
  invoiceId: string
): Promise<RecomputeSettlementResult | null> {
  const [inv] = await tx
    .select()
    .from(schema.invoices)
    .where(
      and(
        eq(schema.invoices.organizationId, organizationId),
        eq(schema.invoices.id, invoiceId)
      )
    )
    .for('update')
    .limit(1);

  if (!inv) return null;

  // Never mutate voided or Cancelled invoices
  if (inv.voidedAt || inv.status === 'Cancelled') {
    const settled = await sumInvoiceSettledAmounts(tx, organizationId, invoiceId);
    return {
      invoice: inv,
      ...settled,
      balanceDueMu: 0,
      transitionedToPaid: false,
    };
  }

  await ensureLegacyPaymentBackfill(tx, inv);

  const { paymentNetMu, creditAppliedMu, totalSettledMu } = await sumInvoiceSettledAmounts(
    tx,
    organizationId,
    invoiceId
  );

  const netPayableMu = computeNetPayableMu(inv.grandTotalMu, inv.withholdingRateBps);
  const balanceDueMu = Math.max(0, netPayableMu - totalSettledMu);
  let nextStatus = inv.status;
  if (balanceDueMu === 0 && (netPayableMu > 0 || inv.grandTotalMu > 0 || totalSettledMu > 0)) {
    nextStatus = 'Paid';
  } else if (inv.status === 'Paid' && balanceDueMu > 0) {
    nextStatus = 'Sent';
  }

  const [updated] = await tx
    .update(schema.invoices)
    .set({
      amountPaidMu: totalSettledMu,
      balanceDueMu,
      status: nextStatus,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(schema.invoices.organizationId, organizationId),
        eq(schema.invoices.id, invoiceId)
      )
    )
    .returning();

  return {
    invoice: updated,
    paymentNetMu,
    creditAppliedMu,
    totalSettledMu,
    balanceDueMu,
    transitionedToPaid: inv.status !== 'Paid' && nextStatus === 'Paid',
  };
}

export async function computeNextCreditNoteNumber(
  tx: DbOrTx,
  organizationId: string
): Promise<string> {
  const res = await tx.execute(sql`
    SELECT COALESCE(
      MAX(CAST(substring(credit_note_number FROM '(?i)^CN-([0-9]{1,15})$') AS BIGINT)),
      0
    ) AS max_num
    FROM credit_notes
    WHERE organization_id = ${organizationId}
  `);
  const maxNum = Number(
    (res.rows[0] as { max_num?: number | string } | undefined)?.max_num ?? 0
  );
  return `CN-${String(maxNum + 1).padStart(4, '0')}`;
}

export type AgingBucketKey = 'current' | '1-30' | '31-60' | '61-90' | '90+';

export function computeAgingBucket(
  dueDateIso: string | null | undefined,
  todayIso: string
): AgingBucketKey {
  if (!dueDateIso) return 'current';
  const dueMs = Date.parse(`${dueDateIso}T00:00:00.000Z`);
  const todayMs = Date.parse(`${todayIso}T00:00:00.000Z`);
  if (!Number.isFinite(dueMs) || !Number.isFinite(todayMs) || dueMs >= todayMs) {
    return 'current';
  }
  const daysOverdue = Math.floor((todayMs - dueMs) / 86_400_000);
  if (daysOverdue <= 0) return 'current';
  if (daysOverdue <= 30) return '1-30';
  if (daysOverdue <= 60) return '31-60';
  if (daysOverdue <= 90) return '61-90';
  return '90+';
}
