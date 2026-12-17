import { z } from 'zod';
import { syncOrgFromCheckoutSession } from '../../../../lib/billing/sync';
import { getEffectivePlan } from '../../../../lib/entitlements';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseJsonBody,
} from '../../../../lib/server/http';
import { requireOrgContext } from '../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SyncSchema = z.object({
  sessionId: z.string().min(5).max(200),
});

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    const { sessionId } = await parseJsonBody(req, SyncSchema, 8_000);

    const updated = await syncOrgFromCheckoutSession(ctx.organization.id, sessionId);
    if (!updated) {
      throw new ApiError(
        404,
        'checkout_not_found',
        'Could not verify this checkout session for your workspace.'
      );
    }

    return jsonNoStore({
      synced: true,
      plan: updated.plan,
      effectivePlan: getEffectivePlan(updated),
      subscriptionStatus: updated.subscriptionStatus,
      seatsPurchased: updated.seatsPurchased,
      billingInterval: updated.billingInterval,
      currentPeriodEnd: updated.currentPeriodEnd?.toISOString() ?? null,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
