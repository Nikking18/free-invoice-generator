import { eq } from 'drizzle-orm';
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
import { toMinorUnits } from '../../../../../lib/server/money';
import { InvoicePatchSchema, InvoiceWriteSchema } from '../../../../../lib/server/schemas';
import { encodeInvoiceWrite, serializeInvoice } from '../../../../../lib/server/serializers';
import { assertOrgRole, requireOrgContext } from '../../../../../lib/server/session';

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
    assertOrgRole(ctx, ['owner', 'admin', 'member']);

    const { id } = await context.params;
    const validId = parseUuidParam(id);
    const input = await parseJsonBody(req, InvoiceWriteSchema, 512_000);
    const db = getDb();

    const updated = await db.transaction(async (tx) => {
      const scoped = withOrgScope(ctx.organization.id, tx);
      const existing = await scoped.getInvoiceWithItems(validId);
      if (!existing) {
        throw new ApiError(404, 'not_found', 'Invoice not found.');
      }

      const verifiedClientId = await scoped.assertClientBelongsToOrg(input.clientId);
      const defaultProfile = await scoped.getDefaultProfile();
      const encoded = encodeInvoiceWrite(input, {
        defaultProfile,
        verifiedClientId,
      });

      const [updatedInv] = await tx
        .update(schema.invoices)
        .set({
          ...encoded.invoiceValues,
          cachedPdfStorageKey: null,
          pdfContentHash: null,
          updatedAt: new Date(),
        })
        .where(scoped.whereOrg(schema.invoices, eq(schema.invoices.id, validId)))
        .returning();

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
    assertOrgRole(ctx, ['owner', 'admin', 'member']);

    const { id } = await context.params;
    const validId = parseUuidParam(id);
    const input = await parseJsonBody(req, InvoicePatchSchema, 32_000);
    const db = getDb();

    const record = await ctx.scoped.getInvoiceWithItems(validId);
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

    const touchesPaymentState =
      input.amountPaid !== undefined ||
      input.status === 'Paid' ||
      existing.status === 'Paid' ||
      input.status === 'Cancelled';
    if (touchesPaymentState) {
      assertOrgRole(ctx, ['owner', 'admin']);
    }

    const currencyCode = existing.currencyCode.trim() || 'USD';
    let nextStatus = input.status ?? existing.status;

    let nextAmountPaidMu = existing.amountPaidMu;
    if (nextStatus === 'Paid' && input.amountPaid === undefined) {
      nextAmountPaidMu = existing.grandTotalMu;
    } else if (input.amountPaid !== undefined) {
      nextAmountPaidMu = toMinorUnits(input.amountPaid, currencyCode);
    }

    // Auto-flip to Paid when recorded payments cover the invoice total (non-Cancelled).
    if (
      nextStatus !== 'Cancelled' &&
      existing.grandTotalMu > 0 &&
      nextAmountPaidMu >= existing.grandTotalMu
    ) {
      nextStatus = 'Paid';
    }

    const nextBalanceDueMu =
      nextStatus === 'Paid'
        ? 0
        : Math.max(0, existing.grandTotalMu - nextAmountPaidMu);

    const updatedInv = await db.transaction(async (tx) => {
      const scoped = withOrgScope(ctx.organization.id, tx);
      const [row] = await tx
        .update(schema.invoices)
        .set({
          status: nextStatus,
          amountPaidMu: nextAmountPaidMu,
          balanceDueMu: nextBalanceDueMu,
          updatedAt: new Date(),
        })
        .where(scoped.whereOrg(schema.invoices, eq(schema.invoices.id, validId)))
        .returning();

      if (!row) {
        throw new ApiError(404, 'not_found', 'Invoice not found.');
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

      return row;
    });

    return jsonNoStore({
      invoice: serializeInvoice(updatedInv, record.lineItems),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request, context: RouteContext) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertOrgRole(ctx, ['owner', 'admin', 'member']);

    const { id } = await context.params;
    const validId = parseUuidParam(id);
    const db = getDb();

    await db.transaction(async (tx) => {
      const scoped = withOrgScope(ctx.organization.id, tx);
      const existing = await scoped.getInvoiceWithItems(validId);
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
        .where(scoped.whereOrg(schema.invoices, eq(schema.invoices.id, validId)))
        .returning({ id: schema.invoices.id });

      if (deleted.length === 0) {
        throw new ApiError(404, 'not_found', 'Invoice not found.');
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
