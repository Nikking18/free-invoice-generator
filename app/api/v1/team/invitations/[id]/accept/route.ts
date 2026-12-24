import { randomBytes } from 'node:crypto';
import { and, count, eq, inArray } from 'drizzle-orm';
import { getEffectivePlan } from '../../../../../../../lib/entitlements';
import { writeAuditLog } from '../../../../../../../lib/server/audit';
import { ensureDbReady } from '../../../../../../../lib/server/db';
import { withOrgScope } from '../../../../../../../lib/server/db/orgScope';
import * as schema from '../../../../../../../lib/server/db/schema';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
} from '../../../../../../../lib/server/http';
import {
  FREE_SEAT_ROLES,
  isFreeSeatRole,
  isInvitableRole,
  MAX_FREE_OBSERVER_SEATS,
  PAID_SEAT_ROLES,
} from '../../../../../../../lib/server/permissions';
import { enforceRateLimit, ipRateLimitIdentifier } from '../../../../../../../lib/server/rateLimit';
import { getAuthenticatedIdentity } from '../../../../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOrigin(req);
    await enforceRateLimit({
      key: `invite-token:${ipRateLimitIdentifier(req)}`,
      limit: 20,
      windowSeconds: 300,
      req,
    });
    const { id } = await context.params;
    const db = await ensureDbReady();

    const identity = await getAuthenticatedIdentity(req);
    if (!identity) {
      throw new ApiError(401, 'unauthorized', 'Please sign in first to accept this invitation.');
    }
    if (!identity.user.emailVerified) {
      throw new ApiError(
        403,
        'email_unverified',
        'Please verify your email address before accepting a team invitation.'
      );
    }

    const now = new Date();
    const result = await db.transaction(async (tx) => {
      const [inv] = await tx
        .select()
        .from(schema.invitation)
        .where(eq(schema.invitation.id, id))
        .for('update');

      if (!inv) {
        throw new ApiError(404, 'not_found', 'This invitation link is invalid.');
      }
      if (inv.status !== 'pending') {
        throw new ApiError(409, 'invitation_closed', 'This invitation has already been used or revoked.');
      }
      if (inv.expiresAt.getTime() <= now.getTime()) {
        throw new ApiError(410, 'invitation_expired', 'This invitation link has expired.');
      }
      if (inv.email.toLowerCase() !== identity.user.email.toLowerCase()) {
        throw new ApiError(
          403,
          'email_mismatch',
          `This invitation was sent to a different email address. Please sign in with the invited email address to accept it.`
        );
      }

      const scoped = withOrgScope(inv.organizationId, tx);
      const lockedOrg = await scoped.lockOrgForUpdate();
      if (!lockedOrg) {
        throw new ApiError(404, 'not_found', 'Workspace no longer exists.');
      }

      const effectivePlan = getEffectivePlan(lockedOrg, now);
      if (effectivePlan !== 'business') {
        throw new ApiError(
          403,
          'plan_required',
          'This workspace no longer has an active Business subscription.'
        );
      }

      // Check existing membership (idempotent)
      const [existing] = await tx
        .select({ id: schema.member.id })
        .from(schema.member)
        .where(
          and(
            eq(schema.member.organizationId, lockedOrg.id),
            eq(schema.member.userId, identity.user.id)
          )
        )
        .limit(1);

      const role = isInvitableRole(inv.role) ? inv.role : 'member';
      const alreadyMember = Boolean(existing);

      if (!existing) {
        // Accountant & Approver are free seats and never consume seatsPurchased.
        if (!isFreeSeatRole(role)) {
          const [memberCountRow] = await tx
            .select({ total: count() })
            .from(schema.member)
            .where(
              and(
                eq(schema.member.organizationId, lockedOrg.id),
                inArray(schema.member.role, [...PAID_SEAT_ROLES])
              )
            );

          const activeMembers = Number(memberCountRow?.total ?? 0);
          if (activeMembers >= lockedOrg.seatsPurchased) {
            throw new ApiError(
              402,
              'seat_limit_reached',
              'This workspace has reached its paid seat limit. Ask the workspace owner to add a seat.'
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

          const activeFreeMembers = Number(freeMemberCountRow?.total ?? 0);
          if (activeFreeMembers >= MAX_FREE_OBSERVER_SEATS) {
            throw new ApiError(
              402,
              'seat_limit_reached',
              `This workspace has reached its limit of ${MAX_FREE_OBSERVER_SEATS} free Accountant & Approver seats. Ask the workspace owner to free a seat before accepting.`,
              {
                freeSeatLimit: MAX_FREE_OBSERVER_SEATS,
                activeFreeMembers,
              }
            );
          }
        }

        await tx.insert(schema.member).values({
          id: `mem_${randomBytes(12).toString('hex')}`,
          organizationId: lockedOrg.id,
          userId: identity.user.id,
          role,
        });
      }

      await tx
        .update(schema.invitation)
        .set({ status: 'accepted' })
        .where(eq(schema.invitation.id, inv.id));

      await tx
        .update(schema.user)
        .set({
          activeOrganizationId: lockedOrg.id,
          updatedAt: now,
        })
        .where(eq(schema.user.id, identity.user.id));

      if (identity.sessionId) {
        await tx
          .update(schema.session)
          .set({
            activeOrganizationId: lockedOrg.id,
            updatedAt: now,
          })
          .where(eq(schema.session.id, identity.sessionId));
      }

      await writeAuditLog(
        {
          organizationId: lockedOrg.id,
          actorUserId: identity.user.id,
          actorType: 'user',
          actorRole: role,
          action: 'team.invitation_accepted',
          entityType: 'invitation',
          entityId: inv.id,
          diff: {
            role,
            alreadyMember,
          },
          req,
        },
        tx
      );

      return {
        organizationId: lockedOrg.id,
        organizationName: lockedOrg.name,
        role: inv.role || 'member',
      };
    });

    return jsonNoStore({ ok: true, ...result });
  } catch (err) {
    return handleApiError(err);
  }
}
