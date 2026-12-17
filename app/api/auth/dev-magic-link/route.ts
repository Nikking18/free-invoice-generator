import { getDevMagicLink, isDevMagicLinkEnabled } from '../../../../lib/server/email';
import { jsonNoStore } from '../../../../lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  if (!isDevMagicLinkEnabled()) {
    return jsonNoStore({ error: 'not_found', message: 'Not found.' }, 404);
  }

  const { searchParams } = new URL(req.url);
  const email = searchParams.get('email')?.trim() ?? '';
  if (!email) {
    return jsonNoStore(
      { error: 'validation_error', message: 'Email query parameter is required.' },
      400
    );
  }

  const entry = getDevMagicLink(email);
  if (!entry) {
    return jsonNoStore(
      { error: 'not_found', message: 'No active magic link found for this email.' },
      404
    );
  }

  return jsonNoStore({
    url: entry.url,
    expiresAt: new Date(entry.expiresAt).toISOString(),
  });
}
