import { headers } from 'next/headers';
import { forbidden, unauthorized } from 'next/navigation';
import { isAdminEmail } from '../../lib/server/admin';
import { getAuthenticatedIdentity } from '../../lib/server/session';

export const dynamic = 'force-dynamic';

export default async function AdminPage() {
  const hdrs = await headers();
  const origin =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.BETTER_AUTH_URL ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'http://localhost:3000');

  const req = new Request(`${origin.replace(/\/+$/, '')}/admin`, {
    headers: new Headers(hdrs),
  });

  const identity = await getAuthenticatedIdentity(req);
  if (!identity) {
    unauthorized();
  }

  if (!identity.user.emailVerified || !isAdminEmail(identity.user.email)) {
    forbidden();
  }

  const { AdminConsoleClient } = await import('../../components/admin/AdminConsoleClient');
  return <AdminConsoleClient adminEmail={identity.user.email} />;
}
