import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '../../../../../lib/server/db';
import * as schema from '../../../../../lib/server/db/schema';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseJsonBody,
} from '../../../../../lib/server/http';
import { requireOrgContext } from '../../../../../lib/server/session';
import { enforceRateLimit } from '../../../../../lib/server/rateLimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SwitchWorkspaceSchema = z.object({
  organizationId: z.string().min(1).max(120),
});

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    await enforceRateLimit({
      key: `ws-switch:${ctx.user.id}`,
      limit: 30,
      windowSeconds: 60,
      req,
    });
    const { organizationId } = await parseJsonBody(req, SwitchWorkspaceSchema, 4_000);

    const db = getDb();
    const [membership] = await db
      .select({
        organizationId: schema.member.organizationId,
        role: schema.member.role,
      })
      .from(schema.member)
      .where(
        and(
          eq(schema.member.userId, ctx.user.id),
          eq(schema.member.organizationId, organizationId)
        )
      )
      .limit(1);

    if (!membership) {
      throw new ApiError(
        403,
        'forbidden',
        'You do not belong to the requested workspace.'
      );
    }

    const now = new Date();
    await db
      .update(schema.user)
      .set({
        activeOrganizationId: organizationId,
        updatedAt: now,
      })
      .where(eq(schema.user.id, ctx.user.id));

    if (!ctx.sessionId.startsWith('clerk:')) {
      await db
        .update(schema.session)
        .set({
          activeOrganizationId: organizationId,
          updatedAt: now,
        })
        .where(eq(schema.session.id, ctx.sessionId));
    }

    return jsonNoStore({ ok: true, organizationId, role: membership.role });
  } catch (err) {
    return handleApiError(err);
  }
}
