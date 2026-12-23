import { randomBytes } from 'node:crypto';
import { and, count, eq, gt, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { getEffectivePlan } from '../../../../../lib/entitlements';
import { writeAuditLog } from '../../../../../lib/server/audit';
import { getDb } from '../../../../../lib/server/db';
import { withOrgScope } from '../../../../../lib/server/db/orgScope';
import * as schema from '../../../../../lib/server/db/schema';
import { sendTeamInviteEmail } from '../../../../../lib/server/email';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseJsonBody,
  resolveAppOrigin,
} from '../../../../../lib/server/http';
import {
  assertPermission,
  FREE_SEAT_ROLES,
  INVITABLE_ROLES,
  isFreeSeatRole,
  MAX_FREE_OBSERVER_SEATS,
  PAID_SEAT_ROLES,
} from '../../../../../lib/server/permissions';
import { enforceRateLimit } from '../../../../../lib/server/rateLimit';
import { requireOrgContext } from '../../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CreateInviteSchema = z.object({
  email: z.string().trim().toLowerCase().email('Please enter a valid email address.'),
  role: z.enum(INVITABLE_ROLES).default('member'),
});

const INVITE_TTL_DAYS = 7;

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'team:manage');
    await enforceRateLimit({
      key: `invite:${ctx.organization.id}`,
      limit: 15,
      windowSeconds: 900,
      req,
    });

    const input = await parseJsonBody(req, CreateInviteSchema, 8_000);
    if (input.role === 'admin') {
      assertPermission(ctx, 'team:manage_admin');
    }
    const db = getDb();
    const now = new Date();

    const created = await db.transaction(async (tx) => {
      const scoped = withOrgScope(ctx.organization.id, tx);
      const lockedOrg = await scoped.lockOrgForUpdate();
      if (!lockedOrg) {
        throw new ApiError(404, 'not_found', 'Workspace not found.');
      }

      const effectivePlan = getEffectivePlan(lockedOrg, now);
      if (effectivePlan !== 'business') {
        throw new ApiError(
          403,
          'plan_required',
          'Team invitations are included in the Business plan. Upgrade to invite teammates.'
        );
      }

      // Check if already a member
      const existingMember = await tx
        .select({ id: schema.member.id })
        .from(schema.member)
        .innerJoin(schema.user, eq(schema.member.userId, schema.user.id))
        .where(
          and(
            eq(schema.member.organizationId, lockedOrg.id),
            eq(schema.user.email, input.email)
          )
        )
        .limit(1);

      if (existingMember[0]) {
        throw new ApiError(
          409,
          'already_member',
          `${input.email} is already a member of this workspace.`
        );
      }

      // Check if already invited
      const existingInvite = await tx
        .select({ id: schema.invitation.id })
        .from(schema.invitation)
        .where(
          and(
            eq(schema.invitation.organizationId, lockedOrg.id),
            eq(schema.invitation.email, input.email),
            eq(schema.invitation.status, 'pending'),
            gt(schema.invitation.expiresAt, now)
          )
        )
        .limit(1);

      if (existingInvite[0]) {
        throw new ApiError(
          409,
          'already_invited',
          `An active invitation has already been sent to ${input.email}.`
        );
      }

      // Enforce paid seat cap atomically ONLY for paid-seat roles.
      // Accountant and Approver are free seats and do not consume seatsPurchased.
      if (!isFreeSeatRole(input.role)) {
        const [memberCountRow] = await tx
          .select({ total: count() })
          .from(schema.member)
          .where(
            and(
              eq(schema.member.organizationId, lockedOrg.id),
              inArray(schema.member.role, [...PAID_SEAT_ROLES])
            )
          );
        const [inviteCountRow] = await tx
          .select({ total: count() })
          .from(schema.invitation)
          .where(
            and(
              eq(schema.invitation.organizationId, lockedOrg.id),
              eq(schema.invitation.status, 'pending'),
              gt(schema.invitation.expiresAt, now),
              inArray(schema.invitation.role, [...PAID_SEAT_ROLES])
            )
          );

        const activeMembers = Number(memberCountRow?.total ?? 0);
        const pendingInvites = Number(inviteCountRow?.total ?? 0);
        const usedSeats = activeMembers + pendingInvites;

        if (usedSeats >= lockedOrg.seatsPurchased) {
          throw new ApiError(
            402,
            'seat_limit_reached',
            `All ${lockedOrg.seatsPurchased} team seats are currently used (${activeMembers} active, ${pendingInvites} pending). Add another seat to invite more teammates.`,
            {
              seatsPurchased: lockedOrg.seatsPurchased,
              activeMembers,
              pendingInvites,
            }
          );
        }
      } else {
        const [freeMemberCountRow] = await tx
          .select({ total: count() })
          .from(schema.member)
          .where(
            and(
              eq(schema.member.organizationId, lockedOrg.id),
              inArray(schema.member.role, [...FREE_SEAT_ROLES])
            )
          );
        const [freeInviteCountRow] = await tx
          .select({ total: count() })
          .from(schema.invitation)
          .where(
            and(
              eq(schema.invitation.organizationId, lockedOrg.id),
              eq(schema.invitation.status, 'pending'),
              gt(schema.invitation.expiresAt, now),
              inArray(schema.invitation.role, [...FREE_SEAT_ROLES])
            )
          );

        const activeFreeMembers = Number(freeMemberCountRow?.total ?? 0);
        const pendingFreeInvites = Number(freeInviteCountRow?.total ?? 0);
        const usedFreeSeats = activeFreeMembers + pendingFreeInvites;

        if (usedFreeSeats >= MAX_FREE_OBSERVER_SEATS) {
          throw new ApiError(
            402,
            'seat_limit_reached',
            `All ${MAX_FREE_OBSERVER_SEATS} free Accountant & Approver seats are currently used (${activeFreeMembers} active, ${pendingFreeInvites} pending). Remove a member or revoke a pending invite to send another.`,
            {
              freeSeatLimit: MAX_FREE_OBSERVER_SEATS,
              activeFreeMembers,
              pendingFreeInvites,
            }
          );
        }
      }

      // 160-bit cryptographically random invitation ID/token
      const id = `inv_${randomBytes(20).toString('hex')}`;
      const expiresAt = new Date(now.getTime() + INVITE_TTL_DAYS * 86_400_000);

      const [inserted] = await tx
        .insert(schema.invitation)
        .values({
          id,
          organizationId: lockedOrg.id,
          email: input.email,
          role: input.role,
          status: 'pending',
          expiresAt,
          inviterId: ctx.user.id,
        })
        .returning();

      await writeAuditLog(
        {
          organizationId: lockedOrg.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: 'team.invitation_created',
          entityType: 'invitation',
          entityId: id,
          diff: { role: input.role },
          req,
        },
        tx
      );

      return { invitation: inserted, orgName: lockedOrg.name };
    });

    const inviteUrl = `${resolveAppOrigin(req)}/invite/${created.invitation.id}`;
    const delivery = await sendTeamInviteEmail({
      email: created.invitation.email,
      organizationName: created.orgName,
      inviterName: ctx.user.name || ctx.user.email,
      role: created.invitation.role || 'member',
      inviteUrl,
    });

    return jsonNoStore(
      {
        invitation: {
          id: created.invitation.id,
          email: created.invitation.email,
          role: created.invitation.role || 'member',
          status: created.invitation.status,
          expiresAt: created.invitation.expiresAt.toISOString(),
          createdAt: created.invitation.createdAt.toISOString(),
        },
        inviteUrl,
        emailDelivered: delivery.delivered,
      },
      201
    );
  } catch (err) {
    return handleApiError(err);
  }
}
