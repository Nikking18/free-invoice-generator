import { toNextJsHandler } from 'better-auth/next-js';
import { getAuth } from '../../../../lib/auth';
import { ensureDbReady } from '../../../../lib/server/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  await ensureDbReady();
  return toNextJsHandler(getAuth()).GET(req);
}

export async function POST(req: Request) {
  await ensureDbReady();
  return toNextJsHandler(getAuth()).POST(req);
}
