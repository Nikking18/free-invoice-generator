import { and, count, eq, gt, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { writeAuditLog } from '../../../../../../lib/server/audit';
import { getDb } from '../../../../../../lib/server/db';
import { withOrgScope } from '../../../../../../lib/server/db/orgScope';
import * as schema from '../../../../../../lib/server/db/schema';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseJsonBody,
} from '../../../../../../lib/server/http';
import {
  assertPermission,
  FREE_SEAT_ROLES,
  INVITABLE_ROLES,
  isFreeSeatRole,
  MAX_FREE_OBSERVER_SEATS,
  PAID_SEAT_ROLES,
} from '../../../../../../lib/server/permissions';
import { requireOrgContext } from '../../../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UpdateMemberRoleSchema = z.object({
  role: z.enum(INVITABLE_ROLES),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'team:manage');

    const { id } = await context.params;
    const { role: nextRole } = await parseJsonBody(req, UpdateMemberRoleSchema, 4_000);
    const db = getDb();
    const now = new Date();

    const updated = await db.transaction(async (tx) => {
      const scoped = withOrgScope(ctx.organization.id, tx);
      const lockedOrg = await scoped.lockOrgForUpdate();
      if (!lockedOrg) {
        throw new ApiError(404, 'not_found', 'Workspace not found.');
      }

      const [target] = await tx
        .select()
        .from(schema.member)
        .where(
          and(
            eq(schema.member.id, id),
            eq(schema.member.organizationId, ctx.organization.id)
          )
        )
        .limit(1);

      if (!target) {
        throw new ApiError(404, 'not_found', 'Team member not found.');
      }
      if (target.role === 'owner') {
        throw new ApiError(403, 'forbidden', 'The workspace owner role cannot be modified.');
      }
      if (target.userId === ctx.user.id) {
        throw new ApiError(400, 'invalid_action', 'You cannot change your own role.');
      }
      if (target.role === 'admin' || nextRole === 'admin') {
        assertPermission(ctx, 'team:manage_admin');
      }

      // Enforce paid seat limit atomically when promoting a free-seat role to a paid-seat role.
      if (isFreeSeatRole(target.role) && !isFreeSeatRole(nextRole)) {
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

        const activePaidMembers = Number(memberCountRow?.total ?? 0);
        const pendingPaidInvites = Number(inviteCountRow?.total ?? 0);
        if (activePaidMembers + pendingPaidInvites >= lockedOrg.seatsPurchased) {
          throw new ApiError(
            402,
            'seat_limit_reached',
            `All ${lockedOrg.seatsPurchased} paid team seats are currently used (${activePaidMembers} active, ${pendingPaidInvites} pending). Add another seat before promoting this member.`,
            {
              seatsPurchased: lockedOrg.seatsPurchased,
              activeMembers: activePaidMembers,
              pendingInvites: pendingPaidInvites,
            }
          );
        }
      } else if (!isFreeSeatRole(target.role) && isFreeSeatRole(nextRole)) {
        const now = new Date();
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
        if (activeFreeMembers + pendingFreeInvites >= MAX_FREE_OBSERVER_SEATS) {
          throw new ApiError(
            402,
            'seat_limit_reached',
            `All ${MAX_FREE_OBSERVER_SEATS} free Accountant & Approver seats are currently used (${activeFreeMembers} active, ${pendingFreeInvites} pending). Remove a member or revoke a pending invite first.`,
            {
              freeSeatLimit: MAX_FREE_OBSERVER_SEATS,
              activeFreeMembers,
              pendingFreeInvites,
            }
          );
        }
      }

      const [row] = await tx
        .update(schema.member)
        .set({ role: nextRole })
        .where(eq(schema.member.id, target.id))
        .returning();

      await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: 'team.member_role_changed',
          entityType: 'member',
          entityId: target.id,
          diff: {
            targetUserId: target.userId,
            previousRole: target.role,
            nextRole,
          },
          req,
        },
        tx
      );
      return row;
    });

    return jsonNoStore({
      member: {
        id: updated.id,
        userId: updated.userId,
        role: updated.role,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    const { id } = await context.params;
    const db = getDb();

    const [target] = await db
      .select()
      .from(schema.member)
      .where(
        and(
          eq(schema.member.id, id),
          eq(schema.member.organizationId, ctx.organization.id)
        )
      )
      .limit(1);

    if (!target) {
      throw new ApiError(404, 'not_found', 'Team member not found.');
    }
    if (target.role === 'owner') {
      throw new ApiError(403, 'forbidden', 'The workspace owner cannot be removed.');
    }

    const isSelfLeave = target.userId === ctx.user.id;
    if (!isSelfLeave) {
      assertPermission(ctx, 'team:manage');
      if (target.role === 'admin') {
        assertPermission(ctx, 'team:manage_admin');
      }
    }

    await db.transaction(async (tx) => {
      await tx.delete(schema.member).where(eq(schema.member.id, target.id));
      // Clear active org pointer on both user (Clerk) and session (Better Auth)
      await tx
        .update(schema.user)
        .set({ activeOrganizationId: null, updatedAt: new Date() })
        .where(
          and(
            eq(schema.user.id, target.userId),
            eq(schema.user.activeOrganizationId, ctx.organization.id)
          )
        );
      await tx
        .update(schema.session)
        .set({ activeOrganizationId: null, updatedAt: new Date() })
        .where(
          and(
            eq(schema.session.userId, target.userId),
            eq(schema.session.activeOrganizationId, ctx.organization.id)
          )
        );
      await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: isSelfLeave ? 'team.member_left' : 'team.member_removed',
          entityType: 'member',
          entityId: target.id,
          diff: { targetUserId: target.userId, previousRole: target.role },
          req,
        },
        tx
      );
    });

    return jsonNoStore({ ok: true, id: target.id });
  } catch (err) {
    return handleApiError(err);
  }
}
