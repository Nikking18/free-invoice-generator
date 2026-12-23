import { and, desc, eq } from 'drizzle-orm';
import { getDb } from '../../../../lib/server/db';
import * as schema from '../../../../lib/server/db/schema';
import { handleApiError, jsonNoStore } from '../../../../lib/server/http';
import { assertOrgRole, requireOrgContext } from '../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const ctx = await requireOrgContext(req);
    assertOrgRole(ctx, ['owner', 'admin']);

    const { searchParams } = new URL(req.url);
    const limitParam = Number(searchParams.get('limit') ?? 50);
    const limit = Number.isFinite(limitParam)
      ? Math.min(200, Math.max(1, Math.trunc(limitParam)))
      : 50;
    const entityType = searchParams.get('entityType')?.trim() || '';
    const entityId = searchParams.get('entityId')?.trim() || '';

    const conditions = [eq(schema.auditLogs.organizationId, ctx.organization.id)];
    if (entityType) {
      conditions.push(eq(schema.auditLogs.entityType, entityType));
    }
    if (entityId) {
      conditions.push(eq(schema.auditLogs.entityId, entityId));
    }

    const rows = await getDb()
      .select({
        id: schema.auditLogs.id,
        actorUserId: schema.auditLogs.actorUserId,
        actorType: schema.auditLogs.actorType,
        actorRole: schema.auditLogs.actorRole,
        action: schema.auditLogs.action,
        entityType: schema.auditLogs.entityType,
        entityId: schema.auditLogs.entityId,
        diffJson: schema.auditLogs.diffJson,
        requestId: schema.auditLogs.requestId,
        createdAt: schema.auditLogs.createdAt,
      })
      .from(schema.auditLogs)
      .where(and(...conditions))
      .orderBy(desc(schema.auditLogs.createdAt))
      .limit(limit);

    return jsonNoStore({
      auditLogs: rows.map((r) => ({
        ...r,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
