import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { stripSensitiveTaxIds } from '../../../../../lib/adapters/llmExtractionProvider';
import { writeAuditLog } from '../../../../../lib/server/audit';
import {
  enforceDailyLlmQuota,
  extractAndComputeDraft,
} from '../../../../../lib/server/autopilotExtractor';
import { getDb } from '../../../../../lib/server/db';
import * as schema from '../../../../../lib/server/db/schema';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseJsonBody,
} from '../../../../../lib/server/http';
import { assertPermission } from '../../../../../lib/server/permissions';
import { enforceRateLimit } from '../../../../../lib/server/rateLimit';
import { requireOrgContext } from '../../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const CreatePasteDraftSchema = z.object({
  rawText: z.string().trim().min(5, 'Paste an email or job notes to draft an invoice.').max(12_000),
  subject: z.string().trim().max(200).optional().default(''),
  allowDeterministicFallback: z.boolean().optional().default(true),
});

export async function GET(req: Request) {
  try {
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'invoice:read');
    if (ctx.effectivePlan !== 'pro' && ctx.effectivePlan !== 'business') {
      throw new ApiError(
        403,
        'plan_required',
        'Autopilot features require a Pro or Business plan.'
      );
    }
    await enforceRateLimit({
      key: `autopilot-drafts-get:${ctx.organization.id}`,
      limit: 60,
      windowSeconds: 60,
      req,
    });
    const db = getDb();

    const rows = await db
      .select()
      .from(schema.inboundDrafts)
      .where(eq(schema.inboundDrafts.organizationId, ctx.organization.id))
      .orderBy(desc(schema.inboundDrafts.createdAt))
      .limit(50);

    return jsonNoStore({ drafts: rows });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'invoice:write_draft');
    if (ctx.effectivePlan !== 'pro' && ctx.effectivePlan !== 'business') {
      throw new ApiError(
        403,
        'plan_required',
        'Autopilot features require a Pro or Business plan.'
      );
    }
    await enforceRateLimit({
      key: `autopilot-draft:${ctx.organization.id}`,
      limit: 10,
      windowSeconds: 60,
      req,
    });

    const input = await parseJsonBody(req, CreatePasteDraftSchema, 20_000);
    const profile = await ctx.scoped.getDefaultProfile();
    await enforceDailyLlmQuota({
      organizationId: ctx.organization.id,
      effectivePlan: ctx.effectivePlan,
      subscriptionStatus: ctx.organization.subscriptionStatus,
      req,
    });
    const preview = await extractAndComputeDraft({
      rawText: input.rawText,
      subject: input.subject || undefined,
      fallbackCurrency: profile?.defaultCurrency?.trim() || 'USD',
      fallbackTaxRate: profile ? profile.defaultTaxRateBps / 100 : 0,
      allowDeterministicFallback: input.allowDeterministicFallback,
    });

    const db = getDb();
    const now = new Date();
    const created = await db.transaction(async (tx) => {
      const [draft] = await tx
        .insert(schema.inboundDrafts)
        .values({
          organizationId: ctx.organization.id,
          sourceChannel: 'paste',
          fromAddress: ctx.user.email,
          subject: input.subject || preview.extracted.poNumber || 'Pasted invoice draft',
          senderAuthStatus: 'pass',
          rawSanitizedText: stripSensitiveTaxIds(input.rawText).slice(0, 12_000),
          extractedJson: preview.extracted as unknown as Record<string, unknown>,
          computedPreviewJson: {
            extractionMode: preview.extractionMode,
            modelName: preview.modelName,
            currencyCode: preview.currencyCode,
            taxRatePercent: preview.taxRatePercent,
            lineItems: preview.lineItems,
            subtotalMu: preview.subtotalMu,
            taxTotalMu: preview.taxTotalMu,
            grandTotalMu: preview.grandTotalMu,
            statedTotalMu: preview.statedTotalMu,
          },
          statedVsComputedMismatch: preview.statedVsComputedMismatch,
          confidenceBps: preview.confidenceBps,
          reviewStatus: 'pending',
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      const auditRow = await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: 'autopilot.draft_created',
          entityType: 'inbound_draft',
          entityId: draft.id,
          diff: {
            sourceChannel: 'paste',
            extractionMode: preview.extractionMode,
            grandTotalMu: preview.grandTotalMu,
            statedVsComputedMismatch: preview.statedVsComputedMismatch,
          },
          req,
        },
        tx
      );

      await tx.insert(schema.agentActions).values({
        organizationId: ctx.organization.id,
        actionType: 'autopilot.draft_created',
        entityType: 'inbound_draft',
        entityId: draft.id,
        trustMode: 'copilot',
        confidenceBps: preview.confidenceBps,
        reasoning:
          preview.extractionMode === 'llm'
            ? `Extracted draft via ${preview.modelName} and recomputed totals deterministically.`
            : 'Extracted draft via deterministic Smart Paste fallback (AI key not configured).',
        evidenceRefsJson: { statedVsComputedMismatch: preview.statedVsComputedMismatch },
        auditLogId: auditRow.id,
        status: 'executed',
        createdAt: now,
      });

      return draft;
    });

    return jsonNoStore({ draft: created, preview }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
