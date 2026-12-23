import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { getBillingProvider } from '../../../../lib/billing/dodo';
import { writeAuditLog } from '../../../../lib/server/audit';
import { getDb } from '../../../../lib/server/db';
import * as schema from '../../../../lib/server/db/schema';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseJsonBody,
} from '../../../../lib/server/http';
import { assertPermission } from '../../../../lib/server/permissions';
import { enforceRateLimit } from '../../../../lib/server/rateLimit';
import { requireOrgContext } from '../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CancelRequestSchema = z.object({
  action: z.enum(['cancel', 'resume']).default('cancel'),
  feedback: z.string().trim().max(64).optional(),
  comment: z.string().trim().max(500).optional(),
});

/**
 * Cancels renewal at the end of the current paid period or 7-day trial (no self-serve refund),
 * or resumes a subscription previously scheduled to cancel.
 */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'billing:manage');
    await enforceRateLimit({
      key: `billing:${ctx.user.id}`,
      limit: 20,
      windowSeconds: 300,
      req,
    });

    const input = await parseJsonBody(req, CancelRequestSchema, 8_000);
    const subscriptionId = ctx.organization.billingSubscriptionId;
    if (!subscriptionId || ctx.organization.subscriptionStatus === 'canceled') {
      throw new ApiError(400, 'no_active_subscription', 'No active subscription found to update.');
    }

    const provider = getBillingProvider();
    if (!provider.isConfigured()) {
      throw new ApiError(503, 'billing_unavailable', 'Billing service is currently unavailable.');
    }

    const cancelAtPeriodEnd = input.action === 'cancel';
    const snapshot = await provider.cancelSubscriptionAtPeriodEnd({
      subscriptionId,
      cancelAtPeriodEnd,
      feedback: input.feedback,
      comment: input.comment,
    });

    const db = getDb();
    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(schema.organization)
        .set({
          cancelAtPeriodEnd: snapshot.cancelAtPeriodEnd,
          currentPeriodEnd: snapshot.currentPeriodEnd ?? ctx.organization.currentPeriodEnd,
          updatedAt: new Date(),
        })
        .where(eq(schema.organization.id, ctx.organization.id))
        .returning({
          plan: schema.organization.plan,
          subscriptionStatus: schema.organization.subscriptionStatus,
          cancelAtPeriodEnd: schema.organization.cancelAtPeriodEnd,
          currentPeriodEnd: schema.organization.currentPeriodEnd,
        });

      await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: input.action === 'cancel' ? 'billing.cancel_scheduled' : 'billing.resumed',
          entityType: 'organization',
          entityId: ctx.organization.id,
          diff: {
            cancelAtPeriodEnd: row?.cancelAtPeriodEnd ?? cancelAtPeriodEnd,
            feedback: input.feedback ?? null,
          },
          req,
        },
        tx
      );

      return row;
    });

    return jsonNoStore({
      ok: true,
      action: input.action,
      cancelAtPeriodEnd: updated?.cancelAtPeriodEnd ?? cancelAtPeriodEnd,
      currentPeriodEnd: updated?.currentPeriodEnd?.toISOString() ?? null,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
