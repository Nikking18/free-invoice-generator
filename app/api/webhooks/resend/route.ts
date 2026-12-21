import { eq } from 'drizzle-orm';
import { ensureDbReady } from '../../../../lib/server/db';
import * as schema from '../../../../lib/server/db/schema';
import {
  countRecentBounces,
  verifyResendWebhookSignature,
} from '../../../../lib/server/delivery';
import { forwardInboundSupportEmail } from '../../../../lib/server/email';
import { jsonNoStore } from '../../../../lib/server/http';
import { claimOnce } from '../../../../lib/server/rateLimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DELIVERY_STATUS_RANK: Record<string, number> = {
  sent: 1,
  delivered: 2,
  opened: 3,
  bounced: 4,
  complained: 5,
  failed: 4,
};

interface ResendWebhookPayload {
  type?: string;
  data?: {
    email_id?: string;
    from?: string;
    to?: string[];
    subject?: string;
    bounce?: { message?: string };
  };
}

function mapResendEventToStatus(
  type: string
): 'delivered' | 'opened' | 'bounced' | 'complained' | null {
  switch (type) {
    case 'email.delivered':
      return 'delivered';
    case 'email.opened':
      return 'opened';
    case 'email.bounced':
      return 'bounced';
    case 'email.complained':
      return 'complained';
    default:
      return null;
  }
}

export async function POST(req: Request) {
  let rawBody: string;
  try {
    rawBody = await req.text();
  } catch {
    return jsonNoStore({ error: 'invalid_body' }, 400);
  }

  const svixId = req.headers.get('svix-id');
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (secret) {
    const valid = verifyResendWebhookSignature({
      rawBody,
      svixId,
      svixTimestamp: req.headers.get('svix-timestamp'),
      svixSignature: req.headers.get('svix-signature'),
      secret,
    });
    if (!valid) {
      return jsonNoStore({ error: 'invalid_signature' }, 400);
    }
  } else if (process.env.NODE_ENV === 'production') {
    return jsonNoStore({ error: 'webhook_not_configured' }, 503);
  }

  // Deduplicate Svix retries/replays within 15 minutes (> 300s Svix signature window)
  if (svixId) {
    const firstSeen = await claimOnce(`resend-svix:${svixId}`, 900);
    if (!firstSeen) {
      return jsonNoStore({ received: true, duplicate: true });
    }
  }

  let payload: ResendWebhookPayload;
  try {
    payload = JSON.parse(rawBody) as ResendWebhookPayload;
  } catch {
    return jsonNoStore({ error: 'invalid_json' }, 400);
  }

  const emailId = payload.data?.email_id;

  // Forward inbound emails received at @freeinvoice.live to the founder's Gmail
  if (payload.type === 'email.received' && emailId) {
    try {
      const result = await forwardInboundSupportEmail({
        emailId,
        from: payload.data?.from || '',
        to: Array.isArray(payload.data?.to) ? payload.data.to : [],
        subject: payload.data?.subject,
      });
      return jsonNoStore({ received: true, ...result });
    } catch (err) {
      console.error('[resend-inbound] forward failed:', err instanceof Error ? err.message : err);
      // Return 500 so Resend/Svix retries delivery instead of dropping support mail.
      return jsonNoStore({ error: 'forward_failed' }, 500);
    }
  }

  const nextStatus = payload.type ? mapResendEventToStatus(payload.type) : null;
  if (!nextStatus || !emailId) {
    return jsonNoStore({ received: true, ignored: true });
  }

  const db = await ensureDbReady();
  const now = new Date();

  const [existing] = await db
    .select()
    .from(schema.invoiceDeliveries)
    .where(eq(schema.invoiceDeliveries.providerMessageId, emailId))
    .limit(1);

  if (!existing) {
    return jsonNoStore({ received: true, matched: false });
  }

  // Monotonic progression: never regress opened -> delivered or delivered -> sent on out-of-order webhooks
  const currentRank = DELIVERY_STATUS_RANK[existing.status] ?? 0;
  const nextRank = DELIVERY_STATUS_RANK[nextStatus] ?? 0;
  const shouldUpdateStatus = nextRank > currentRank || (nextStatus === 'complained' && existing.status !== 'complained');

  const updated = shouldUpdateStatus
    ? (
        await db
          .update(schema.invoiceDeliveries)
          .set({
            status: nextStatus,
            ...(payload.data?.bounce?.message
              ? { errorMessage: payload.data.bounce.message.slice(0, 400) }
              : {}),
            updatedAt: now,
          })
          .where(eq(schema.invoiceDeliveries.id, existing.id))
          .returning()
      )[0] ?? existing
    : existing;

  // Anti-abuse auto-pause: pause workspace email sending immediately on spam complaint or >= 3 bounces/24h
  if (nextStatus === 'complained' && existing.status !== 'complained') {
    await db
      .update(schema.organization)
      .set({
        emailSendingPaused: true,
        emailPauseReason:
          'Email sending was paused automatically after a recipient reported spam. Contact support@freeinvoice.live to review.',
        updatedAt: now,
      })
      .where(eq(schema.organization.id, updated.organizationId));
  } else if (nextStatus === 'bounced' && existing.status !== 'bounced') {
    const bounces24h = await countRecentBounces(updated.organizationId, now);
    if (bounces24h >= 3) {
      await db
        .update(schema.organization)
        .set({
          emailSendingPaused: true,
          emailPauseReason:
            'Email sending was paused automatically after multiple bounced recipient emails in 24 hours. Contact support@freeinvoice.live to review.',
          updatedAt: now,
        })
        .where(eq(schema.organization.id, updated.organizationId));
    }
  }

  return jsonNoStore({
    received: true,
    matched: true,
    status: updated.status,
    ignoredOutOfOrder: !shouldUpdateStatus,
  });
}
