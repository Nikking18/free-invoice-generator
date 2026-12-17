import { and, asc, desc, eq, gt } from 'drizzle-orm';
import { getDb } from '../../../../lib/server/db';
import * as schema from '../../../../lib/server/db/schema';
import { handleApiError, jsonNoStore } from '../../../../lib/server/http';
import { requireOrgContext } from '../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const ctx = await requireOrgContext(req);
    const db = getDb();
    const now = new Date();

    const [members, invitations] = await Promise.all([
      db
        .select({
          id: schema.member.id,
          userId: schema.member.userId,
          role: schema.member.role,
          createdAt: schema.member.createdAt,
          name: schema.user.name,
          email: schema.user.email,
          image: schema.user.image,
        })
        .from(schema.member)
        .innerJoin(schema.user, eq(schema.member.userId, schema.user.id))
        .where(eq(schema.member.organizationId, ctx.organization.id))
        .orderBy(asc(schema.member.createdAt)),
      db
        .select({
          id: schema.invitation.id,
          email: schema.invitation.email,
          role: schema.invitation.role,
          status: schema.invitation.status,
          expiresAt: schema.invitation.expiresAt,
          createdAt: schema.invitation.createdAt,
          inviterId: schema.invitation.inviterId,
        })
        .from(schema.invitation)
        .where(
          and(
            eq(schema.invitation.organizationId, ctx.organization.id),
            eq(schema.invitation.status, 'pending'),
            gt(schema.invitation.expiresAt, now)
          )
        )
        .orderBy(desc(schema.invitation.createdAt)),
    ]);

    const activeMembers = members.length;
    const pendingInvites = invitations.length;
    const used = activeMembers + pendingInvites;
    const purchased = ctx.organization.seatsPurchased;

    return jsonNoStore({
      organization: {
        id: ctx.organization.id,
        name: ctx.organization.name,
        type: ctx.organization.type,
        plan: ctx.organization.plan,
        subscriptionStatus: ctx.organization.subscriptionStatus,
        billingInterval: ctx.organization.billingInterval,
        seatsPurchased: purchased,
        hasActiveSubscription: Boolean(
          ctx.organization.billingSubscriptionId &&
            ctx.organization.subscriptionStatus !== 'canceled'
        ),
      },
      role: ctx.role,
      currentUserId: ctx.user.id,
      effectivePlan: ctx.effectivePlan,
      canManageTeam: ctx.role === 'owner' || ctx.role === 'admin',
      canManageBilling: ctx.role === 'owner',
      seats: {
        purchased,
        activeMembers,
        pendingInvites,
        used,
        available: Math.max(0, purchased - used),
      },
      members: members.map((m) => ({
        id: m.id,
        userId: m.userId,
        name: m.name,
        email: m.email,
        image: m.image,
        role: m.role,
        createdAt: m.createdAt.toISOString(),
        isSelf: m.userId === ctx.user.id,
      })),
      invitations: invitations.map((inv) => ({
        id: inv.id,
        email: inv.email,
        role: inv.role || 'member',
        status: inv.status,
        expiresAt: inv.expiresAt.toISOString(),
        createdAt: inv.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
