import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { writeAuditLog } from '../../../../../lib/server/audit';
import { getDb } from '../../../../../lib/server/db';
import * as schema from '../../../../../lib/server/db/schema';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  resolveAppOrigin,
} from '../../../../../lib/server/http';
import { assertPermission } from '../../../../../lib/server/permissions';
import { enforceRateLimit } from '../../../../../lib/server/rateLimit';
import { requireOrgContext } from '../../../../../lib/server/session';
import {
  createConnectAccount,
  createConnectAccountLink,
  fetchConnectAccountStatus,
  isStripeConnectConfigured,
  isStripeConnectPlanEligible,
} from '../../../../../lib/server/stripeConnect';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ConnectActionSchema = z.object({
  action: z.enum(['onboard', 'sync', 'disconnect']).optional().default('onboard'),
});

export async function GET(req: Request) {
  try {
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'profile:write');

    const accountId = ctx.organization.stripeConnectAccountId?.trim() || null;

    return jsonNoStore({
      configured: isStripeConnectConfigured(),
      eligiblePlan: isStripeConnectPlanEligible(ctx.effectivePlan),
      connected: Boolean(accountId),
      accountId,
      chargesEnabled: Boolean(ctx.organization.stripeConnectChargesEnabled),
      payoutsEnabled: Boolean(ctx.organization.stripeConnectPayoutsEnabled),
      detailsSubmitted: Boolean(ctx.organization.stripeConnectDetailsSubmitted),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'billing:manage');

    await enforceRateLimit({
      key: `stripe-connect:${ctx.organization.id}`,
      limit: 20,
      windowSeconds: 60,
      req,
    });

    const rawBody = await req.text();
    let parsedAction: z.infer<typeof ConnectActionSchema>;
    if (!rawBody.trim()) {
      parsedAction = { action: 'onboard' };
    } else {
      let json: unknown;
      try {
        json = JSON.parse(rawBody);
      } catch {
        throw new ApiError(400, 'validation_error', 'Request body must be valid JSON.');
      }
      parsedAction = ConnectActionSchema.parse(json);
    }

    const db = getDb();
    const configured = isStripeConnectConfigured();
    const eligiblePlan = isStripeConnectPlanEligible(ctx.effectivePlan);

    if (parsedAction.action === 'disconnect') {
      const now = new Date();
      await db
        .update(schema.organization)
        .set({
          stripeConnectAccountId: null,
          stripeConnectChargesEnabled: false,
          stripeConnectPayoutsEnabled: false,
          stripeConnectDetailsSubmitted: false,
          stripeConnectConnectedAt: null,
          updatedAt: now,
        })
        .where(eq(schema.organization.id, ctx.organization.id));

      await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: 'stripe_connect.disconnected',
          entityType: 'organization',
          entityId: ctx.organization.id,
          diff: {
            previousAccountId: ctx.organization.stripeConnectAccountId ?? null,
          },
          req,
        },
        db
      );

      return jsonNoStore({
        configured,
        eligiblePlan,
        connected: false,
        accountId: null,
        chargesEnabled: false,
        payoutsEnabled: false,
        detailsSubmitted: false,
      });
    }

    if (!eligiblePlan) {
      throw new ApiError(
        403,
        'plan_required',
        'Direct Card & ACH client payments via Stripe Connect require a Pro or Business plan.'
      );
    }

    if (!configured) {
      throw new ApiError(
        503,
        'billing_unavailable',
        'Stripe Connect is not configured in this deployment.'
      );
    }

    if (parsedAction.action === 'sync') {
      const accountId = ctx.organization.stripeConnectAccountId?.trim();
      if (!accountId) {
        throw new ApiError(
          400,
          'invalid_action',
          'Connect a Stripe account before syncing status.'
        );
      }

      const acct = await fetchConnectAccountStatus(accountId);
      const chargesEnabled = Boolean(acct.charges_enabled);
      const payoutsEnabled = Boolean(acct.payouts_enabled);
      const detailsSubmitted = Boolean(acct.details_submitted);
      const now = new Date();

      await db
        .update(schema.organization)
        .set({
          stripeConnectChargesEnabled: chargesEnabled,
          stripeConnectPayoutsEnabled: payoutsEnabled,
          stripeConnectDetailsSubmitted: detailsSubmitted,
          updatedAt: now,
        })
        .where(eq(schema.organization.id, ctx.organization.id));

      await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: 'stripe_connect.synced',
          entityType: 'organization',
          entityId: ctx.organization.id,
          diff: { accountId, chargesEnabled, payoutsEnabled, detailsSubmitted },
          req,
        },
        db
      );

      return jsonNoStore({
        configured: true,
        eligiblePlan: true,
        connected: true,
        accountId,
        chargesEnabled,
        payoutsEnabled,
        detailsSubmitted,
      });
    }

    // Default action: 'onboard'
    let accountId = ctx.organization.stripeConnectAccountId?.trim() || null;
    if (!accountId) {
      const profile = await ctx.scoped.getDefaultProfile();
      const created = await createConnectAccount(
        ctx.organization.id,
        profile?.email?.trim() || ctx.user.email
      );
      accountId = created.id;
      const now = new Date();

      await db
        .update(schema.organization)
        .set({
          stripeConnectAccountId: accountId,
          stripeConnectChargesEnabled: Boolean(created.charges_enabled),
          stripeConnectPayoutsEnabled: Boolean(created.payouts_enabled),
          stripeConnectDetailsSubmitted: Boolean(created.details_submitted),
          stripeConnectConnectedAt: now,
          updatedAt: now,
        })
        .where(eq(schema.organization.id, ctx.organization.id));
    }

    const origin = resolveAppOrigin(req);
    const refreshUrl = `${origin}/builder?tab=settings&connect=refresh`;
    const returnUrl = `${origin}/builder?tab=settings&connect=return`;
    const link = await createConnectAccountLink(accountId, refreshUrl, returnUrl);

    await writeAuditLog(
      {
        organizationId: ctx.organization.id,
        actorUserId: ctx.user.id,
        actorType: 'user',
        actorRole: ctx.role,
        action: 'stripe_connect.onboarding_started',
        entityType: 'organization',
        entityId: ctx.organization.id,
        diff: { accountId },
        req,
      },
      db
    );

    return jsonNoStore({
      onboardingUrl: link.url,
      accountId,
      connected: true,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
