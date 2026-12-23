import { eq } from 'drizzle-orm';
import { ensureDbReady } from '../../../../lib/server/db';
import * as schema from '../../../../lib/server/db/schema';
import {
  countRecentBounces,
  verifyResendWebhookSignature,
} from '../../../../lib/server/delivery';
import { forwardInboundSupportEmail } from '../../../../lib/server/email';
import { jsonNoStore } from '../../../../lib/server/http';
import {
  claimWebhookEvent,
  finalizeWebhookEvent,
  getLastProcessedEventTimestamp,
  hashWebhookFallbackId,
  isStaleEventTimestamp,
  parseSvixTimestamp,
} from '../../../../lib/server/webhooks';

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
  const svixTimestamp = req.headers.get('svix-timestamp');
  const svixSignature = req.headers.get('svix-signature');
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret && process.env.NODE_ENV === 'production') {
    return jsonNoStore({ error: 'webhook_not_configured' }, 503);
  }
  if (!svixId || !svixTimestamp || !svixSignature) {
    return jsonNoStore({ error: 'missing_signature' }, 400);
  }
  if (secret) {
    const valid = verifyResendWebhookSignature({
      rawBody,
      svixId,
      svixTimestamp,
      svixSignature,
      secret,
    });
    if (!valid) {
      return jsonNoStore({ error: 'invalid_signature' }, 400);
    }
  }

  let payload: ResendWebhookPayload;
  try {
    payload = JSON.parse(rawBody) as ResendWebhookPayload;
  } catch {
    return jsonNoStore({ error: 'invalid_json' }, 400);
  }

  const emailId = payload.data?.email_id;
  const eventType = payload.type || 'unknown';
  const providerEventId = svixId?.trim() || hashWebhookFallbackId('resend', rawBody);
  const eventTimestamp = parseSvixTimestamp(svixTimestamp);
  const db = await ensureDbReady();
  const now = new Date();

  // Durable Postgres-backed webhook deduplication (no Redis dependency; retries allowed after 'failed').
  const claim = await claimWebhookEvent(
    {
      provider: 'resend',
      providerEventId,
      eventType,
      eventTimestamp,
      signatureValid: true,
      payloadSummary: {
        eventType,
        ...(emailId ? { emailId } : {}),
        recipientCount: Array.isArray(payload.data?.to) ? payload.data.to.length : 0,
        hasBounceMessage: Boolean(payload.data?.bounce?.message),
      },
      now,
    },
    db
  );

  if (!claim.claimed) {
    return jsonNoStore({ received: true, duplicate: true, status: 'ignored_dup' });
  }

  // Forward inbound emails received at @freeinvoice.live to the founder's Gmail
  if (payload.type === 'email.received' && emailId) {
    try {
      const result = await forwardInboundSupportEmail({
        emailId,
        from: payload.data?.from || '',
        to: Array.isArray(payload.data?.to) ? payload.data.to : [],
        subject: payload.data?.subject,
      });
      await finalizeWebhookEvent(claim.event.id, 'processed', { processedAt: now }, db);
      return jsonNoStore({ received: true, ...result });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[resend-inbound] forward failed:', msg);
      await finalizeWebhookEvent(
        claim.event.id,
        'failed',
        { lastError: msg, processedAt: now },
        db
      );
      // Return 500 so Resend/Svix retries delivery and durable claim allows reclaim on 'failed'.
      return jsonNoStore({ error: 'forward_failed' }, 500);
    }
  }

  const nextStatus = payload.type ? mapResendEventToStatus(payload.type) : null;
  if (!nextStatus || !emailId) {
    await finalizeWebhookEvent(claim.event.id, 'processed', { processedAt: now }, db);
    return jsonNoStore({ received: true, ignored: true });
  }

  try {
    const outcome = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(schema.invoiceDeliveries)
        .where(eq(schema.invoiceDeliveries.providerMessageId, emailId))
        .for('update')
        .limit(1);

      if (!existing) {
        await finalizeWebhookEvent(claim.event.id, 'processed', { processedAt: now }, tx);
        return { matched: false as const };
      }

      // Out-of-order guard inside row-locked tx: compare incoming Svix timestamp against last processed webhook for this emailId
      const lastProcessedTs = eventTimestamp
        ? await getLastProcessedEventTimestamp(
            {
              provider: 'resend',
              excludeEventId: claim.event.id,
              organizationId: existing.organizationId,
              summaryKey: 'emailId',
              summaryValue: emailId,
            },
            tx
          )
        : null;

      const timestampStale = isStaleEventTimestamp(eventTimestamp, lastProcessedTs);

      // Monotonic progression: never regress opened -> delivered or delivered -> sent on out-of-order webhooks
      const currentRank = DELIVERY_STATUS_RANK[existing.status] ?? 0;
      const nextRank = DELIVERY_STATUS_RANK[nextStatus] ?? 0;
      const rankAllowsUpdate =
        nextRank > currentRank || (nextStatus === 'complained' && existing.status !== 'complained');
      const shouldUpdateStatus = !timestampStale && rankAllowsUpdate;

      const updated = shouldUpdateStatus
        ? (
            await tx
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
      if (shouldUpdateStatus && nextStatus === 'complained' && existing.status !== 'complained') {
        await tx
          .update(schema.organization)
          .set({
            emailSendingPaused: true,
            emailPauseReason:
              'Email sending was paused automatically after a recipient reported spam. Contact support@freeinvoice.live to review.',
            updatedAt: now,
          })
          .where(eq(schema.organization.id, updated.organizationId));
      } else if (shouldUpdateStatus && nextStatus === 'bounced' && existing.status !== 'bounced') {
        const bounces24h = await countRecentBounces(updated.organizationId, now, tx);
        if (bounces24h >= 3) {
          await tx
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

      await finalizeWebhookEvent(
        claim.event.id,
        shouldUpdateStatus ? 'processed' : 'ignored_stale',
        { organizationId: existing.organizationId, processedAt: now },
        tx
      );

      return {
        matched: true as const,
        status: updated.status,
        ignoredOutOfOrder: !shouldUpdateStatus,
      };
    });

    if (!outcome.matched) {
      return jsonNoStore({ received: true, matched: false });
    }
    return jsonNoStore({
      received: true,
      matched: true,
      status: outcome.status,
      ignoredOutOfOrder: outcome.ignoredOutOfOrder,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[resend-webhook] processing failed:', msg);
    await finalizeWebhookEvent(
      claim.event.id,
      'failed',
      { lastError: msg, processedAt: now },
      db
    );
    return jsonNoStore({ error: 'webhook_processing_error' }, 500);
  }
}
