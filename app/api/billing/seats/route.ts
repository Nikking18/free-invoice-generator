import { and, count, eq, gt, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { BUSINESS_INCLUDED_SEATS, MAX_BUSINESS_SEATS } from '../../../../lib/billing/plans';
import { getBillingProvider } from '../../../../lib/billing/dodo';
import { writeAuditLog } from '../../../../lib/server/audit';
import { getDb, type DbOrTx } from '../../../../lib/server/db';
import * as schema from '../../../../lib/server/db/schema';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseJsonBody,
} from '../../../../lib/server/http';
import { assertPermission, PAID_SEAT_ROLES } from '../../../../lib/server/permissions';
import { enforceRateLimit } from '../../../../lib/server/rateLimit';
import { requireOrgContext } from '../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UpdateSeatsSchema = z.object({
  seats: z.number().int().min(BUSINESS_INCLUDED_SEATS).max(MAX_BUSINESS_SEATS),
});

async function countPaidAllocations(executor: DbOrTx, organizationId: string, now: Date) {
  const [memberRow] = await executor
    .select({ total: count() })
    .from(schema.member)
    .where(
      and(
        eq(schema.member.organizationId, organizationId),
        inArray(schema.member.role, [...PAID_SEAT_ROLES])
      )
    );
  const activeMembers = Number(memberRow?.total ?? 1);

  const [inviteRow] = await executor
    .select({ total: count() })
    .from(schema.invitation)
    .where(
      and(
        eq(schema.invitation.organizationId, organizationId),
        eq(schema.invitation.status, 'pending'),
        gt(schema.invitation.expiresAt, now),
        inArray(schema.invitation.role, [...PAID_SEAT_ROLES])
      )
    );
  const pendingInvites = Number(inviteRow?.total ?? 0);
  return { activeMembers, pendingInvites, allocatedSeats: activeMembers + pendingInvites };
}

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
    if (!provider.isConfigured()) {
      throw new ApiError(503, 'billing_unavailable', 'Billing provider is not configured.');
    }

    const db = getDb();
    const committed = await db.transaction(async (tx) => {
      const [lockedOrg] = await tx
        .select()
        .from(schema.organization)
        .where(eq(schema.organization.id, ctx.organization.id))
        .for('update');
      if (!lockedOrg) {
        throw new ApiError(404, 'not_found', 'Workspace not found.');
      }

      if (
        !lockedOrg.billingSubscriptionId ||
        lockedOrg.billingProvider !== provider.providerName
      ) {
        throw new ApiError(
          403,
          'plan_required',
          'Seat management requires an active Business subscription.'
        );
      }

      const fresh = await countPaidAllocations(tx, ctx.organization.id, new Date());

      if (input.seats < fresh.activeMembers) {
        throw new ApiError(
          400,
          'seats_below_members',
          `You currently have ${fresh.activeMembers} active members. Remove members before lowering seats below ${fresh.activeMembers}.`
        );
      }

      if (input.seats < fresh.allocatedSeats) {
        throw new ApiError(
          400,
          'seats_below_allocated',
          `You currently have ${fresh.activeMembers} active members and ${fresh.pendingInvites} pending invitations (${fresh.allocatedSeats} total). Revoke pending invitations before lowering seats below ${fresh.allocatedSeats}.`
        );
      }

      const result = await provider.updateSubscriptionSeats({
        subscriptionId: lockedOrg.billingSubscriptionId,
        interval: lockedOrg.billingInterval === 'year' ? 'year' : 'month',
        totalSeats: input.seats,
        existingSeatItemId: lockedOrg.billingSeatItemId,
      });

      if (result.seatsPurchased < fresh.allocatedSeats) {
        console.error('[billing/seats] concurrent seat allocation race detected; provider seat reconciliation required', {
          organizationId: ctx.organization.id,
          requestedSeats: result.seatsPurchased,
          allocatedSeats: fresh.allocatedSeats,
        });
        throw new ApiError(
          409,
          'conflict',
          'Team seats changed while updating your subscription. Please refresh and try again.'
        );
      }

      await tx
        .update(schema.organization)
        .set({
          seatsPurchased: result.seatsPurchased,
          billingSeatItemId: result.seatItemId,
          updatedAt: new Date(),
        })
        .where(eq(schema.organization.id, ctx.organization.id));

      await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: 'billing.seats_updated',
          entityType: 'organization',
          entityId: ctx.organization.id,
          diff: {
            previousSeats: lockedOrg.seatsPurchased,
            seatsPurchased: result.seatsPurchased,
          },
          req,
        },
        tx
      );

      return {
        seatsPurchased: result.seatsPurchased,
        activeMembers: fresh.activeMembers,
        pendingInvites: fresh.pendingInvites,
        availableSeats: Math.max(0, result.seatsPurchased - fresh.allocatedSeats),
      };
    });

    return jsonNoStore(committed);
  } catch (err) {
    return handleApiError(err);
  }
}
