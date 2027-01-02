import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { stripSensitiveTaxIds } from '../../../../../../lib/adapters/llmExtractionProvider';
import { writeAuditLog } from '../../../../../../lib/server/audit';
import {
  buildDeterministicPreview,
  enforceDailyLlmQuota,
  extractAndComputeDraft,
} from '../../../../../../lib/server/autopilotExtractor';
import { getDb } from '../../../../../../lib/server/db';
import * as schema from '../../../../../../lib/server/db/schema';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseJsonBody,
  parseUuidParam,
} from '../../../../../../lib/server/http';
import { resolveEffectiveTaxRatePercent } from '../../../../../../lib/server/money';
import { assertPermission } from '../../../../../../lib/server/permissions';
import { enforceRateLimit } from '../../../../../../lib/server/rateLimit';
import { requireOrgContext } from '../../../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const ChangeOrderSchema = z.object({
  scopeText: z.string().trim().min(5, 'Describe the extra work or scope change.').max(6_000),
  allowDeterministicFallback: z.boolean().optional().default(true),
  supersedeDraftId: z.string().uuid('Invalid supersedeDraftId.').optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'invoice:write_draft');
    if (ctx.effectivePlan !== 'pro' && ctx.effectivePlan !== 'business') {
      throw new ApiError(
        403,
        'plan_required',
        'Change orders require a Pro or Business plan.'
      );
    }
    await enforceRateLimit({
      key: `change-order:${ctx.organization.id}`,
      limit: 10,
      windowSeconds: 60,
      req,
    });

    const { id } = await context.params;
    const invoiceId = parseUuidParam(id);
    const input = await parseJsonBody(req, ChangeOrderSchema, 32_000);
    const db = getDb();

    const [sourceInv] = await db
      .select()
      .from(schema.invoices)
      .where(
        and(
          eq(schema.invoices.organizationId, ctx.organization.id),
          eq(schema.invoices.id, invoiceId)
        )
      )
      .limit(1);

    if (!sourceInv) {
      throw new ApiError(404, 'not_found', 'Source quote or invoice not found.');
    }
    if (sourceInv.voidedAt || sourceInv.status === 'Cancelled') {
      throw new ApiError(
        409,
        'already_voided',
        'Voided or cancelled quotes and invoices cannot be used for change orders.'
      );
    }
    if (sourceInv.issuerSnapshot?.documentType === 'receipt') {
      throw new ApiError(
        400,
        'validation_error',
        'Receipts cannot be used for change orders.'
      );
    }

    const sourceCurrency = sourceInv.currencyCode.trim().toUpperCase() || 'USD';
    const fallbackTaxRate = resolveEffectiveTaxRatePercent(
      sourceInv.taxRateBps,
      sourceInv.taxRatePpm
    );
    const inheritedTaxMode: 'exclusive' | 'inclusive' =
      sourceInv.taxMode === 'inclusive' ? 'inclusive' : 'exclusive';
    const inheritedWithholdingBps = sourceInv.withholdingRateBps ?? 0;
    const inheritedReverseCharge = Boolean(sourceInv.issuerSnapshot?.reverseCharge);
    const inheritedSmallBusinessExempt = Boolean(
      sourceInv.issuerSnapshot?.smallBusinessExempt
    );
    const inheritedSecondaryTaxRate =
      typeof sourceInv.issuerSnapshot?.secondaryTaxRate === 'number' &&
      Number.isFinite(sourceInv.issuerSnapshot.secondaryTaxRate)
        ? sourceInv.issuerSnapshot.secondaryTaxRate
        : 0;
    const inheritedSecondaryTaxLabel =
      sourceInv.issuerSnapshot?.secondaryTaxLabel?.trim() || undefined;
    const inheritedRatePpm = sourceInv.taxRatePpm ?? sourceInv.taxRateBps * 100;

    const inheritedTaxOptions = {
      taxMode: inheritedTaxMode,
      secondaryTaxRate: inheritedSecondaryTaxRate,
      secondaryTaxLabel: inheritedSecondaryTaxLabel,
      reverseCharge: inheritedReverseCharge,
      smallBusinessExempt: inheritedSmallBusinessExempt,
      withholdingRateBps: inheritedWithholdingBps,
      ratePpm: inheritedRatePpm,
    };

    await enforceDailyLlmQuota({
      organizationId: ctx.organization.id,
      effectivePlan: ctx.effectivePlan,
      subscriptionStatus: ctx.organization.subscriptionStatus,
      req,
    });
    const rawPreview = await extractAndComputeDraft({
      rawText: input.scopeText,
      subject: `Change Order for ${sourceInv.invoiceNumber}`,
      isChangeOrder: true,
      fallbackCurrency: sourceCurrency,
      fallbackTaxRate,
      allowDeterministicFallback: input.allowDeterministicFallback,
      ...inheritedTaxOptions,
    });
    const needsRebuild =
      rawPreview.currencyCode !== sourceCurrency ||
      rawPreview.extracted.taxRatePercent !== null ||
      rawPreview.taxRatePercent !== fallbackTaxRate ||
      rawPreview.taxMode !== inheritedTaxMode;
    const preview = needsRebuild
      ? buildDeterministicPreview(
          {
            ...rawPreview.extracted,
            currencyCode: sourceCurrency,
            taxRatePercent: null,
          },
          {
            extractionMode: rawPreview.extractionMode,
            modelName: rawPreview.modelName,
            fallbackCurrency: sourceCurrency,
            fallbackTaxRate,
            ...inheritedTaxOptions,
          }
        )
      : rawPreview;

    // Preserve original quote's client snapshot, currency & tax configuration so scope text cannot alter them
    const mergedExtracted = {
      ...preview.extracted,
      currencyCode: sourceCurrency,
      taxRatePercent: fallbackTaxRate,
      clientName: sourceInv.clientSnapshot?.name || preview.extracted.clientName || null,
      clientEmail: sourceInv.clientSnapshot?.email || preview.extracted.clientEmail || null,
      clientCompany: sourceInv.clientSnapshot?.company || preview.extracted.clientCompany || null,
      poNumber: preview.extracted.poNumber || sourceInv.poNumber || null,
      isChangeOrder: true,
      authorUserId: ctx.user.id,
    };

    const now = new Date();
    const draft = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(schema.inboundDrafts)
        .values({
          organizationId: ctx.organization.id,
          sourceChannel: 'change_order',
          sourceInvoiceId: sourceInv.id,
          fromAddress: ctx.user.email,
          subject: `Change Order — ${sourceInv.invoiceNumber}`,
          senderAuthStatus: 'pass',
          rawSanitizedText: stripSensitiveTaxIds(input.scopeText),
          extractedJson: mergedExtracted as unknown as Record<string, unknown>,
          computedPreviewJson: {
            extractionMode: preview.extractionMode,
            modelName: preview.modelName,
            currencyCode: preview.currencyCode,
            taxRatePercent: preview.taxRatePercent,
            taxRatePpm: inheritedRatePpm,
            taxMode: preview.taxMode,
            secondaryTaxRate: preview.secondaryTaxRate,
            ...(preview.secondaryTaxLabel
              ? { secondaryTaxLabel: preview.secondaryTaxLabel }
              : {}),
            reverseCharge: preview.reverseCharge,
            smallBusinessExempt: preview.smallBusinessExempt,
            withholdingRateBps: preview.withholdingRateBps,
            lineItems: preview.lineItems,
            subtotalMu: preview.subtotalMu,
            taxableSubtotalMu: preview.taxableSubtotalMu,
            taxTotalMu: preview.taxTotalMu,
            secondaryTaxTotalMu: preview.secondaryTaxTotalMu,
            grandTotalMu: preview.grandTotalMu,
            withholdingTaxTotalMu: preview.withholdingTaxTotalMu,
            netPayableMu: preview.netPayableMu,
            statedTotalMu: preview.statedTotalMu,
          },
          statedVsComputedMismatch: preview.statedVsComputedMismatch,
          confidenceBps: preview.confidenceBps,
          reviewStatus: 'pending',
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      if (input.supersedeDraftId && input.supersedeDraftId !== created.id) {
        const [superseded] = await tx
          .update(schema.inboundDrafts)
          .set({ reviewStatus: 'rejected', updatedAt: now })
          .where(
            and(
              eq(schema.inboundDrafts.organizationId, ctx.organization.id),
              eq(schema.inboundDrafts.id, input.supersedeDraftId),
              eq(schema.inboundDrafts.sourceChannel, 'change_order'),
              eq(schema.inboundDrafts.sourceInvoiceId, sourceInv.id),
              eq(schema.inboundDrafts.reviewStatus, 'pending')
            )
          )
          .returning({ id: schema.inboundDrafts.id });

        if (superseded) {
          await writeAuditLog(
            {
              organizationId: ctx.organization.id,
              actorUserId: ctx.user.id,
              actorType: 'user',
              actorRole: ctx.role,
              action: 'autopilot.change_order_superseded',
              entityType: 'inbound_draft',
              entityId: superseded.id,
              diff: {
                supersededByDraftId: created.id,
                sourceInvoiceId: sourceInv.id,
              },
              req,
            },
            tx
          );
        }
      }

      const auditRow = await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: 'autopilot.change_order_drafted',
          entityType: 'inbound_draft',
          entityId: created.id,
          diff: {
            sourceInvoiceId: sourceInv.id,
            sourceInvoiceNumber: sourceInv.invoiceNumber,
            grandTotalMu: preview.grandTotalMu,
          },
          req,
        },
        tx
      );

      await tx.insert(schema.agentActions).values({
        organizationId: ctx.organization.id,
        actionType: 'autopilot.change_order_drafted',
        entityType: 'inbound_draft',
        entityId: created.id,
        trustMode: 'copilot',
        confidenceBps: preview.confidenceBps,
        reasoning: `Drafted Change Order linked to ${sourceInv.invoiceNumber} awaiting 1-tap approval.`,
        evidenceRefsJson: { sourceInvoiceId: sourceInv.id },
        auditLogId: auditRow.id,
        status: 'executed',
        createdAt: now,
      });

      return created;
    });

    return jsonNoStore({ draft, preview }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
