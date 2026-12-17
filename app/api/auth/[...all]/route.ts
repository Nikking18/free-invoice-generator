import { toNextJsHandler } from 'better-auth/next-js';
import { getAuth } from '../../../../lib/auth';
import { ensureDbReady } from '../../../../lib/server/db';
import { jsonNoStore } from '../../../../lib/server/http';
import { isClerkServerConfigured } from '../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  if (isClerkServerConfigured()) {
    return jsonNoStore({ error: 'not_found', message: 'Not found.' }, 404);
  }
  await ensureDbReady();
  return toNextJsHandler(getAuth()).GET(req);
}

export async function POST(req: Request) {
  if (isClerkServerConfigured()) {
    return jsonNoStore({ error: 'not_found', message: 'Not found.' }, 404);
  }
  await ensureDbReady();
  return toNextJsHandler(getAuth()).POST(req);
}
