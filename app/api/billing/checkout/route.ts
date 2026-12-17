import { z } from 'zod';
import { clampBusinessSeats, MAX_BUSINESS_SEATS } from '../../../../lib/billing/plans';
import { getBillingProvider } from '../../../../lib/billing/stripe';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseJsonBody,
} from '../../../../lib/server/http';
import { assertOrgRole, requireOrgContext } from '../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CheckoutRequestSchema = z.object({
  plan: z.enum(['pro', 'business']),
  interval: z.enum(['month', 'year']).default('month'),
  seats: z.number().int().min(3).max(MAX_BUSINESS_SEATS).optional(),
});

function resolveAppOrigin(req: Request): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL || process.env.BETTER_AUTH_URL;
  if (configured) return configured.replace(/\/+$/, '');
  const u = new URL(req.url);
  return u.origin;
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertOrgRole(ctx, ['owner']);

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

    // Prevent double-subscribing an organization that already has an active paid subscription.
    // Redirect them directly to the Billing Portal to change plans or manage payment details.
    if (
      ctx.organization.billingSubscriptionId &&
      ctx.organization.billingCustomerId &&
      ctx.organization.subscriptionStatus !== 'canceled'
    ) {
      const portal = await provider.createPortalSession({
        customerId: ctx.organization.billingCustomerId,
        returnUrl: `${origin}/settings/billing`,
      });
      return jsonNoStore({
        action: 'portal',
        url: portal.url,
      });
    }

    const seats = input.plan === 'business' ? clampBusinessSeats(input.seats) : 1;
    const checkout = await provider.createCheckoutSession({
      organizationId: ctx.organization.id,
      plan: input.plan,
      interval: input.interval,
      seats,
      customerEmail: ctx.user.email,
      existingCustomerId: ctx.organization.billingCustomerId,
      successUrl: `${origin}/settings/billing?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${origin}/pricing?checkout=canceled`,
    });

    return jsonNoStore({
      action: 'checkout',
      url: checkout.url,
      sessionId: checkout.sessionId,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
