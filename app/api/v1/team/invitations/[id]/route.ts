import { and, eq } from 'drizzle-orm';
import { ensureDbReady, getDb } from '../../../../../../lib/server/db';
import * as schema from '../../../../../../lib/server/db/schema';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
} from '../../../../../../lib/server/http';
import { enforceRateLimit, ipRateLimitIdentifier } from '../../../../../../lib/server/rateLimit';
import {
  assertOrgRole,
  getAuthenticatedIdentity,
  requireOrgContext,
} from '../../../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await enforceRateLimit({
      key: `invite-token:${ipRateLimitIdentifier(req)}`,
      limit: 20,
      windowSeconds: 300,
      req,
    });
    const { id } = await context.params;
    const db = await ensureDbReady();

    const [row] = await db
      .select({
        id: schema.invitation.id,
        email: schema.invitation.email,
        role: schema.invitation.role,
        status: schema.invitation.status,
        expiresAt: schema.invitation.expiresAt,
        organizationId: schema.invitation.organizationId,
        organizationName: schema.organization.name,
        inviterName: schema.user.name,
        inviterEmail: schema.user.email,
      })
      .from(schema.invitation)
      .innerJoin(
        schema.organization,
        eq(schema.invitation.organizationId, schema.organization.id)
      )
      .innerJoin(schema.user, eq(schema.invitation.inviterId, schema.user.id))
      .where(eq(schema.invitation.id, id))
      .limit(1);

    if (!row) {
      throw new ApiError(404, 'not_found', 'This invitation link is invalid or was revoked.');
    }

    let signedInEmail: string | null = null;
    const identity = await getAuthenticatedIdentity(req);
    signedInEmail = identity?.user.email ?? null;

    const expired = row.expiresAt.getTime() <= Date.now();
    const emailMatchesCurrentUser = Boolean(
      signedInEmail && signedInEmail.toLowerCase() === row.email.toLowerCase()
    );

    return jsonNoStore({
      invitation: {
        id: row.id,
        organizationName: row.organizationName,
        inviterName: row.inviterName || row.inviterEmail,
        role: row.role || 'member',
        maskedEmail: maskEmail(row.email),
        status: expired && row.status === 'pending' ? 'expired' : row.status,
        expired,
        expiresAt: row.expiresAt.toISOString(),
        signedInEmail,
        emailMatchesCurrentUser,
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
    assertOrgRole(ctx, ['owner', 'admin']);

    const { id } = await context.params;
    const db = getDb();

    const [existing] = await db
      .select({ id: schema.invitation.id, role: schema.invitation.role })
      .from(schema.invitation)
      .where(
        and(
          eq(schema.invitation.id, id),
          eq(schema.invitation.organizationId, ctx.organization.id),
          eq(schema.invitation.status, 'pending')
        )
      )
      .limit(1);

    if (!existing) {
      throw new ApiError(404, 'not_found', 'Pending invitation not found.');
    }

    if (ctx.role === 'admin' && existing.role === 'admin') {
      throw new ApiError(
        403,
        'forbidden',
        'Only the workspace owner can revoke admin invitations.'
      );
    }

    await db
      .update(schema.invitation)
      .set({ status: 'canceled' })
      .where(
        and(
          eq(schema.invitation.id, id),
          eq(schema.invitation.organizationId, ctx.organization.id),
          eq(schema.invitation.status, 'pending')
        )
      );

    return jsonNoStore({ ok: true, id });
  } catch (err) {
    return handleApiError(err);
  }
}
