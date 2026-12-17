import { getBillingProvider } from '../../../../lib/billing/stripe';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
} from '../../../../lib/server/http';
import { assertOrgRole, requireOrgContext } from '../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function resolveAppOrigin(req: Request): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL || process.env.BETTER_AUTH_URL;
  if (configured) return configured.replace(/\/+$/, '');
  return new URL(req.url).origin;
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertOrgRole(ctx, ['owner']);

    if (!ctx.organization.billingCustomerId) {
      throw new ApiError(
        400,
        'no_billing_account',
        'No active billing account found for this workspace yet.'
      );
    }

    const provider = getBillingProvider();
    if (!provider.isConfigured()) {
      throw new ApiError(
        503,
        'billing_unavailable',
        'Billing is currently being configured. Please try again shortly.'
      );
    }

    const origin = resolveAppOrigin(req);
    const portal = await provider.createPortalSession({
      customerId: ctx.organization.billingCustomerId,
      returnUrl: `${origin}/settings/billing`,
    });

    return jsonNoStore({ url: portal.url });
  } catch (err) {
    return handleApiError(err);
  }
}
