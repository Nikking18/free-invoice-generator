import { eq, sql } from 'drizzle-orm';
import { getBillingProvider } from '../../../../lib/billing/dodo';
import {
  getSaveOfferSpec,
  lockSaveOfferAllocation,
  SAVE_OFFER_GLOBAL_CAP,
} from '../../../../lib/billing/retention';
import { writeAuditLog } from '../../../../lib/server/audit';
import { getDb } from '../../../../lib/server/db';
import * as schema from '../../../../lib/server/db/schema';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
} from '../../../../lib/server/http';
import { assertPermission } from '../../../../lib/server/permissions';
import { enforceRateLimit } from '../../../../lib/server/rateLimit';
import { requireOrgContext } from '../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Claims the first-10-customers retention discount (50% off 3 months on Monthly,
 * 25% off next renewal on Annual), replacing EARLY25 so discounts never stack.
 */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'billing:manage');
    await enforceRateLimit({
      key: `billing-save:${ctx.user.id}`,
      limit: 10,
      windowSeconds: 300,
      req,
    });

    const subscriptionId = ctx.organization.billingSubscriptionId;
    if (!subscriptionId || ctx.organization.subscriptionStatus === 'canceled') {
      throw new ApiError(400, 'no_active_subscription', 'No active paid subscription found.');
    }

    if (ctx.organization.subscriptionStatus === 'past_due') {
      throw new ApiError(
        409,
        'conflict',
        'Please update your payment method before claiming a retention discount.',
        { reason: 'subscription_past_due' }
      );
    }

    const isInFreeTrial =
      ctx.organization.subscriptionStatus === 'trialing' ||
      (ctx.organization.trialEndsAt !== null &&
        ctx.organization.trialEndsAt.getTime() > Date.now());
    if (isInFreeTrial) {
      throw new ApiError(
        409,
        'save_offer_trial_only',
        'This retention offer is reserved for paid subscriptions after your free trial ends. Cancel anytime before Day 7 to pay $0.'
      );
    }

    const provider = getBillingProvider();
    if (!provider.isConfigured()) {
      throw new ApiError(503, 'billing_unavailable', 'Billing service is currently unavailable.');
    }

    const spec = getSaveOfferSpec(ctx.organization.billingInterval);
    const db = getDb();

    const result = await db.transaction(async (tx) => {
      await lockSaveOfferAllocation(tx);

      const [existingClaim] = await tx
        .select({ id: schema.billingSaveOffers.id })
        .from(schema.billingSaveOffers)
        .where(eq(schema.billingSaveOffers.organizationId, ctx.organization.id))
        .limit(1);

      if (existingClaim) {
        throw new ApiError(
          409,
          'save_offer_already_claimed',
          'This workspace has already claimed the retention discount.'
        );
      }

      const [countRes] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(schema.billingSaveOffers);
      const totalClaimed = Number(countRes?.count ?? 0);

      if (totalClaimed >= SAVE_OFFER_GLOBAL_CAP) {
        throw new ApiError(
          409,
          'save_offer_exhausted',
          'All 10 retention discount spots have been claimed.'
        );
      }

      // Apply discount inside Dodo first (replaces EARLY25; rolls back DB spot on failure).
      await provider.applySubscriptionDiscount({
        subscriptionId,
        discountCode: spec.code,
      });

      // If the user had already scheduled cancellation, resume their plan automatically.
      if (ctx.organization.cancelAtPeriodEnd) {
        await provider.cancelSubscriptionAtPeriodEnd({
          subscriptionId,
          cancelAtPeriodEnd: false,
        });
      }

      const now = new Date();
      await tx.insert(schema.billingSaveOffers).values({
        organizationId: ctx.organization.id,
        userId: ctx.user.id,
        subscriptionId,
        code: spec.code,
        discountPercent: spec.discountPercent,
        cycles: spec.cycles,
        claimedAt: now,
      });

      await tx
        .update(schema.organization)
        .set({
          cancelAtPeriodEnd: false,
          saveOfferClaimedAt: now,
          saveOfferCode: spec.code,
          updatedAt: now,
        })
        .where(eq(schema.organization.id, ctx.organization.id));

      await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: 'billing.save_offer_claimed',
          entityType: 'organization',
          entityId: ctx.organization.id,
          diff: {
            code: spec.code,
            discountPercent: spec.discountPercent,
            cycles: spec.cycles,
          },
          req,
        },
        tx
      );

      return {
        spotsRemaining: Math.max(0, SAVE_OFFER_GLOBAL_CAP - (totalClaimed + 1)),
      };
    });

    return jsonNoStore({
      ok: true,
      code: spec.code,
      discountPercent: spec.discountPercent,
      cycles: spec.cycles,
      label: spec.label,
      spotsRemaining: result.spotsRemaining,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
