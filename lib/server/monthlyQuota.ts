import { and, eq, sql } from 'drizzle-orm';
import { getEntitlements } from '../entitlements';
import { getDb } from './db';
import { usageMonthly } from './db/schema';
import { getQuotaStore, RETRY_GRACE_SECONDS } from './quota';

export interface MonthlyQuotaResult {
  allowed: boolean;
  used: number;
  limit: number;
  remaining: number;
  resetsAt: string;
  retry: boolean;
}

export function utcMonth(now: Date = new Date()): string {
  return now.toISOString().slice(0, 7); // 'YYYY-MM'
}

export function nextUtcMonthIso(now: Date = new Date()): string {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0, 0)
  ).toISOString();
}

const freeRetryKey = (orgId: string, month: string, contentHash: string) =>
  `quota:free:idem:${month}:${orgId}:${contentHash}`;

/**
 * Atomic monthly quota check + increment in Postgres `usage_monthly`.
 * Concurrent tabs racing on the 10th export serialize on the PK index lock:
 * only ONE gets a returned row; the second receives 0 rows -> denied (429).
 */
export async function consumeFreeMonthlyQuota(
  organizationId: string,
  contentHash: string,
  now: Date = new Date()
): Promise<MonthlyQuotaResult> {
  const limit = getEntitlements('free').pdfLimit!.count; // 10
  const month = utcMonth(now);
  const resetsAt = nextUtcMonthIso(now);
  const db = getDb();

  // 1. Best-effort 15-min retry grace for exact re-downloads
  const retryKey = freeRetryKey(organizationId, month, contentHash);
  try {
    const alreadyGrace = await getQuotaStore().peek(retryKey);
    if (alreadyGrace >= 1) {
      const used = await peekFreeMonthlyUsed(organizationId, now);
      return {
        allowed: true,
        used,
        limit,
        remaining: Math.max(0, limit - used),
        resetsAt,
        retry: true,
      };
    }
  } catch {
    // Redis unavailable -> fall through to authoritative Postgres counter
  }

  // 2. Single atomic SQL upsert with conditional WHERE guard
  const res = await db.execute(sql`
    INSERT INTO usage_monthly (organization_id, month, pdf_exports_count, updated_at)
    VALUES (${organizationId}, ${month}, 1, now())
    ON CONFLICT (organization_id, month)
    DO UPDATE SET
      pdf_exports_count = usage_monthly.pdf_exports_count + 1,
      updated_at = now()
    WHERE usage_monthly.pdf_exports_count < ${limit}
    RETURNING pdf_exports_count
  `);

  const row = res.rows[0] as { pdf_exports_count?: number } | undefined;
  if (!row) {
    return {
      allowed: false,
      used: limit,
      limit,
      remaining: 0,
      resetsAt,
      retry: false,
    };
  }

  const used = Number(row.pdf_exports_count);

  // 3. Record 15-min retry grace best-effort (never fail export if Redis errors)
  try {
    await getQuotaStore().consume(
      retryKey,
      `${retryKey}:g`,
      1,
      RETRY_GRACE_SECONDS,
      RETRY_GRACE_SECONDS
    );
  } catch {
    /* ignore */
  }

  return {
    allowed: true,
    used,
    limit,
    remaining: Math.max(0, limit - used),
    resetsAt,
    retry: false,
  };
}

export async function refundFreeMonthlyQuota(
  organizationId: string,
  contentHash: string,
  now: Date = new Date()
): Promise<void> {
  const month = utcMonth(now);
  const db = getDb();
  try {
    await db
      .update(usageMonthly)
      .set({
        pdfExportsCount: sql`GREATEST(0, ${usageMonthly.pdfExportsCount} - 1)`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(usageMonthly.organizationId, organizationId),
          eq(usageMonthly.month, month)
        )
      );
  } catch (err) {
    console.error('[monthly-quota] refund failed:', err);
  }
  try {
    const retryKey = freeRetryKey(organizationId, month, contentHash);
    await getQuotaStore().refund(retryKey, `${retryKey}:g`);
  } catch {
    /* ignore */
  }
}

export async function peekFreeMonthlyUsed(
  organizationId: string,
  now: Date = new Date()
): Promise<number> {
  const month = utcMonth(now);
  const [row] = await getDb()
    .select({ count: usageMonthly.pdfExportsCount })
    .from(usageMonthly)
    .where(
      and(
        eq(usageMonthly.organizationId, organizationId),
        eq(usageMonthly.month, month)
      )
    )
    .limit(1);
  return row?.count ?? 0;
}

/** Non-blocking analytics increment for unlimited paid/trial workspaces. */
export async function recordUnlimitedPdfExport(
  organizationId: string,
  now: Date = new Date()
): Promise<void> {
  const month = utcMonth(now);
  try {
    await getDb().execute(sql`
      INSERT INTO usage_monthly (organization_id, month, pdf_exports_count, updated_at)
      VALUES (${organizationId}, ${month}, 1, now())
      ON CONFLICT (organization_id, month)
      DO UPDATE SET
        pdf_exports_count = usage_monthly.pdf_exports_count + 1,
        updated_at = now()
    `);
  } catch (err) {
    console.error('[monthly-quota] analytics increment failed:', err);
  }
}
