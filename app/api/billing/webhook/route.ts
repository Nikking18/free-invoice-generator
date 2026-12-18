import { getBillingProvider } from '../../../../lib/billing/dodo';
import { processBillingEvent } from '../../../../lib/billing/sync';
import { ensureDbReady } from '../../../../lib/server/db';
import { jsonNoStore } from '../../../../lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const webhookId = req.headers.get('webhook-id') || '';
  const webhookSignature = req.headers.get('webhook-signature') || '';
  const webhookTimestamp = req.headers.get('webhook-timestamp') || '';

  if (!webhookId || !webhookSignature || !webhookTimestamp) {
    return jsonNoStore(
      { error: 'missing_signature', message: 'Missing Dodo Payments webhook signature headers.' },
      400
    );
  }

  let rawBody: string;
  try {
    rawBody = await req.text();
  } catch {
    return jsonNoStore({ error: 'invalid_body', message: 'Could not read request body.' }, 400);
  }

  const provider = getBillingProvider();
  let event;
  try {
    event = await provider.verifyAndParseWebhook(rawBody, req.headers);
  } catch (err) {
    console.error('[billing/webhook] signature verification failed:', err);
    return jsonNoStore(
      { error: 'invalid_signature', message: 'Webhook signature verification failed.' },
      400
    );
  }

  try {
    await ensureDbReady();
    const result = await processBillingEvent(event);
    return jsonNoStore({
      received: true,
      duplicate: result.duplicate,
      processed: result.processed,
    });
  } catch (err) {
    console.error('[billing/webhook] event processing error:', err);
    return jsonNoStore(
      { error: 'webhook_processing_error', message: 'Failed to process billing event.' },
      500
    );
  }
}
