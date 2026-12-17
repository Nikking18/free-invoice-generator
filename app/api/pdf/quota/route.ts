import { NextResponse } from 'next/server';
import { clientIp, dailyIpHash } from '../../../../lib/server/ip';
import { peekGuestQuota } from '../../../../lib/server/quota';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** How many guest PDFs this network has left today (does not use one). */
export async function GET(req: Request) {
  const ipHash = dailyIpHash(clientIp(req.headers));
  const quota = await peekGuestQuota(ipHash);
  return NextResponse.json(
    { plan: 'guest', quota: { limit: quota.limit, remaining: quota.remaining, resetsAt: quota.resetsAt } },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
