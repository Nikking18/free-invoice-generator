import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getSaveOfferStatus, getTrialEligibility } from '../../../../lib/billing/retention';
import { getEffectivePlan, getEntitlements } from '../../../../lib/entitlements';
import { isAdminEmail } from '../../../../lib/server/admin';
import { getDb } from '../../../../lib/server/db';
import * as schema from '../../../../lib/server/db/schema';
import {
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseJsonBody,
} from '../../../../lib/server/http';
import { clientIp, trialIpHash } from '../../../../lib/server/ip';
import { nextUtcMonthIso, peekFreeMonthlyUsed } from '../../../../lib/server/monthlyQuota';
import { assertPermission } from '../../../../lib/server/permissions';
import { requireOrgContext } from '../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RenameWorkspaceSchema = z.object({
  name: z.string().trim().min(1, 'Workspace name is required').max(80),
});

export async function GET(req: Request) {
  try {
    const ctx = await requireOrgContext(req);
    const entitlements = getEntitlements(ctx.effectivePlan);
    const db = getDb();

    const hasActiveSubscription = Boolean(
      ctx.organization.billingSubscriptionId &&
        ctx.organization.subscriptionStatus !== 'canceled'
    );
    const ipHash = trialIpHash(clientIp(req.headers));

    const isInFreeTrial = Boolean(
      ctx.organization.subscriptionStatus === 'trialing' ||
        (ctx.organization.trialEndsAt && ctx.organization.trialEndsAt.getTime() > Date.now())
    );

    const [invoiceCount, clientCount, itemCount, monthlyUsed, memberships, trialEligibility, saveOffer] =
      await Promise.all([
        ctx.scoped.countInvoices(),
        ctx.scoped.countClients(),
        ctx.scoped.countItems(),
        ctx.effectivePlan === 'free'
          ? peekFreeMonthlyUsed(ctx.organization.id)
          : Promise.resolve(0),
        db
          .select({
            id: schema.organization.id,
            name: schema.organization.name,
            type: schema.organization.type,
            plan: schema.organization.plan,
            subscriptionStatus: schema.organization.subscriptionStatus,
            trialEndsAt: schema.organization.trialEndsAt,
            gracePeriodEndsAt: schema.organization.gracePeriodEndsAt,
            seatsPurchased: schema.organization.seatsPurchased,
            role: schema.member.role,
          })
          .from(schema.member)
          .innerJoin(
            schema.organization,
            eq(schema.member.organizationId, schema.organization.id)
          )
          .where(eq(schema.member.userId, ctx.user.id))
          .orderBy(asc(schema.member.createdAt)),
        getTrialEligibility(db, ctx.user.id, ipHash, ctx.user.trialClaimedAt),
        getSaveOfferStatus(
          db,
          ctx.organization.id,
          ctx.organization.billingInterval,
          hasActiveSubscription,
          isInFreeTrial
        ),
      ]);

    const pdfQuota =
      ctx.effectivePlan === 'free' && entitlements.pdfLimit
        ? {
            limit: entitlements.pdfLimit.count,
            used: monthlyUsed,
            remaining: Math.max(0, entitlements.pdfLimit.count - monthlyUsed),
            period: 'month' as const,
            resetsAt: nextUtcMonthIso(),
          }
        : null;

    return jsonNoStore({
      user: {
        id: ctx.user.id,
        email: ctx.user.email,
        name: ctx.user.name,
        image: ctx.user.image,
        trialClaimed: Boolean(ctx.user.trialClaimedAt),
      },
      organization: {
        id: ctx.organization.id,
        name: ctx.organization.name,
        type: ctx.organization.type,
        plan: ctx.organization.plan,
        subscriptionStatus: ctx.organization.subscriptionStatus,
        seatsPurchased: ctx.organization.seatsPurchased,
        billingProvider: ctx.organization.billingProvider,
        billingInterval: ctx.organization.billingInterval,
        currentPeriodEnd: ctx.organization.currentPeriodEnd?.toISOString() ?? null,
        cancelAtPeriodEnd: ctx.organization.cancelAtPeriodEnd,
        gracePeriodEndsAt: ctx.organization.gracePeriodEndsAt?.toISOString() ?? null,
        hasBillingCustomer: Boolean(ctx.organization.billingCustomerId),
        hasActiveSubscription,
        saveOfferCode: ctx.organization.saveOfferCode ?? null,
      },
      trialEligible: trialEligibility.eligible,
      trialIneligibleReason: trialEligibility.reason ?? null,
      saveOffer,
      workspaces: memberships.map((m) => ({
        id: m.id,
        name: m.name,
        type: m.type,
        plan: m.plan,
        effectivePlan: getEffectivePlan(m),
        role: m.role,
        seatsPurchased: m.seatsPurchased,
      })),
      role: ctx.role,
      isAdmin: ctx.user.emailVerified === true && isAdminEmail(ctx.user.email),
      effectivePlan: ctx.effectivePlan,
      trial: ctx.trial,
      counts: {
        invoices: invoiceCount,
        clients: clientCount,
        items: itemCount,
      },
      cloudLimits: entitlements.cloudLimits,
      pdfQuota,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'profile:write');

    const { name } = await parseJsonBody(req, RenameWorkspaceSchema, 4_000);
    const db = getDb();

    const [updated] = await db
      .update(schema.organization)
      .set({ name, updatedAt: new Date() })
      .where(eq(schema.organization.id, ctx.organization.id))
      .returning({ id: schema.organization.id, name: schema.organization.name });

    return jsonNoStore({ organization: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
