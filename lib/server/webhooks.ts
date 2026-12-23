import { createHash } from 'node:crypto';
import { and, desc, eq, isNotNull, lt, ne, or, sql } from 'drizzle-orm';
import { isSensitiveAuditKey } from './audit';
import { getDb, type DbOrTx } from './db';
import * as schema from './db/schema';

export type WebhookEventStatus =
  | 'received'
  | 'processed'
  | 'ignored_dup'
  | 'ignored_stale'
  | 'failed';

const DROPPED_SUMMARY_KEY_RE = /^(rawbody|raw|body|html|text|payload|attachments?|from|to|subject|email|replyto)$/i;
const STALE_RECEIVED_LEASE_MS = 5 * 60_000;

/**
 * Shallow sanitizer for webhook payload_summary JSONB.
 * Drops raw email/body/PII keys and redacts any secret-looking keys.
 */
export function sanitizeWebhookSummary(
  input: unknown
): Record<string, unknown> | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return null;
  }

  const out: Record<string, unknown> = {};
  let count = 0;

  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (count >= 20) break;
    if (DROPPED_SUMMARY_KEY_RE.test(key)) continue;

    if (isSensitiveAuditKey(key)) {
      out[key] = '[REDACTED]';
      count += 1;
      continue;
    }

    if (value === null || typeof value === 'boolean' || typeof value === 'number') {
      out[key] = value;
      count += 1;
    } else if (typeof value === 'string') {
      out[key] = value.length > 200 ? `${value.slice(0, 200)}…` : value;
      count += 1;
    } else if (value instanceof Date && !Number.isNaN(value.getTime())) {
      out[key] = value.toISOString();
      count += 1;
    }
  }

  return Object.keys(out).length > 0 ? out : null;
}

export function hashWebhookFallbackId(provider: string, rawBody: string): string {
  const digest = createHash('sha256').update(rawBody).digest('hex');
  return `${provider}:sha256:${digest}`;
}

export function parseSvixTimestamp(raw: string | null | undefined): Date | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^\d+$/.test(trimmed)) {
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num <= 0) return null;
    // Svix sends Unix epoch seconds; guard against ms timestamps just in case.
    const ms = num > 1e12 ? num : num * 1000;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function isStaleEventTimestamp(
  incomingTs: Date | null | undefined,
  lastProcessedTs: Date | null | undefined
): boolean {
  if (!incomingTs || !lastProcessedTs) return false;
  const inMs = incomingTs.getTime();
  const lastMs = lastProcessedTs.getTime();
  if (!Number.isFinite(inMs) || !Number.isFinite(lastMs)) return false;
  return inMs < lastMs;
}

export interface ClaimWebhookEventInput {
  provider: string;
  providerEventId: string;
  eventType: string;
  organizationId?: string | null;
  eventTimestamp?: Date | null;
  signatureValid?: boolean;
  payloadSummary?: Record<string, unknown> | null;
  now?: Date;
}

export type ClaimWebhookEventResult =
  | {
      claimed: true;
      duplicate: false;
      retried: boolean;
      status: 'received';
      event: typeof schema.webhookEvents.$inferSelect;
    }
  | {
      claimed: false;
      duplicate: true;
      retried: false;
      status: 'ignored_dup';
      event: typeof schema.webhookEvents.$inferSelect;
    };

/**
 * Atomically claims a webhook event in Postgres.
 * - First delivery inserts with status='received' and attempts=1.
 * - Retry after status='failed' reclaims atomically with status='received' and attempts+1.
 * - Duplicate of an in-flight or terminal event increments attempts and returns ignored_dup.
 */
export async function claimWebhookEvent(
  input: ClaimWebhookEventInput,
  executor: DbOrTx = getDb()
): Promise<ClaimWebhookEventResult> {
  const now = input.now ?? new Date();
  const safeSummary = sanitizeWebhookSummary(input.payloadSummary);

  const [inserted] = await executor
    .insert(schema.webhookEvents)
    .values({
      provider: input.provider.slice(0, 64),
      providerEventId: input.providerEventId.slice(0, 255),
      eventType: input.eventType.slice(0, 120),
      organizationId: input.organizationId ?? null,
      eventTimestamp: input.eventTimestamp ?? null,
      signatureValid: input.signatureValid ?? true,
      status: 'received',
      attempts: 1,
      payloadSummary: safeSummary,
      receivedAt: now,
    })
    .onConflictDoNothing({
      target: [schema.webhookEvents.provider, schema.webhookEvents.providerEventId],
    })
    .returning();

  if (inserted) {
    return {
      claimed: true,
      duplicate: false,
      retried: false,
      status: 'received',
      event: inserted,
    };
  }

  // Conflict: allow safe atomic reclaim if previous attempt ended in 'failed' OR crashed mid-flight ('received' lease expired).
  const staleLeaseCutoff = new Date(now.getTime() - STALE_RECEIVED_LEASE_MS);
  const [retried] = await executor
    .update(schema.webhookEvents)
    .set({
      status: 'received',
      attempts: sql`${schema.webhookEvents.attempts} + 1`,
      lastError: null,
      eventTimestamp: input.eventTimestamp ?? sql`${schema.webhookEvents.eventTimestamp}`,
      organizationId: input.organizationId ?? sql`${schema.webhookEvents.organizationId}`,
      payloadSummary: safeSummary ?? sql`${schema.webhookEvents.payloadSummary}`,
      receivedAt: now,
      processedAt: null,
    })
    .where(
      and(
        eq(schema.webhookEvents.provider, input.provider.slice(0, 64)),
        eq(schema.webhookEvents.providerEventId, input.providerEventId.slice(0, 255)),
        or(
          eq(schema.webhookEvents.status, 'failed'),
          and(
            eq(schema.webhookEvents.status, 'received'),
            lt(schema.webhookEvents.receivedAt, staleLeaseCutoff)
          )
        )
      )
    )
    .returning();

  if (retried) {
    return {
      claimed: true,
      duplicate: false,
      retried: true,
      status: 'received',
      event: retried,
    };
  }

  // Non-failed duplicate: preserve canonical status and increment delivery attempt counter.
  const [dup] = await executor
    .update(schema.webhookEvents)
    .set({
      attempts: sql`${schema.webhookEvents.attempts} + 1`,
    })
    .where(
      and(
        eq(schema.webhookEvents.provider, input.provider.slice(0, 64)),
        eq(schema.webhookEvents.providerEventId, input.providerEventId.slice(0, 255))
      )
    )
    .returning();

  return {
    claimed: false,
    duplicate: true,
    retried: false,
    status: 'ignored_dup',
    event: dup,
  };
}

export async function finalizeWebhookEvent(
  id: string,
  status: Exclude<WebhookEventStatus, 'received'>,
  opts: {
    organizationId?: string | null;
    lastError?: string | null;
    processedAt?: Date;
  } = {},
  executor: DbOrTx = getDb()
): Promise<void> {
  const safeError =
    opts.lastError === undefined
      ? undefined
      : opts.lastError === null
        ? null
        : opts.lastError.slice(0, 500);

  await executor
    .update(schema.webhookEvents)
    .set({
      status,
      processedAt: opts.processedAt ?? new Date(),
      ...(opts.organizationId !== undefined ? { organizationId: opts.organizationId } : {}),
      ...(safeError !== undefined ? { lastError: safeError } : {}),
    })
    .where(eq(schema.webhookEvents.id, id));
}

export async function getLastProcessedEventTimestamp(
  params: {
    provider: string;
    excludeEventId: string;
    organizationId?: string | null;
    summaryKey?: string;
    summaryValue?: string;
    eventTypePrefix?: string;
  },
  executor: DbOrTx = getDb()
): Promise<Date | null> {
  const conditions = [
    eq(schema.webhookEvents.provider, params.provider),
    eq(schema.webhookEvents.status, 'processed'),
    isNotNull(schema.webhookEvents.eventTimestamp),
    ne(schema.webhookEvents.id, params.excludeEventId),
  ];

  if (params.organizationId) {
    conditions.push(eq(schema.webhookEvents.organizationId, params.organizationId));
  }
  if (params.summaryKey && params.summaryValue) {
    conditions.push(
      sql`${schema.webhookEvents.payloadSummary}->>${params.summaryKey} = ${params.summaryValue}`
    );
  }
  if (params.eventTypePrefix) {
    conditions.push(
      sql`${schema.webhookEvents.eventType} LIKE ${`${params.eventTypePrefix}%`}`
    );
  }

  const [row] = await executor
    .select({ eventTimestamp: schema.webhookEvents.eventTimestamp })
    .from(schema.webhookEvents)
    .where(and(...conditions))
    .orderBy(desc(schema.webhookEvents.eventTimestamp))
    .limit(1);

  return row?.eventTimestamp ?? null;
}
