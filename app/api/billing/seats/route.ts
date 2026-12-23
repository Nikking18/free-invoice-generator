import { and, count, eq, gt } from 'drizzle-orm';
import { z } from 'zod';
import { BUSINESS_INCLUDED_SEATS, MAX_BUSINESS_SEATS } from '../../../../lib/billing/plans';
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
import { enforceRateLimit } from '../../../../lib/server/rateLimit';
import { assertOrgRole, requireOrgContext } from '../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UpdateSeatsSchema = z.object({
  seats: z.number().int().min(BUSINESS_INCLUDED_SEATS).max(MAX_BUSINESS_SEATS),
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

    const provider = getBillingProvider();
    if (
      ctx.effectivePlan !== 'business' ||
      !ctx.organization.billingSubscriptionId ||
      ctx.organization.billingProvider !== provider.providerName
    ) {
      throw new ApiError(
        403,
        'plan_required',
        'Seat management requires an active Business subscription.'
      );
    }

    const input = await parseJsonBody(req, UpdateSeatsSchema, 8_000);
    const db = getDb();
    const now = new Date();

    const [memberRow] = await db
      .select({ total: count() })
      .from(schema.member)
      .where(eq(schema.member.organizationId, ctx.organization.id));
    const activeMembers = Number(memberRow?.total ?? 1);

    const [inviteRow] = await db
      .select({ total: count() })
      .from(schema.invitation)
      .where(
        and(
          eq(schema.invitation.organizationId, ctx.organization.id),
          eq(schema.invitation.status, 'pending'),
          gt(schema.invitation.expiresAt, now)
        )
      );
    const pendingInvites = Number(inviteRow?.total ?? 0);
    const allocatedSeats = activeMembers + pendingInvites;

    if (input.seats < activeMembers) {
      throw new ApiError(
        400,
        'seats_below_members',
        `You currently have ${activeMembers} active members. Remove members before lowering seats below ${activeMembers}.`
      );
    }

    if (input.seats < allocatedSeats) {
      throw new ApiError(
        400,
        'seats_below_allocated',
        `You currently have ${activeMembers} active members and ${pendingInvites} pending invitations (${allocatedSeats} total). Revoke pending invitations before lowering seats below ${allocatedSeats}.`
      );
    }

    if (!provider.isConfigured()) {
      throw new ApiError(503, 'billing_unavailable', 'Billing provider is not configured.');
    }

    const result = await provider.updateSubscriptionSeats({
      subscriptionId: ctx.organization.billingSubscriptionId,
      interval: ctx.organization.billingInterval === 'year' ? 'year' : 'month',
      totalSeats: input.seats,
      existingSeatItemId: ctx.organization.billingSeatItemId,
    });

    await db
      .update(schema.organization)
      .set({
        seatsPurchased: result.seatsPurchased,
        billingSeatItemId: result.seatItemId,
        updatedAt: new Date(),
      })
      .where(eq(schema.organization.id, ctx.organization.id));

    await writeAuditLog({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorType: 'user',
      actorRole: ctx.role,
      action: 'billing.seats_updated',
      entityType: 'organization',
      entityId: ctx.organization.id,
      diff: {
        previousSeats: ctx.organization.seatsPurchased,
        seatsPurchased: result.seatsPurchased,
      },
      req,
    });

    return jsonNoStore({
      seatsPurchased: result.seatsPurchased,
      activeMembers,
      pendingInvites,
      availableSeats: Math.max(0, result.seatsPurchased - allocatedSeats),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
