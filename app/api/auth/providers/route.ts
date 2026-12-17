import { isDevMagicLinkEnabled } from '../../../../lib/server/email';
import { jsonNoStore } from '../../../../lib/server/http';
import { isClerkServerConfigured } from '../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const clerkEnabled = isClerkServerConfigured();
  const googleEnabled = Boolean(
    clerkEnabled || (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)
  );
  return jsonNoStore({
    clerkEnabled,
    googleEnabled,
    devMagicLink: !clerkEnabled && isDevMagicLinkEnabled(),
  });
}
