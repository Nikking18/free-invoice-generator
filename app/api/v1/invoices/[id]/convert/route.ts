import { and, desc, eq } from 'drizzle-orm';
import { FREE_CLOUD_LIMITS, getEffectivePlan } from '../../../../../../lib/entitlements';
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
  parseUuidParam,
  planLimitError,
} from '../../../../../../lib/server/http';
import {
  computeNetPayableMu,
  computeNextCreditNoteNumber,
  ensureLegacyPaymentBackfill,
  recomputeInvoiceSettlement,
  sumInvoiceSettledAmounts,
} from '../../../../../../lib/server/payments';
import { assertPermission } from '../../../../../../lib/server/permissions';
import { generatePublicToken, serializeInvoice } from '../../../../../../lib/server/serializers';
import { requireOrgContext } from '../../../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(req: Request, context: RouteContext) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'invoice:write_draft');

    const { id } = await context.params;
    const validId = parseUuidParam(id);
    const db = getDb();
    const todayIso = new Date().toISOString().slice(0, 10);

    const result = await db.transaction(async (tx) => {
      const scoped = withOrgScope(ctx.organization.id, tx);
      const lockedOrg = await scoped.lockOrgForUpdate();
      if (!lockedOrg) {
        throw new ApiError(404, 'not_found', 'Workspace not found.');
      }
      const effectivePlan = getEffectivePlan(lockedOrg);

      if (effectivePlan === 'free') {
        const currentCount = await scoped.countInvoices();
        if (currentCount >= FREE_CLOUD_LIMITS.maxInvoices) {
          throw planLimitError('invoices', currentCount, FREE_CLOUD_LIMITS.maxInvoices);
        }
      }

      const sourceRecord = await scoped.getInvoiceWithItems(validId, { forUpdate: true });
      if (!sourceRecord) {
        throw new ApiError(404, 'not_found', 'Quote or estimate not found.');
      }

      const source = sourceRecord.invoice;
      const docType = source.issuerSnapshot?.documentType ?? 'invoice';
      if (docType !== 'quote' && docType !== 'estimate') {
        throw new ApiError(
          400,
          'validation_error',
          'Only quotes or estimates can be converted to an invoice.'
        );
      }

      if (source.voidedAt || source.status === 'Cancelled') {
        throw new ApiError(
          409,
          'already_voided',
          'Voided quotes or estimates cannot be converted to an invoice.'
        );
      }

      const [existingConverted] = await tx
        .select({ id: schema.invoices.id, invoiceNumber: schema.invoices.invoiceNumber })
        .from(schema.invoices)
        .where(
          scoped.whereOrg(schema.invoices, eq(schema.invoices.convertedFromId, source.id))
        )
        .limit(1);

      if (existingConverted) {
        throw new ApiError(
          409,
          'conflict',
          'This quote or estimate has already been converted to an invoice.',
          { convertedInvoiceId: existingConverted.id }
        );
      }

      await ensureLegacyPaymentBackfill(tx, source);
      const sourceSettled = await sumInvoiceSettledAmounts(tx, ctx.organization.id, source.id);
      const sourceNetPayableMu = computeNetPayableMu(
        source.grandTotalMu,
        source.withholdingRateBps
      );
      const depositCashMu = Math.min(sourceNetPayableMu, Math.max(0, sourceSettled.paymentNetMu));
      const creditCarryMu = Math.min(
        Math.max(0, sourceNetPayableMu - depositCashMu),
        Math.max(0, sourceSettled.creditAppliedMu)
      );
      const depositCarriedMu = depositCashMu + creditCarryMu;

      let depositMethod: (typeof schema.payments.$inferSelect)['method'] = 'other';
      if (depositCashMu > 0) {
        const [lastPay] = await tx
          .select({ method: schema.payments.method })
          .from(schema.payments)
          .where(
            and(
              eq(schema.payments.organizationId, ctx.organization.id),
              eq(schema.payments.invoiceId, source.id),
              eq(schema.payments.direction, 'inbound'),
              eq(schema.payments.status, 'succeeded')
            )
          )
          .orderBy(desc(schema.payments.paidAt))
          .limit(1);
        if (lastPay?.method) {
          depositMethod = lastPay.method;
        }
      }

      const nextInvoiceNumber = await scoped.computeNextInvoiceNumber();
      const nextIssuerSnapshot: schema.IssuerSnapshot = {
        name: source.issuerSnapshot?.name ?? '',
        ownerName: source.issuerSnapshot?.ownerName ?? '',
        email: source.issuerSnapshot?.email ?? '',
        phone: source.issuerSnapshot?.phone ?? '',
        website: source.issuerSnapshot?.website ?? '',
        address: source.issuerSnapshot?.address ?? '',
        ...(source.issuerSnapshot?.taxId !== undefined
          ? { taxId: source.issuerSnapshot.taxId }
          : {}),
        ...(source.issuerSnapshot?.serviceDate
          ? { serviceDate: source.issuerSnapshot.serviceDate }
          : {}),
        ...(source.issuerSnapshot?.reverseCharge ? { reverseCharge: true } : {}),
        ...(source.issuerSnapshot?.smallBusinessExempt ? { smallBusinessExempt: true } : {}),
        ...(source.issuerSnapshot?.secondaryTaxLabel
          ? { secondaryTaxLabel: source.issuerSnapshot.secondaryTaxLabel }
          : {}),
        ...(source.issuerSnapshot?.secondaryTaxRate !== undefined
          ? { secondaryTaxRate: source.issuerSnapshot.secondaryTaxRate }
          : {}),
        documentType: 'invoice',
      };

      const [newInvoice] = await tx
        .insert(schema.invoices)
        .values({
          organizationId: ctx.organization.id,
          createdByUserId: ctx.user.id,
          businessProfileId: source.businessProfileId,
          clientId: source.clientId,
          invoiceNumber: nextInvoiceNumber,
          publicToken: generatePublicToken(),
          status: 'Draft',
          issueDate: todayIso,
          dueDate: source.dueDate,
          paymentTerms: source.paymentTerms,
          currencyCode: source.currencyCode,
          currencySymbol: source.currencySymbol,
          templateStyle: source.templateStyle,
          invoiceLanguage: source.invoiceLanguage,
          clientSnapshot: source.clientSnapshot,
          issuerSnapshot: nextIssuerSnapshot,
          projectTitle: source.projectTitle,
          poNumber: source.poNumber,
          discountType: source.discountType,
          discountValue: source.discountValue,
          taxRateBps: source.taxRateBps,
          taxRatePpm: source.taxRatePpm,
          shippingFeeMu: source.shippingFeeMu,
          subtotalMu: source.subtotalMu,
          discountTotalMu: source.discountTotalMu,
          taxableSubtotalMu: source.taxableSubtotalMu,
          taxTotalMu: source.taxTotalMu,
          grandTotalMu: source.grandTotalMu,
          amountPaidMu: 0,
          balanceDueMu: sourceNetPayableMu,
          notes: source.notes,
          paymentInstructions: source.paymentInstructions,
          paymentLink: source.paymentLink,
          terms: source.terms,
          convertedFromId: source.id,
          estimateApprovedAt: source.estimateApprovedAt,
          estimateApprovedBy: source.estimateApprovedBy,
          estimateSignatureType: source.estimateSignatureType,
          estimateSignatureData: source.estimateSignatureData,
          estimateSignerTitle: source.estimateSignerTitle,
          estimateSignerEmail: source.estimateSignerEmail,
          reminderEnabled: source.reminderEnabled,
          taxMode: source.taxMode,
          withholdingRateBps: source.withholdingRateBps,
        })
        .returning();

      let insertedLines: (typeof schema.invoiceLineItems.$inferSelect)[] = [];
      if (sourceRecord.lineItems.length > 0) {
        insertedLines = await tx
          .insert(schema.invoiceLineItems)
          .values(
            sourceRecord.lineItems.map((li) => ({
              invoiceId: newInvoice.id,
              organizationId: ctx.organization.id,
              position: li.position,
              description: li.description,
              quantityMilli: li.quantityMilli,
              unitType: li.unitType,
              unitPriceMu: li.unitPriceMu,
              discountMu: li.discountMu,
              taxable: li.taxable,
            }))
          )
          .returning();
      }

      let finalInvoice = newInvoice;
      if (depositCashMu > 0) {
        await tx.insert(schema.payments).values({
          organizationId: ctx.organization.id,
          direction: 'inbound',
          invoiceId: newInvoice.id,
          provider: 'manual',
          providerPaymentId: null,
          idempotencyKey: `deposit_carryover:${ctx.organization.id}:${source.id}:${newInvoice.id}`,
          amountMu: depositCashMu,
          refundedMu: 0,
          currencyCode: source.currencyCode.trim() || 'USD',
          method: depositMethod,
          reference: `Deposit from ${source.invoiceNumber}`,
          status: 'succeeded',
          evidenceType: 'manual_recorded',
          recordedByUserId: ctx.user.id,
          notes: `Carried over from converted ${docType} ${source.invoiceNumber}.`,
          paidAt: new Date(),
        });
      }
      if (creditCarryMu > 0) {
        const creditNoteNumber = await computeNextCreditNoteNumber(tx, ctx.organization.id);
        await tx.insert(schema.creditNotes).values({
          organizationId: ctx.organization.id,
          invoiceId: newInvoice.id,
          clientId: source.clientId,
          creditNoteNumber,
          reason: `Credit carried over from converted ${docType} ${source.invoiceNumber}.`,
          currencyCode: source.currencyCode.trim() || 'USD',
          amountMu: creditCarryMu,
          status: 'applied',
          appliedAt: new Date(),
          issuedByUserId: ctx.user.id,
        });
      }
      if (depositCashMu > 0 || creditCarryMu > 0) {
        const settled = await recomputeInvoiceSettlement(tx, ctx.organization.id, newInvoice.id);
        if (settled) {
          finalInvoice = settled.invoice;
        }
      }

      await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: 'estimate.converted',
          entityType: 'invoice',
          entityId: finalInvoice.id,
          diff: {
            convertedFromId: source.id,
            sourceNumber: source.invoiceNumber,
            sourceDocumentType: docType,
            invoiceNumber: finalInvoice.invoiceNumber,
            depositCarriedMu,
          },
          req,
        },
        tx
      );

      return {
        invoice: finalInvoice,
        lineItems: insertedLines,
        convertedFromId: source.id,
        depositCarriedMu,
      };
    });

    return jsonNoStore(
      {
        invoice: serializeInvoice(result.invoice, result.lineItems),
        convertedFromId: result.convertedFromId,
        depositCarriedMu: result.depositCarriedMu,
      },
      201
    );
  } catch (err) {
    if (extractPgErrorCode(err) === '23505') {
      return handleApiError(
        new ApiError(409, 'conflict', 'Invoice number conflict during conversion. Please retry.')
      );
    }
    return handleApiError(err);
  }
}
