import { createHash, timingSafeEqual } from 'node:crypto';
import { runArAutomation } from '../../../../lib/server/arAutomation';
import { handleApiError, jsonNoStore } from '../../../../lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

function extractBearerToken(headerValue: string | null): string | null {
  if (!headerValue) return null;
  const match = /^Bearer\s+(.+)$/i.exec(headerValue.trim());
  if (!match) return null;
  const token = match[1].trim();
  return token.length > 0 ? token : null;
}

async function handleCronRequest(req: Request) {
  try {
    const secret = process.env.CRON_SECRET?.trim() || '';
    if (!secret) {
      return jsonNoStore(
        {
          error: 'server_error',
          message: 'CRON_SECRET is not configured.',
        },
        503
      );
    }

    const token = extractBearerToken(req.headers.get('authorization'));
    if (!token || !timingSafeEqual(digest(token), digest(secret))) {
      return jsonNoStore(
        {
          error: 'unauthorized',
          message: 'Invalid cron authorization.',
        },
        401
      );
    }

    const result = await runArAutomation(new Date());
    return jsonNoStore(result, 200);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function GET(req: Request) {
  return handleCronRequest(req);
}

export async function POST(req: Request) {
  return handleCronRequest(req);
}
