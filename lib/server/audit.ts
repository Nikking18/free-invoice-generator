import { getDb, type DbOrTx } from './db';
import * as schema from './db/schema';
import { clientIp, dailyIpHash } from './ip';

export type AuditActorType = 'user' | 'system' | 'webhook' | 'admin';

export interface WriteAuditLogInput {
  organizationId: string | null;
  actorUserId?: string | null;
  actorType?: AuditActorType;
  actorRole?: string;
  action: string;
  entityType: string;
  entityId: string;
  diff?: Record<string, unknown> | null;
  req?: Request;
}

const SENSITIVE_KEY_RE =
  /(secret|token|password|authorization|cookie|api[-_]?key|magic[-_]?link|webhook[-_]?key|signature|cvv|routing|account[-_]?number|(?:^|[^a-zA-Z0-9])pan(?:$|[^a-zA-Z0-9]))/i;
// Case-sensitive camelCase PAN detection: catches panNumber/cardPan/cardPAN/primaryPan without matching company/panel/japan/expanded.
const CAMEL_PAN_KEY_RE =
  /(?:^|[^a-zA-Z0-9])pan[A-Z0-9]|[a-z0-9](?:Pan|PAN)(?:$|[^a-zA-Z0-9]|[A-Z])/;

export function isSensitiveAuditKey(key: string): boolean {
  return SENSITIVE_KEY_RE.test(key) || CAMEL_PAN_KEY_RE.test(key);
}

/**
 * Deeply redacts sensitive keys before persisting JSON diffs to audit_logs.
 */
export function redactAuditDiff(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[Truncated]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return value.length > 500 ? `${value.slice(0, 500)}…` : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.slice(0, 25).map((item) => redactAuditDiff(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (isSensitiveAuditKey(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = redactAuditDiff(entry, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

function resolveRequestId(req?: Request): string | null {
  if (!req) return null;
  const raw = req.headers.get('x-vercel-id') || req.headers.get('x-request-id');
  return raw ? raw.trim().slice(0, 128) : null;
}

function resolveIpHash(req?: Request): string | null {
  if (!req) return null;
  const ip = clientIp(req.headers);
  if (!ip || ip === '0.0.0.0') return null;
  return dailyIpHash(ip);
}

/**
 * Appends an immutable audit_logs row. Pass the enclosing Drizzle transaction `tx`
 * so audit logging commits or rolls back atomically with the underlying mutation.
 */
export async function writeAuditLog(
  input: WriteAuditLogInput,
  executor: DbOrTx = getDb()
): Promise<typeof schema.auditLogs.$inferSelect> {
  const safeDiff =
    input.diff && Object.keys(input.diff).length > 0
      ? (redactAuditDiff(input.diff) as Record<string, unknown>)
      : null;

  const [row] = await executor
    .insert(schema.auditLogs)
    .values({
      organizationId: input.organizationId,
      actorUserId: input.actorUserId ?? null,
      actorType: input.actorType ?? 'user',
      actorRole: input.actorRole ?? '',
      action: input.action.slice(0, 120),
      entityType: input.entityType.slice(0, 80),
      entityId: input.entityId.slice(0, 160),
      diffJson: safeDiff,
      ipHash: resolveIpHash(input.req),
      requestId: resolveRequestId(input.req),
    })
    .returning();

  return row;
}
