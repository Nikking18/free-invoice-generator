import { getBillingProvider } from '../../../../lib/billing/dodo';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  resolveAppOrigin,
} from '../../../../lib/server/http';
import { assertPermission } from '../../../../lib/server/permissions';
import { enforceRateLimit } from '../../../../lib/server/rateLimit';
import { requireOrgContext } from '../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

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

    const provider = getBillingProvider();
    if (!provider.isConfigured()) {
      throw new ApiError(
        503,
        'billing_unavailable',
        'Billing is currently being configured. Please try again shortly.'
      );
    }

    if (
      !ctx.organization.billingCustomerId ||
      ctx.organization.billingProvider !== provider.providerName
    ) {
      throw new ApiError(
        400,
        'no_billing_account',
        'No active billing account found for this workspace yet.'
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
