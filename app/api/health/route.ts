import { sql } from 'drizzle-orm';
import { ensureDbReady } from '../../../lib/server/db';
import { jsonNoStore } from '../../../lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Lightweight readiness probe: DB ping only, never env values or error details. */
export async function GET() {
  try {
    const db = await ensureDbReady();
    await db.execute(sql`select 1`);
    return jsonNoStore({ ok: true, db: 'ok' }, 200);
  } catch {
    return jsonNoStore({ ok: false, db: 'error' }, 503);
  }
}
