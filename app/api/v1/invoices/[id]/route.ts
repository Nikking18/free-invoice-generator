import { randomUUID } from 'node:crypto';
import { and, asc, count, eq, isNull } from 'drizzle-orm';
import { getLatestInvoiceApprovals } from '../../../../../lib/server/approvals';
import { writeAuditLog } from '../../../../../lib/server/audit';
import { getDb, type DbOrTx } from '../../../../../lib/server/db';
import { withOrgScope } from '../../../../../lib/server/db/orgScope';
import * as schema from '../../../../../lib/server/db/schema';
import {
  ApiError,
  assertSameOrigin,
  extractPgErrorCode,
  handleApiError,
  jsonNoStore,
  parseJsonBody,
  parseUuidParam,
} from '../../../../../lib/server/http';
import { validateInvoiceStatusAndPayment } from '../../../../../lib/server/invoiceStatus';
import { toMinorUnits } from '../../../../../lib/server/money';
import {
  computeNetPayableMu,
  recomputeInvoiceSettlement,
  sumInvoiceSettledAmounts,
} from '../../../../../lib/server/payments';
import { assertPermission } from '../../../../../lib/server/permissions';
import { InvoicePatchSchema, InvoiceWriteSchema } from '../../../../../lib/server/schemas';
import { encodeInvoiceWrite, serializeInvoice } from '../../../../../lib/server/serializers';
import { requireOrgContext } from '../../../../../lib/server/session';
import { getObjectStorage } from '../../../../../lib/server/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

function haveLineItemsChanged(
  existingLines: Array<typeof schema.invoiceLineItems.$inferSelect>,
  nextLines: Array<
    Omit<typeof schema.invoiceLineItems.$inferInsert, 'id' | 'invoiceId' | 'organizationId'>
  >
): boolean {
  if (existingLines.length !== nextLines.length) return true;
  for (let i = 0; i < existingLines.length; i += 1) {
    const a = existingLines[i];
    const b = nextLines[i];
    if (
      a.description !== (b.description ?? '') ||
      a.quantityMilli !== (b.quantityMilli ?? 1000) ||
      a.unitType !== (b.unitType ?? 'hour') ||
      a.unitPriceMu !== (b.unitPriceMu ?? 0) ||
      a.discountMu !== (b.discountMu ?? 0) ||
      a.taxable !== Boolean(b.taxable)
    ) {
      return true;
    }
  }
  return false;
}

async function hasLedgerRows(
  tx: DbOrTx,
  organizationId: string,
  invoiceId: string
): Promise<boolean> {
  const [payRow] = await tx
    .select({ total: count() })
    .from(schema.payments)
    .where(
      and(
        eq(schema.payments.organizationId, organizationId),
        eq(schema.payments.invoiceId, invoiceId)
      )
    );
  if (Number(payRow?.total ?? 0) > 0) return true;

  const [cnRow] = await tx
    .select({ total: count() })
    .from(schema.creditNotes)
    .where(
      and(
        eq(schema.creditNotes.organizationId, organizationId),
        eq(schema.creditNotes.invoiceId, invoiceId)
      )
    );
  return Number(cnRow?.total ?? 0) > 0;
}

export async function GET(req: Request, context: RouteContext) {
  try {
    const ctx = await requireOrgContext(req);
    const { id } = await context.params;
    const validId = parseUuidParam(id);

    const record = await ctx.scoped.getInvoiceWithItems(validId);
    if (!record) {
      throw new ApiError(404, 'not_found', 'Invoice not found.');
    }

    const [attachmentRows, approvalsMap] = await Promise.all([
      getDb()
        .select()
        .from(schema.invoiceAttachments)
        .where(
          ctx.scoped.whereOrg(
            schema.invoiceAttachments,
            eq(schema.invoiceAttachments.invoiceId, validId)
          )
        )
        .orderBy(asc(schema.invoiceAttachments.createdAt)),
      getLatestInvoiceApprovals(getDb(), ctx.organization.id, [validId]),
    ]);

    return jsonNoStore({
      invoice: serializeInvoice(
        record.invoice,
        record.lineItems,
        attachmentRows,
        approvalsMap.get(validId)
      ),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: Request, context: RouteContext) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'invoice:write_draft');

    const { id } = await context.params;
    const validId = parseUuidParam(id);
    const input = await parseJsonBody(req, InvoiceWriteSchema, 512_000);
    const db = getDb();

    const updated = await db.transaction(async (tx) => {
      const scoped = withOrgScope(ctx.organization.id, tx);
      const existing = await scoped.getInvoiceWithItems(validId, { forUpdate: true });
      if (!existing) {
        throw new ApiError(404, 'not_found', 'Invoice not found.');
      }
      if (existing.invoice.voidedAt) {
        throw new ApiError(
          409,
          'already_voided',
          'Voided invoices cannot be modified. Create a new invoice instead.'
        );
      }

      const existingCurrency = existing.invoice.currencyCode.trim() || 'USD';
      const incomingAmountPaidMu = toMinorUnits(input.amountPaid, input.currencyCode || existingCurrency);
      const touchesPrivilegedState =
        existing.invoice.status === 'Paid' ||
        existing.invoice.status === 'Cancelled' ||
        input.status === 'Paid' ||
        input.status === 'Cancelled' ||
        (existing.invoice.status !== 'Draft' && input.status === 'Draft') ||
        incomingAmountPaidMu !== existing.invoice.amountPaidMu;
      if (touchesPrivilegedState) {
        assertPermission(ctx, 'invoice:privileged_state');
      }

      const verifiedClientId = await scoped.assertClientBelongsToOrg(input.clientId);
      const defaultProfile = await scoped.getDefaultProfile();
      const encoded = encodeInvoiceWrite(input, {
        defaultProfile,
        verifiedClientId,
      });

      const targetCurrency =
        encoded.invoiceValues.currencyCode || existingCurrency;
      const requestedAmountPaidMu = toMinorUnits(input.amountPaid, targetCurrency);
      const nextGrandTotalMu = encoded.invoiceValues.grandTotalMu ?? 0;
      const nextWithholdingBps = encoded.invoiceValues.withholdingRateBps ?? 0;
      const nextNetPayableMu = computeNetPayableMu(nextGrandTotalMu, nextWithholdingBps);
      const ledgerExists = await hasLedgerRows(tx, ctx.organization.id, validId);

      let targetStatus = input.status;
      let targetAmountPaidMu = existing.invoice.amountPaidMu;
      let targetBalanceDueMu = existing.invoice.balanceDueMu;
      let settledBeforeMu = 0;

      if (!ledgerExists) {
        const validatedState = validateInvoiceStatusAndPayment({
          currentStatus: existing.invoice.status,
          requestedStatus: input.status,
          grandTotalMu: nextGrandTotalMu,
          withholdingRateBps: nextWithholdingBps,
          currentAmountPaidMu: existing.invoice.amountPaidMu,
          requestedAmountPaidMu,
        });
        targetStatus = validatedState.status;
        targetAmountPaidMu = validatedState.amountPaidMu;
        targetBalanceDueMu = validatedState.balanceDueMu;
      } else {
        if (
          input.status !== 'Paid' &&
          requestedAmountPaidMu > 0 &&
          requestedAmountPaidMu !== existing.invoice.amountPaidMu
        ) {
          throw new ApiError(
            400,
            'validation_error',
            'Cannot edit amount paid directly when payments or credit notes exist. Use the Payments & Credits drawer instead.'
          );
        }

        const settled = await sumInvoiceSettledAmounts(tx, ctx.organization.id, validId);
        settledBeforeMu = settled.totalSettledMu;

        if (
          input.status === 'Paid' &&
          requestedAmountPaidMu > 0 &&
          requestedAmountPaidMu !== nextNetPayableMu &&
          requestedAmountPaidMu !== settledBeforeMu
        ) {
          throw new ApiError(
            400,
            'validation_error',
            'Cannot set a mismatched amountPaid when payments or credit notes exist. Omit amountPaid to settle the remaining balance via the Payments & Credits ledger.'
          );
        }

        const bypassSettledRejection =
          input.status !== 'Paid' && nextNetPayableMu <= settledBeforeMu;

        const validatedState = validateInvoiceStatusAndPayment({
          currentStatus: existing.invoice.status,
          requestedStatus: input.status,
          grandTotalMu: nextGrandTotalMu,
          withholdingRateBps: nextWithholdingBps,
          currentAmountPaidMu: settledBeforeMu,
          requestedAmountPaidMu: bypassSettledRejection ? 0 : undefined,
        });
        targetStatus = validatedState.status;
        targetAmountPaidMu = settledBeforeMu;
        targetBalanceDueMu = Math.max(0, nextNetPayableMu - settledBeforeMu);
      }

      // Preserve frozen issuer identity fields on already-issued invoices.
      const prevSnap = existing.invoice.issuerSnapshot;
      const nextSnap = encoded.invoiceValues.issuerSnapshot;
      const preservedIssuerSnapshot =
        existing.invoice.status !== 'Draft' && prevSnap
          ? {
              ...nextSnap,
              name: prevSnap.name,
              ownerName: prevSnap.ownerName,
              email: prevSnap.email,
              phone: prevSnap.phone,
              website: prevSnap.website,
              address: prevSnap.address,
              ...('taxId' in prevSnap ? { taxId: prevSnap.taxId ?? '' } : {}),
            }
          : nextSnap;

      const approvalInvalidated =
        existing.invoice.estimateApprovedAt != null &&
        (haveLineItemsChanged(existing.lineItems, encoded.lineItemValues) ||
          (encoded.invoiceValues.grandTotalMu ?? 0) !== existing.invoice.grandTotalMu ||
          (encoded.invoiceValues.taxRateBps ?? 0) !== existing.invoice.taxRateBps ||
          (encoded.invoiceValues.taxRatePpm ?? (encoded.invoiceValues.taxRateBps ?? 0) * 100) !==
            (existing.invoice.taxRatePpm ?? existing.invoice.taxRateBps * 100) ||
          (encoded.invoiceValues.discountType ?? 'flat') !== existing.invoice.discountType ||
          (encoded.invoiceValues.discountValue ?? 0) !== existing.invoice.discountValue ||
          (encoded.invoiceValues.shippingFeeMu ?? 0) !== existing.invoice.shippingFeeMu ||
          (encoded.invoiceValues.withholdingRateBps ?? 0) !==
            (existing.invoice.withholdingRateBps ?? 0) ||
          (encoded.invoiceValues.depositRequiredMu ?? null) !==
            (existing.invoice.depositRequiredMu ?? null) ||
          targetCurrency !== existingCurrency ||
          (encoded.invoiceValues.terms ?? '') !== (existing.invoice.terms ?? '') ||
          (encoded.invoiceValues.notes ?? '') !== (existing.invoice.notes ?? '') ||
          (encoded.invoiceValues.issuerSnapshot?.documentType ?? 'invoice') !==
            (existing.invoice.issuerSnapshot?.documentType ?? 'invoice'));

      const [updatedInv] = await tx
        .update(schema.invoices)
        .set({
          ...encoded.invoiceValues,
          status: targetStatus,
          amountPaidMu: targetAmountPaidMu,
          balanceDueMu: targetBalanceDueMu,
          issuerSnapshot: preservedIssuerSnapshot,
          ...(approvalInvalidated
            ? {
                estimateApprovedAt: null,
                estimateApprovedBy: null,
                estimateSignatureType: null,
                estimateSignatureData: null,
                estimateSignerTitle: null,
                estimateSignerEmail: null,
                estimateSignedIpHash: null,
              }
            : {}),
          cachedPdfStorageKey: null,
          pdfContentHash: null,
          updatedAt: new Date(),
        })
        .where(
          scoped.whereOrg(
            schema.invoices,
            eq(schema.invoices.id, validId),
            isNull(schema.invoices.voidedAt)
          )
        )
        .returning();

      if (!updatedInv) {
        throw new ApiError(409, 'already_voided', 'This invoice can no longer be edited.');
      }

      let finalInv = updatedInv;
      if (ledgerExists) {
        if (input.status === 'Paid' && settledBeforeMu < nextNetPayableMu) {
          await tx.insert(schema.payments).values({
            organizationId: ctx.organization.id,
            direction: 'inbound',
            invoiceId: validId,
            provider: 'manual',
            providerPaymentId: null,
            idempotencyKey: `manual_settle:${validId}:${randomUUID()}`,
            amountMu: nextNetPayableMu - settledBeforeMu,
            refundedMu: 0,
            currencyCode: targetCurrency,
            method: 'other',
            reference: 'Marked Paid',
            status: 'succeeded',
            evidenceType: 'manual_recorded',
            recordedByUserId: ctx.user.id,
            notes: 'Manual settlement recorded via invoice update.',
            paidAt: new Date(),
          });
        }
        const recomputed = await recomputeInvoiceSettlement(tx, ctx.organization.id, validId);
        if (recomputed) {
          finalInv = recomputed.invoice;
        }
      }

      await tx
        .delete(schema.invoiceLineItems)
        .where(
          scoped.whereOrg(
            schema.invoiceLineItems,
            eq(schema.invoiceLineItems.invoiceId, validId)
          )
        );

      let newLines: (typeof schema.invoiceLineItems.$inferSelect)[] = [];
      if (encoded.lineItemValues.length > 0) {
        newLines = await tx
          .insert(schema.invoiceLineItems)
          .values(
            encoded.lineItemValues.map((li) => ({
              ...li,
              invoiceId: validId,
              organizationId: ctx.organization.id,
            }))
          )
          .returning();
      }

      if (approvalInvalidated) {
        await writeAuditLog(
          {
            organizationId: ctx.organization.id,
            actorUserId: ctx.user.id,
            actorType: 'user',
            actorRole: ctx.role,
            action: 'estimate.approval_invalidated',
            entityType: 'invoice',
            entityId: validId,
            diff: {
              invoiceNumber: finalInv.invoiceNumber,
              previousApprovedBy: existing.invoice.estimateApprovedBy ?? null,
              previousApprovedAt: existing.invoice.estimateApprovedAt
                ? existing.invoice.estimateApprovedAt.toISOString()
                : null,
            },
            req,
          },
          tx
        );
      }

      await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: 'invoice.updated',
          entityType: 'invoice',
          entityId: validId,
          diff: {
            invoiceNumber: finalInv.invoiceNumber,
            previousStatus: existing.invoice.status,
            nextStatus: finalInv.status,
            previousGrandTotalMu: existing.invoice.grandTotalMu,
            nextGrandTotalMu: finalInv.grandTotalMu,
            previousAmountPaidMu: existing.invoice.amountPaidMu,
            nextAmountPaidMu: finalInv.amountPaidMu,
          },
          req,
        },
        tx
      );

      return { invoice: finalInv, lineItems: newLines };
    });

    const approvalsMap = await getLatestInvoiceApprovals(
      db,
      ctx.organization.id,
      [validId]
    );

    return jsonNoStore({
      invoice: serializeInvoice(
        updated.invoice,
        updated.lineItems,
        undefined,
        approvalsMap.get(validId)
      ),
    });
  } catch (err) {
    if (extractPgErrorCode(err) === '23505') {
      return handleApiError(
        new ApiError(
          409,
          'conflict',
          'An invoice with this invoice number already exists.'
        )
      );
    }
    return handleApiError(err);
  }
}

export async function PATCH(req: Request, context: RouteContext) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'invoice:write_draft');

    const { id } = await context.params;
    const validId = parseUuidParam(id);
    const input = await parseJsonBody(req, InvoicePatchSchema, 32_000);
    const db = getDb();

    const result = await db.transaction(async (tx) => {
      const scoped = withOrgScope(ctx.organization.id, tx);
      const record = await scoped.getInvoiceWithItems(validId, { forUpdate: true });
      if (!record) {
        throw new ApiError(404, 'not_found', 'Invoice not found.');
      }

      const existing = record.invoice;
      if (existing.voidedAt) {
        throw new ApiError(
          409,
          'already_voided',
          'Voided invoices cannot be modified. Create a new invoice instead.'
        );
      }

      const touchesPrivilegedState =
        input.amountPaid !== undefined ||
        input.status === 'Paid' ||
        existing.status === 'Paid' ||
        input.status === 'Cancelled' ||
        existing.status === 'Cancelled' ||
        (input.status === 'Draft' && existing.status !== 'Draft');
      if (touchesPrivilegedState) {
        assertPermission(ctx, 'invoice:privileged_state');
      }

      const normalizedSnooze =
        input.reminderSnoozedUntil === undefined
          ? undefined
          : input.reminderSnoozedUntil && input.reminderSnoozedUntil.trim()
            ? input.reminderSnoozedUntil.trim()
            : null;

      // Pure reminder snooze update (no status/payment state transition)
      if (
        normalizedSnooze !== undefined &&
        input.status === undefined &&
        input.amountPaid === undefined
      ) {
        const [snoozedRow] = await tx
          .update(schema.invoices)
          .set({
            reminderSnoozedUntil: normalizedSnooze,
            updatedAt: new Date(),
          })
          .where(
            scoped.whereOrg(
              schema.invoices,
              eq(schema.invoices.id, validId),
              isNull(schema.invoices.voidedAt)
            )
          )
          .returning();

        if (!snoozedRow) {
          throw new ApiError(409, 'already_voided', 'This invoice can no longer be edited.');
        }

        await writeAuditLog(
          {
            organizationId: ctx.organization.id,
            actorUserId: ctx.user.id,
            actorType: 'user',
            actorRole: ctx.role,
            action: 'invoice.reminder_snoozed',
            entityType: 'invoice',
            entityId: validId,
            diff: {
              invoiceNumber: existing.invoiceNumber,
              previousSnoozedUntil: existing.reminderSnoozedUntil ?? null,
              nextSnoozedUntil: normalizedSnooze,
              ...(input.reason ? { reason: input.reason } : {}),
            },
            req,
          },
          tx
        );

        return { invoice: snoozedRow, lineItems: record.lineItems };
      }

      const currencyCode = existing.currencyCode.trim() || 'USD';
      const ledgerExists = await hasLedgerRows(tx, ctx.organization.id, validId);
      let row: typeof schema.invoices.$inferSelect | undefined;

      if (!ledgerExists) {
        const validatedState = validateInvoiceStatusAndPayment({
          currentStatus: existing.status,
          requestedStatus: input.status,
          grandTotalMu: existing.grandTotalMu,
          withholdingRateBps: existing.withholdingRateBps,
          currentAmountPaidMu: existing.amountPaidMu,
          requestedAmountPaidMu:
            input.amountPaid !== undefined
              ? toMinorUnits(input.amountPaid, currencyCode)
              : undefined,
        });

        const [updatedRow] = await tx
          .update(schema.invoices)
          .set({
            status: validatedState.status,
            amountPaidMu: validatedState.amountPaidMu,
            balanceDueMu: validatedState.balanceDueMu,
            ...(normalizedSnooze !== undefined
              ? { reminderSnoozedUntil: normalizedSnooze }
              : {}),
            updatedAt: new Date(),
          })
          .where(
            scoped.whereOrg(
              schema.invoices,
              eq(schema.invoices.id, validId),
              isNull(schema.invoices.voidedAt)
            )
          )
          .returning();
        row = updatedRow;
      } else {
        if (input.amountPaid !== undefined && input.status !== 'Paid') {
          throw new ApiError(
            400,
            'validation_error',
            'Cannot edit amount paid directly when payments or credit notes exist. Use the Payments & Credits drawer instead.'
          );
        }

        const netPayableMu = computeNetPayableMu(
          existing.grandTotalMu,
          existing.withholdingRateBps
        );
        const settled = await sumInvoiceSettledAmounts(tx, ctx.organization.id, validId);
        if (input.status === 'Paid' && input.amountPaid !== undefined) {
          const explicitPaidMu = toMinorUnits(input.amountPaid, currencyCode);
          if (explicitPaidMu !== netPayableMu && explicitPaidMu !== settled.totalSettledMu) {
            throw new ApiError(
              400,
              'validation_error',
              'Cannot set a mismatched amountPaid when payments or credit notes exist. Omit amountPaid to settle the remaining balance via the Payments & Credits ledger.'
            );
          }
        }
        const validatedState = validateInvoiceStatusAndPayment({
          currentStatus: existing.status,
          requestedStatus: input.status,
          grandTotalMu: existing.grandTotalMu,
          withholdingRateBps: existing.withholdingRateBps,
          currentAmountPaidMu: settled.totalSettledMu,
          requestedAmountPaidMu: undefined,
        });

        if (input.status === 'Paid' && settled.totalSettledMu < netPayableMu) {
          await tx.insert(schema.payments).values({
            organizationId: ctx.organization.id,
            direction: 'inbound',
            invoiceId: validId,
            provider: 'manual',
            providerPaymentId: null,
            idempotencyKey: `manual_settle:${validId}:${randomUUID()}`,
            amountMu: netPayableMu - settled.totalSettledMu,
            refundedMu: 0,
            currencyCode,
            method: 'other',
            reference: 'Marked Paid',
            status: 'succeeded',
            evidenceType: 'manual_recorded',
            recordedByUserId: ctx.user.id,
            notes: input.reason || 'Manual settlement recorded via status update.',
            paidAt: new Date(),
          });
          const recomputed = await recomputeInvoiceSettlement(tx, ctx.organization.id, validId);
          row = recomputed?.invoice;
          if (row && normalizedSnooze !== undefined) {
            const [snoozedAfterSettle] = await tx
              .update(schema.invoices)
              .set({
                reminderSnoozedUntil: normalizedSnooze,
                updatedAt: new Date(),
              })
              .where(
                scoped.whereOrg(
                  schema.invoices,
                  eq(schema.invoices.id, validId),
                  isNull(schema.invoices.voidedAt)
                )
              )
              .returning();
            row = snoozedAfterSettle ?? row;
          }
        } else {
          const [updatedRow] = await tx
            .update(schema.invoices)
            .set({
              status: validatedState.status,
              amountPaidMu: settled.totalSettledMu,
              balanceDueMu: Math.max(0, netPayableMu - settled.totalSettledMu),
              ...(normalizedSnooze !== undefined
                ? { reminderSnoozedUntil: normalizedSnooze }
                : {}),
              updatedAt: new Date(),
            })
            .where(
              scoped.whereOrg(
                schema.invoices,
                eq(schema.invoices.id, validId),
                isNull(schema.invoices.voidedAt)
              )
            )
            .returning();
          row = updatedRow;
        }
      }

      if (!row) {
        throw new ApiError(409, 'already_voided', 'This invoice can no longer be edited.');
      }

      const nextStatus = row.status;
      const nextAmountPaidMu = row.amountPaidMu;
      const nextBalanceDueMu = row.balanceDueMu;

      await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action:
            nextStatus === 'Paid' && existing.status !== 'Paid'
              ? 'invoice.marked_paid'
              : input.amountPaid !== undefined
                ? 'invoice.payment_updated'
                : 'invoice.status_updated',
          entityType: 'invoice',
          entityId: validId,
          diff: {
            invoiceNumber: existing.invoiceNumber,
            previousStatus: existing.status,
            nextStatus,
            previousAmountPaidMu: existing.amountPaidMu,
            nextAmountPaidMu,
            previousBalanceDueMu: existing.balanceDueMu,
            nextBalanceDueMu,
            ...(input.reason ? { reason: input.reason } : {}),
          },
          req,
        },
        tx
      );

      return { invoice: row, lineItems: record.lineItems };
    });

    const approvalsMap = await getLatestInvoiceApprovals(
      db,
      ctx.organization.id,
      [validId]
    );

    return jsonNoStore({
      invoice: serializeInvoice(
        result.invoice,
        result.lineItems,
        undefined,
        approvalsMap.get(validId)
      ),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request, context: RouteContext) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'invoice:delete_own_draft');

    const { id } = await context.params;
    const validId = parseUuidParam(id);
    const db = getDb();

    const attachmentKeys = await db.transaction(async (tx) => {
      const scoped = withOrgScope(ctx.organization.id, tx);
      const existing = await scoped.getInvoiceWithItems(validId, { forUpdate: true });
      if (!existing) {
        throw new ApiError(404, 'not_found', 'Invoice not found.');
      }

      if (existing.invoice.status !== 'Draft' || existing.invoice.voidedAt) {
        throw new ApiError(
          409,
          'cannot_delete_issued',
          'Only Draft invoices can be permanently deleted. Use Void to cancel an issued invoice while preserving your audit trail.'
        );
      }

      if (
        ctx.role === 'member' &&
        existing.invoice.createdByUserId !== ctx.user.id
      ) {
        throw new ApiError(
          403,
          'forbidden',
          'Members can only delete Draft invoices they created.'
        );
      }

      const attachmentRows = await tx
        .select({ storageKey: schema.invoiceAttachments.storageKey })
        .from(schema.invoiceAttachments)
        .where(
          scoped.whereOrg(
            schema.invoiceAttachments,
            eq(schema.invoiceAttachments.invoiceId, validId)
          )
        );

      const deleted = await tx
        .delete(schema.invoices)
        .where(
          scoped.whereOrg(
            schema.invoices,
            eq(schema.invoices.id, validId),
            eq(schema.invoices.status, 'Draft'),
            isNull(schema.invoices.voidedAt)
          )
        )
        .returning({ id: schema.invoices.id });

      if (deleted.length === 0) {
        throw new ApiError(
          409,
          'cannot_delete_issued',
          'Only Draft invoices can be permanently deleted.'
        );
      }

      await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: 'invoice.draft_deleted',
          entityType: 'invoice',
          entityId: validId,
          diff: {
            invoiceNumber: existing.invoice.invoiceNumber,
            status: existing.invoice.status,
            grandTotalMu: existing.invoice.grandTotalMu,
          },
          req,
        },
        tx
      );

      return attachmentRows.map((r) => r.storageKey);
    });

    if (attachmentKeys.length > 0) {
      const storage = getObjectStorage();
      await Promise.allSettled(
        attachmentKeys.map((key) =>
          storage.delete(key).catch((err) => {
            console.error('[invoices] draft delete attachment cleanup failed:', err);
          })
        )
      );
    }

    return jsonNoStore({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
