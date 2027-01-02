import { sql } from 'drizzle-orm';
import { ensureDbReady } from '../../../lib/server/db';
import { ApiError, jsonNoStore } from '../../../lib/server/http';
import { enforceRateLimit, ipRateLimitIdentifier } from '../../../lib/server/rateLimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PROBE_TIMEOUT_MS = 7_000;

/** Lightweight readiness probe: rate-limited, bounded DB ping only, never env values or error details. */
export async function GET(req: Request) {
  try {
    await enforceRateLimit({
      key: `health:${ipRateLimitIdentifier(req)}`,
      limit: 60,
      windowSeconds: 60,
      req,
    });
  } catch (err) {
    if (err instanceof ApiError && err.status === 429) {
      return jsonNoStore(
        { ok: false, db: 'rate_limited' },
        429,
        { 'Retry-After': String(err.extra?.retryAfter ?? 60) }
      );
    }
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const probe = (async () => {
      const db = await ensureDbReady();
      await db.execute(sql`select 1`);
    })();
    probe.catch(() => {});
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('probe_timeout')), PROBE_TIMEOUT_MS);
    });
    await Promise.race([probe, timeout]);
    return jsonNoStore({ ok: true, db: 'ok' }, 200);
  } catch {
    return jsonNoStore({ ok: false, db: 'error' }, 503);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
