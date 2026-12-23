import { and, desc, eq, sql } from 'drizzle-orm';
import { getDb } from '../../../../lib/server/db';
import * as schema from '../../../../lib/server/db/schema';
import { ApiError, handleApiError, jsonNoStore } from '../../../../lib/server/http';
import { assertPermission } from '../../../../lib/server/permissions';
import { requireOrgContext } from '../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// UTC ISO-8601 with full Postgres microsecond precision (e.g. "2026-12-23T12:00:01.456789Z").
const PG_TIMESTAMP_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/;

function encodeAuditCursor(createdAtRaw: string, id: string): string {
  return Buffer.from(
    JSON.stringify({ createdAt: createdAtRaw, id }),
    'utf8'
  ).toString('base64url');
}

function decodeAuditCursor(raw: string): { createdAt: string; id: string } {
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as {
      createdAt?: unknown;
      id?: unknown;
    };
    if (
      typeof parsed?.createdAt !== 'string' ||
      typeof parsed?.id !== 'string' ||
      !PG_TIMESTAMP_RE.test(parsed.createdAt) ||
      !UUID_RE.test(parsed.id)
    ) {
      throw new Error('bad cursor shape');
    }
    const parsedMs = new Date(parsed.createdAt.replace(' ', 'T')).getTime();
    if (!Number.isFinite(parsedMs)) {
      throw new Error('bad cursor date');
    }
    return { createdAt: parsed.createdAt, id: parsed.id };
  } catch {
    throw new ApiError(400, 'validation_error', 'Invalid pagination cursor.');
  }
}

// Note: audit_logs retention / archival policy is intentionally deferred to a later task.
export async function GET(req: Request) {
  try {
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'audit:read');

    const { searchParams } = new URL(req.url);
    const limitParam = Number(searchParams.get('limit') ?? 50);
    const limit = Number.isFinite(limitParam)
      ? Math.min(200, Math.max(1, Math.trunc(limitParam)))
      : 50;
    const entityType = searchParams.get('entityType')?.trim() || '';
    const entityId = searchParams.get('entityId')?.trim() || '';
    const cursorParam = searchParams.get('cursor')?.trim() || '';

    const conditions = [eq(schema.auditLogs.organizationId, ctx.organization.id)];
    if (entityType) {
      conditions.push(eq(schema.auditLogs.entityType, entityType));
    }
    if (entityId) {
      conditions.push(eq(schema.auditLogs.entityId, entityId));
    }
    if (cursorParam) {
      const cursor = decodeAuditCursor(cursorParam);
      conditions.push(
        sql`(${schema.auditLogs.createdAt} < ${cursor.createdAt}::timestamptz OR (${schema.auditLogs.createdAt} = ${cursor.createdAt}::timestamptz AND ${schema.auditLogs.id} < ${cursor.id}::uuid))`
      );
    }

    // Fetch limit + 1 using existing audit_logs_org_created_idx with full microsecond cursor precision.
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
        createdAtRaw: sql<string>`to_char(${schema.auditLogs.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      })
      .from(schema.auditLogs)
      .where(and(...conditions))
      .orderBy(desc(schema.auditLogs.createdAt), desc(schema.auditLogs.id))
      .limit(limit + 1);

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const lastRow = pageRows[pageRows.length - 1];
    const nextCursor =
      hasMore && lastRow ? encodeAuditCursor(lastRow.createdAtRaw, lastRow.id) : null;

    return jsonNoStore({
      auditLogs: pageRows.map((r) => ({
        id: r.id,
        actorUserId: r.actorUserId,
        actorType: r.actorType,
        actorRole: r.actorRole,
        action: r.action,
        entityType: r.entityType,
        entityId: r.entityId,
        diffJson: r.diffJson,
        requestId: r.requestId,
        createdAt: r.createdAt.toISOString(),
      })),
      nextCursor,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
