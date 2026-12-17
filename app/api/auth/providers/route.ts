import { isDevMagicLinkEnabled } from '../../../../lib/server/email';
import { jsonNoStore } from '../../../../lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const googleEnabled = Boolean(
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
  );
  const devMagicLink = isDevMagicLinkEnabled();

  return jsonNoStore({
    googleEnabled,
    devMagicLink,
  });
}
