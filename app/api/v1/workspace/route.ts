import { getEntitlements } from '../../../../lib/entitlements';
import { handleApiError, jsonNoStore } from '../../../../lib/server/http';
import { nextUtcMonthIso, peekFreeMonthlyUsed } from '../../../../lib/server/monthlyQuota';
import { requireOrgContext } from '../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const ctx = await requireOrgContext(req);
    const entitlements = getEntitlements(ctx.effectivePlan);

    const [invoiceCount, clientCount, itemCount, monthlyUsed] = await Promise.all([
      ctx.scoped.countInvoices(),
      ctx.scoped.countClients(),
      ctx.scoped.countItems(),
      ctx.effectivePlan === 'free'
        ? peekFreeMonthlyUsed(ctx.organization.id)
        : Promise.resolve(0),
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
      },
      role: ctx.role,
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
