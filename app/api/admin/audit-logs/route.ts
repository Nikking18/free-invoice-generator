import { and, count, desc, eq, ilike, or, type SQL } from 'drizzle-orm';
import { requireSuperAdmin } from '../../../../lib/server/admin';
import type { AuditActorType } from '../../../../lib/server/audit';
import { ensureDbReady } from '../../../../lib/server/db';
import * as schema from '../../../../lib/server/db/schema';
import { ApiError, handleApiError, jsonNoStore } from '../../../../lib/server/http';
import { enforceRateLimit } from '../../../../lib/server/rateLimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_ACTOR_TYPES = new Set<AuditActorType>(['admin', 'user', 'system', 'webhook']);

function parsePositiveInt(raw: string | null, fallback: number, min: number, max: number): number {
  if (raw === null || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

export async function GET(req: Request) {
  try {
    const admin = await requireSuperAdmin(req);
    await enforceRateLimit({
      key: `admin:${admin.user.id}`,
      limit: 60,
      windowSeconds: 60,
      req,
    });

    const db = await ensureDbReady();
    const { searchParams } = new URL(req.url);

    const page = parsePositiveInt(searchParams.get('page'), 1, 1, 10_000);
    const limit = parsePositiveInt(searchParams.get('limit'), 25, 1, 100);
    const actorTypeParam = (searchParams.get('actorType') || '').trim().toLowerCase();
    const organizationId = (searchParams.get('organizationId') || '').trim();
    const entityType = (searchParams.get('entityType') || '').trim();
    const action = (searchParams.get('action') || '').trim();
    const q = (searchParams.get('q') || '').trim();

    const whereClauses: SQL[] = [];

    if (actorTypeParam && actorTypeParam !== 'all') {
      if (!VALID_ACTOR_TYPES.has(actorTypeParam as AuditActorType)) {
        throw new ApiError(
          400,
          'validation_error',
          'actorType must be one of: all, admin, user, system, webhook.'
        );
      }
      whereClauses.push(eq(schema.auditLogs.actorType, actorTypeParam as AuditActorType));
    }

    if (organizationId) {
      whereClauses.push(eq(schema.auditLogs.organizationId, organizationId));
    }
    if (entityType) {
      whereClauses.push(eq(schema.auditLogs.entityType, entityType));
    }
    if (action) {
      whereClauses.push(eq(schema.auditLogs.action, action));
    }

    if (q) {
      const escaped = q.replace(/[%_\\]/g, (m) => `\\${m}`);
      const pattern = `%${escaped}%`;
      whereClauses.push(
        or(
          ilike(schema.auditLogs.action, pattern),
          ilike(schema.auditLogs.entityType, pattern),
          ilike(schema.auditLogs.entityId, pattern),
          ilike(schema.organization.name, pattern),
          ilike(schema.user.email, pattern),
          ilike(schema.user.name, pattern)
        )!
      );
    }

    const whereExpr = whereClauses.length > 0 ? and(...whereClauses) : undefined;
    const offset = (page - 1) * limit;

    const [totalRows, rows] = await Promise.all([
      db
        .select({ total: count() })
        .from(schema.auditLogs)
        .leftJoin(
          schema.organization,
          eq(schema.auditLogs.organizationId, schema.organization.id)
        )
        .leftJoin(schema.user, eq(schema.auditLogs.actorUserId, schema.user.id))
        .where(whereExpr),
      db
        .select({
          id: schema.auditLogs.id,
          organizationId: schema.auditLogs.organizationId,
          organizationName: schema.organization.name,
          actorUserId: schema.auditLogs.actorUserId,
          actorEmail: schema.user.email,
          actorName: schema.user.name,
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
        .leftJoin(
          schema.organization,
          eq(schema.auditLogs.organizationId, schema.organization.id)
        )
        .leftJoin(schema.user, eq(schema.auditLogs.actorUserId, schema.user.id))
        .where(whereExpr)
        .orderBy(desc(schema.auditLogs.createdAt), desc(schema.auditLogs.id))
        .limit(limit)
        .offset(offset),
    ]);

    const total = Number(totalRows[0]?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const hasNextPage = page * limit < total;
    const hasPrevPage = page > 1;

    return jsonNoStore({
      auditLogs: rows.map((r) => ({
        id: r.id,
        organizationId: r.organizationId,
        organizationName: r.organizationName || '—',
        actorUserId: r.actorUserId,
        actorEmail: r.actorEmail || null,
        actorName: r.actorName || null,
        actorType: r.actorType,
        actorRole: r.actorRole,
        action: r.action,
        entityType: r.entityType,
        entityId: r.entityId,
        diffJson: (r.diffJson as Record<string, unknown> | null) ?? null,
        requestId: r.requestId,
        createdAt: r.createdAt.toISOString(),
      })),
      total,
      page,
      limit,
      totalPages,
      hasNextPage,
      hasPrevPage,
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage,
        hasPrevPage,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
