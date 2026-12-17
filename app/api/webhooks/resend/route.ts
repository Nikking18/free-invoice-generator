import { eq } from 'drizzle-orm';
import { ensureDbReady } from '../../../../lib/server/db';
import * as schema from '../../../../lib/server/db/schema';
import {
  countRecentBounces,
  verifyResendWebhookSignature,
} from '../../../../lib/server/delivery';
import { jsonNoStore } from '../../../../lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface ResendWebhookPayload {
  type?: string;
  data?: {
    email_id?: string;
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

  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (secret) {
    const valid = verifyResendWebhookSignature({
      rawBody,
      svixId: req.headers.get('svix-id'),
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

  let payload: ResendWebhookPayload;
  try {
    payload = JSON.parse(rawBody) as ResendWebhookPayload;
  } catch {
    return jsonNoStore({ error: 'invalid_json' }, 400);
  }

  const nextStatus = payload.type ? mapResendEventToStatus(payload.type) : null;
  const emailId = payload.data?.email_id;
  if (!nextStatus || !emailId) {
    return jsonNoStore({ received: true, ignored: true });
  }

  const db = await ensureDbReady();
  const now = new Date();

  const [updated] = await db
    .update(schema.invoiceDeliveries)
    .set({
      status: nextStatus,
      ...(payload.data?.bounce?.message
        ? { errorMessage: payload.data.bounce.message.slice(0, 400) }
        : {}),
      updatedAt: now,
    })
    .where(eq(schema.invoiceDeliveries.providerMessageId, emailId))
    .returning();

  if (!updated) {
    return jsonNoStore({ received: true, matched: false });
  }

  // Anti-abuse auto-pause: pause workspace email sending immediately on spam complaint or >= 3 bounces/24h
  if (nextStatus === 'complained') {
    await db
      .update(schema.organization)
      .set({
        emailSendingPaused: true,
        emailPauseReason:
          'Email sending was paused automatically after a recipient reported spam. Contact support to review.',
        updatedAt: now,
      })
      .where(eq(schema.organization.id, updated.organizationId));
  } else if (nextStatus === 'bounced') {
    const bounces24h = await countRecentBounces(updated.organizationId, now);
    if (bounces24h >= 3) {
      await db
        .update(schema.organization)
        .set({
          emailSendingPaused: true,
          emailPauseReason:
            'Email sending was paused automatically after multiple bounced recipient emails in 24 hours.',
          updatedAt: now,
        })
        .where(eq(schema.organization.id, updated.organizationId));
    }
  }

  return jsonNoStore({ received: true, matched: true, status: nextStatus });
}
