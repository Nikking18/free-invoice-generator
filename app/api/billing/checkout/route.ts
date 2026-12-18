import { z } from 'zod';
import { clampBusinessSeats, MAX_BUSINESS_SEATS } from '../../../../lib/billing/plans';
import {
  normalizePromoCode,
  parsePromoFromCookieHeader,
  sanitizePromoSource,
} from '../../../../lib/billing/promo';
import { getBillingProvider } from '../../../../lib/billing/dodo';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseJsonBody,
  resolveAppOrigin,
} from '../../../../lib/server/http';
import { enforceRateLimit } from '../../../../lib/server/rateLimit';
import { assertOrgRole, requireOrgContext } from '../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CheckoutRequestSchema = z.object({
  plan: z.enum(['pro', 'business']),
  interval: z.enum(['month', 'year']).default('month'),
  seats: z.number().int().min(3).max(MAX_BUSINESS_SEATS).optional(),
  promoCode: z.string().trim().max(32).optional(),
  promoSource: z.string().trim().max(64).optional(),
});

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertOrgRole(ctx, ['owner']);
    await enforceRateLimit({
      key: `billing:${ctx.user.id}`,
      limit: 20,
      windowSeconds: 300,
      req,
    });

    const input = await parseJsonBody(req, CheckoutRequestSchema, 16_000);
    const provider = getBillingProvider();
    if (!provider.isConfigured()) {
      throw new ApiError(
        503,
        'billing_unavailable',
        'Billing is currently being configured. Please try again shortly.'
      );
    }

    const origin = resolveAppOrigin(req);

    const isSameProvider = ctx.organization.billingProvider === provider.providerName;
    const providerCustomerId = isSameProvider ? ctx.organization.billingCustomerId : null;
    const providerSubscriptionId = isSameProvider ? ctx.organization.billingSubscriptionId : null;

    // Prevent double-subscribing an organization that already has an active paid subscription
    // on the active billing provider. Redirect them directly to the Billing Portal to change plans.
    if (
      providerSubscriptionId &&
      providerCustomerId &&
      ctx.organization.subscriptionStatus !== 'canceled'
    ) {
      const portal = await provider.createPortalSession({
        customerId: providerCustomerId,
        returnUrl: `${origin}/settings/billing`,
      });
      return jsonNoStore({
        action: 'portal',
        url: portal.url,
      });
    }

    const cookiePromo = parsePromoFromCookieHeader(req.headers.get('cookie'));
    const resolvedPromo = normalizePromoCode(input.promoCode) ?? cookiePromo.promo;
    const resolvedSource = sanitizePromoSource(input.promoSource) ?? cookiePromo.source;

    const seats = input.plan === 'business' ? clampBusinessSeats(input.seats) : 1;
    const checkout = await provider.createCheckoutSession({
      organizationId: ctx.organization.id,
      plan: input.plan,
      interval: input.interval,
      seats,
      customerEmail: ctx.user.email,
      existingCustomerId: providerCustomerId,
      discountCode: resolvedPromo?.code ?? null,
      promoSource: resolvedSource,
      successUrl: `${origin}/settings/billing?checkout=success`,
      cancelUrl: `${origin}/pricing?checkout=canceled`,
    });

    return jsonNoStore({
      action: 'checkout',
      url: checkout.url,
      sessionId: checkout.sessionId,
      appliedPromoCode: resolvedPromo?.code ?? null,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
