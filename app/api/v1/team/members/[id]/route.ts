import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { writeAuditLog } from '../../../../../../lib/server/audit';
import { getDb } from '../../../../../../lib/server/db';
import * as schema from '../../../../../../lib/server/db/schema';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseJsonBody,
} from '../../../../../../lib/server/http';
import { assertOrgRole, requireOrgContext } from '../../../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UpdateMemberRoleSchema = z.object({
  role: z.enum(['admin', 'member', 'viewer']),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertOrgRole(ctx, ['owner', 'admin']);

    const { id } = await context.params;
    const { role: nextRole } = await parseJsonBody(req, UpdateMemberRoleSchema, 4_000);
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
      throw new ApiError(403, 'forbidden', 'The workspace owner role cannot be modified.');
    }
    if (target.userId === ctx.user.id) {
      throw new ApiError(400, 'invalid_action', 'You cannot change your own role.');
    }
    if (ctx.role === 'admin' && (target.role === 'admin' || nextRole === 'admin')) {
      throw new ApiError(
        403,
        'forbidden',
        'Only the workspace owner can promote or modify admin roles.'
      );
    }

    const [updated] = await db.transaction(async (tx) => {
      const rows = await tx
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
      return rows;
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
      assertOrgRole(ctx, ['owner', 'admin']);
      if (ctx.role === 'admin' && target.role === 'admin') {
        throw new ApiError(403, 'forbidden', 'Only the workspace owner can remove admins.');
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
