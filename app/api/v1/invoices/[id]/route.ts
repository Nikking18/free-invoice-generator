import { eq, isNull } from 'drizzle-orm';
import { writeAuditLog } from '../../../../../lib/server/audit';
import { getDb } from '../../../../../lib/server/db';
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
import { assertPermission } from '../../../../../lib/server/permissions';
import { InvoicePatchSchema, InvoiceWriteSchema } from '../../../../../lib/server/schemas';
import { encodeInvoiceWrite, serializeInvoice } from '../../../../../lib/server/serializers';
import { requireOrgContext } from '../../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(req: Request, context: RouteContext) {
  try {
    const ctx = await requireOrgContext(req);
    const { id } = await context.params;
    const validId = parseUuidParam(id);

    const record = await ctx.scoped.getInvoiceWithItems(validId);
    if (!record) {
      throw new ApiError(404, 'not_found', 'Invoice not found.');
    }

    return jsonNoStore({
      invoice: serializeInvoice(record.invoice, record.lineItems),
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

      const validatedState = validateInvoiceStatusAndPayment({
        currentStatus: existing.invoice.status,
        requestedStatus: input.status,
        grandTotalMu: encoded.invoiceValues.grandTotalMu ?? 0,
        currentAmountPaidMu: existing.invoice.amountPaidMu,
        requestedAmountPaidMu: toMinorUnits(
          input.amountPaid,
          encoded.invoiceValues.currencyCode || existing.invoice.currencyCode.trim() || 'USD'
        ),
      });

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

      const [updatedInv] = await tx
        .update(schema.invoices)
        .set({
          ...encoded.invoiceValues,
          status: validatedState.status,
          amountPaidMu: validatedState.amountPaidMu,
          balanceDueMu: validatedState.balanceDueMu,
          issuerSnapshot: preservedIssuerSnapshot,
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
            invoiceNumber: updatedInv.invoiceNumber,
            previousStatus: existing.invoice.status,
            nextStatus: updatedInv.status,
            previousGrandTotalMu: existing.invoice.grandTotalMu,
            nextGrandTotalMu: updatedInv.grandTotalMu,
            previousAmountPaidMu: existing.invoice.amountPaidMu,
            nextAmountPaidMu: updatedInv.amountPaidMu,
          },
          req,
        },
        tx
      );

      return { invoice: updatedInv, lineItems: newLines };
    });

    return jsonNoStore({
      invoice: serializeInvoice(updated.invoice, updated.lineItems),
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

      const currencyCode = existing.currencyCode.trim() || 'USD';
      const validatedState = validateInvoiceStatusAndPayment({
        currentStatus: existing.status,
        requestedStatus: input.status,
        grandTotalMu: existing.grandTotalMu,
        currentAmountPaidMu: existing.amountPaidMu,
        requestedAmountPaidMu:
          input.amountPaid !== undefined
            ? toMinorUnits(input.amountPaid, currencyCode)
            : undefined,
      });
      const nextStatus = validatedState.status;
      const nextAmountPaidMu = validatedState.amountPaidMu;
      const nextBalanceDueMu = validatedState.balanceDueMu;

      const [row] = await tx
        .update(schema.invoices)
        .set({
          status: nextStatus,
          amountPaidMu: nextAmountPaidMu,
          balanceDueMu: nextBalanceDueMu,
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

      if (!row) {
        throw new ApiError(409, 'already_voided', 'This invoice can no longer be edited.');
      }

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

    return jsonNoStore({
      invoice: serializeInvoice(result.invoice, result.lineItems),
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

    await db.transaction(async (tx) => {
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
    });

    return jsonNoStore({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
