import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as RESEND_WEBHOOK_POST } from '../../app/api/webhooks/resend/route';
import { GET as TAX_RATES_GET, POST as TAX_RATES_POST } from '../../app/api/v1/tax-rates/route';
import {
  DELETE as TAX_RATE_DELETE,
  GET as TAX_RATE_GET,
  PUT as TAX_RATE_PUT,
} from '../../app/api/v1/tax-rates/[id]/route';
import type { NormalizedBillingEvent } from '../billing/provider';
import { processBillingEvent, syncOrgFromCheckoutSession } from '../billing/sync';
import * as dodoMod from '../billing/dodo';
import * as schema from '../server/db/schema';
import * as emailMod from '../server/email';
import { bpsToPercent, percentToBps } from '../server/money';
import { resetRateLimitStoreForTests, setRateLimitStoreForTests } from '../server/rateLimit';
import * as sessionMod from '../server/session';
import type { OrgContext } from '../server/session';
import {
  claimWebhookEvent,
  finalizeWebhookEvent,
  isStaleEventTimestamp,
  sanitizeWebhookSummary,
} from '../server/webhooks';
import { TAX_RATE_PRESETS, formatTaxRatePercent } from '../taxRatePresets';
import { createTestDb, seedWorkspace, type TestDbHandle } from './helpers/testDb';

function signSvix(params: {
  svixId: string;
  timestampSec: number;
  rawBody: string;
  secretBase64: string;
}): string {
  const key = Buffer.from(params.secretBase64, 'base64');
  const payload = `${params.svixId}.${params.timestampSec}.${params.rawBody}`;
  const sig = createHmac('sha256', key).update(payload).digest('base64');
  return `v1,${sig}`;
}

describe('R1b T-R1b-03: tax_rates, webhook_events & migration 0005', () => {
  let dbHandle: TestDbHandle | null = null;
  const origResendSecret = process.env.RESEND_WEBHOOK_SECRET;
  const testSecretB64 = Buffer.from('r1b_test_webhook_secret_32_bytes!!').toString('base64');

  beforeEach(() => {
    resetRateLimitStoreForTests();
    process.env.RESEND_WEBHOOK_SECRET = `whsec_${testSecretB64}`;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    resetRateLimitStoreForTests();
    if (origResendSecret === undefined) {
      delete process.env.RESEND_WEBHOOK_SECRET;
    } else {
      process.env.RESEND_WEBHOOK_SECRET = origResendSecret;
    }
    if (dbHandle) {
      await dbHandle.close();
      dbHandle = null;
    }
  });

  it('defines regional tax presets including exact QST 9.975% precision alongside bps compatibility', () => {
    expect(TAX_RATE_PRESETS).toHaveLength(12);

    const byId = new Map(TAX_RATE_PRESETS.map((p) => [p.id, p]));
    expect(byId.get('ca-gst')).toMatchObject({ regionCode: 'CA', rateBps: 500, ratePpm: 50000, taxType: 'standard' });
    expect(byId.get('ca-qc-qst')).toMatchObject({
      regionCode: 'CA-QC',
      rateBps: percentToBps(9.975), // 998 (money.ts rounds to 2 decimal %)
      ratePpm: 99750, // exact 9.975%
      taxType: 'secondary',
    });
    expect(bpsToPercent(998)).toBe(9.98);
    expect(formatTaxRatePercent(998, 99750)).toBe('9.975%');
    expect(formatTaxRatePercent(1900, 190000)).toBe('19%');
    expect(byId.get('ca-on-hst')).toMatchObject({ regionCode: 'CA-ON', rateBps: 1300, taxType: 'standard' });
    expect(byId.get('de-mwst')).toMatchObject({ regionCode: 'DE', rateBps: 1900, taxType: 'standard' });
    expect(byId.get('de-19-ustg')).toMatchObject({ regionCode: 'DE', rateBps: 0, taxType: 'small_business_exempt' });
    expect(byId.get('de-13b-ustg')).toMatchObject({ regionCode: 'DE', rateBps: 0, taxType: 'reverse_charge' });
    expect(byId.get('gb-vat')).toMatchObject({ regionCode: 'GB', rateBps: 2000, taxType: 'standard' });
  });

  it('enforces tax_rates CRUD, org isolation, default uniqueness swap, Zod validation, soft-archive, and atomic audit logs', async () => {
    dbHandle = await createTestDb();
    const orgA = await seedWorkspace(dbHandle.db, { email: 'owner-a@tax.test', plan: 'business' });
    const orgB = await seedWorkspace(dbHandle.db, { email: 'owner-b@tax.test', plan: 'business' });
    const memberA: OrgContext = { ...orgA, role: 'member' };
    const accountantA: OrgContext = { ...orgA, role: 'accountant' };
    const approverA: OrgContext = { ...orgA, role: 'approver' };
    const viewerA: OrgContext = { ...orgA, role: 'viewer' };

    // Validation: out-of-range rateBps rejected
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const badRateRes = await TAX_RATES_POST(
      new Request('http://localhost:3000/api/v1/tax-rates', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ name: 'Bad Tax', rateBps: 10001 }),
      })
    );
    expect(badRateRes.status).toBe(400);

    // RBAC: member/approver/viewer cannot write; accountant can write; all 6 can read
    for (const deniedCtx of [memberA, approverA, viewerA]) {
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(deniedCtx);
      const deniedRes = await TAX_RATES_POST(
        new Request('http://localhost:3000/api/v1/tax-rates', {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
          body: JSON.stringify({ name: 'Nope', rateBps: 500 }),
        })
      );
      expect(deniedRes.status).toBe(403);
    }

    // Create default GST in Org A as owner (strips HTML tags from statutoryNote)
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const create1 = await TAX_RATES_POST(
      new Request('http://localhost:3000/api/v1/tax-rates', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({
          name: 'Canada GST',
          regionCode: 'CA',
          rateBps: 500,
          taxType: 'standard',
          statutoryNote: '<b>Federal GST</b>',
          isDefault: true,
        }),
      })
    );
    expect(create1.status).toBe(201);
    const rate1 = (await create1.json()).taxRate;
    expect(rate1.statutoryNote).toBe('Federal GST');
    expect(rate1.isDefault).toBe(true);
    expect(rate1.ratePercent).toBe(5);

    // Create exact QST 9.975% as accountant AND swap default cleanly inside tx
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(accountantA);
    const create2 = await TAX_RATES_POST(
      new Request('http://localhost:3000/api/v1/tax-rates', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({
          name: 'QST 9.975%',
          regionCode: 'CA-QC',
          ratePercent: 9.975,
          taxType: 'secondary',
          isDefault: true,
        }),
      })
    );
    expect(create2.status).toBe(201);
    const rate2 = (await create2.json()).taxRate;
    expect(rate2.rateBps).toBe(998);
    expect(rate2.ratePpm).toBe(99750);
    expect(rate2.ratePercent).toBe(9.975);
    expect(rate2.isDefault).toBe(true);

    // Previous default cleared atomically
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(viewerA);
    const listA = await TAX_RATES_GET(new Request('http://localhost:3000/api/v1/tax-rates'));
    expect(listA.status).toBe(200);
    const listABody = await listA.json();
    expect(listABody.taxRates).toHaveLength(2);
    expect(listABody.presets).toHaveLength(12);
    expect(listABody.taxRates.find((r: { id: string }) => r.id === rate1.id).isDefault).toBe(false);
    expect(listABody.taxRates.find((r: { id: string }) => r.id === rate2.id).isDefault).toBe(true);

    // Org isolation: Org B cannot list, read, update, or archive Org A rates
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgB);
    const listB = await TAX_RATES_GET(new Request('http://localhost:3000/api/v1/tax-rates'));
    expect((await listB.json()).taxRates).toHaveLength(0);

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgB);
    expect(
      (
        await TAX_RATE_GET(new Request(`http://localhost:3000/api/v1/tax-rates/${rate1.id}`), {
          params: Promise.resolve({ id: rate1.id }),
        })
      ).status
    ).toBe(404);

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgB);
    expect(
      (
        await TAX_RATE_PUT(
          new Request(`http://localhost:3000/api/v1/tax-rates/${rate1.id}`, {
            method: 'PUT',
            headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
            body: JSON.stringify({ name: 'Hijack' }),
          }),
          { params: Promise.resolve({ id: rate1.id }) }
        )
      ).status
    ).toBe(404);

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgB);
    expect(
      (
        await TAX_RATE_DELETE(
          new Request(`http://localhost:3000/api/v1/tax-rates/${rate1.id}`, {
            method: 'DELETE',
            headers: { origin: 'http://localhost:3000' },
          }),
          { params: Promise.resolve({ id: rate1.id }) }
        )
      ).status
    ).toBe(404);

    // PUT swaps default back to rate1
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const putRes = await TAX_RATE_PUT(
      new Request(`http://localhost:3000/api/v1/tax-rates/${rate1.id}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ isDefault: true }),
      }),
      { params: Promise.resolve({ id: rate1.id }) }
    );
    expect(putRes.status).toBe(200);
    expect((await putRes.json()).taxRate.isDefault).toBe(true);

    // DELETE soft-archives row, clears isDefault, preserves DB row
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const delRes = await TAX_RATE_DELETE(
      new Request(`http://localhost:3000/api/v1/tax-rates/${rate1.id}`, {
        method: 'DELETE',
        headers: { origin: 'http://localhost:3000' },
      }),
      { params: Promise.resolve({ id: rate1.id }) }
    );
    expect(delRes.status).toBe(200);
    const archivedBody = (await delRes.json()).taxRate;
    expect(archivedBody.archivedAt).toBeTruthy();
    expect(archivedBody.isDefault).toBe(false);

    // Double archive -> 409
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const dupDelRes = await TAX_RATE_DELETE(
      new Request(`http://localhost:3000/api/v1/tax-rates/${rate1.id}`, {
        method: 'DELETE',
        headers: { origin: 'http://localhost:3000' },
      }),
      { params: Promise.resolve({ id: rate1.id }) }
    );
    expect(dupDelRes.status).toBe(409);

    // Verify audit_logs captured created / created / updated / archived
    const audits = await dbHandle.db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.organizationId, orgA.organization.id));
    expect(audits.map((a) => a.action).sort()).toEqual([
      'tax_rate.archived',
      'tax_rate.created',
      'tax_rate.created',
      'tax_rate.updated',
    ]);
  });

  it('deduplicates webhook_events durably, allows retry after failed status, flags stale timestamps, and sanitizes summaries', async () => {
    dbHandle = await createTestDb();

    // Sanitizer strips secrets and caps length
    const summary = sanitizeWebhookSummary({
      eventType: 'payment.succeeded',
      apiKey: 'sk_live_nope',
      webhookSecret: 'whsec_nope',
      authorization: 'Bearer abc',
      rawBody: '{"secret":"x"}',
      safeFlag: true,
    });
    expect(summary?.eventType).toBe('payment.succeeded');
    expect(summary?.safeFlag).toBe(true);
    expect(summary?.apiKey).toBe('[REDACTED]');
    expect(summary?.webhookSecret).toBe('[REDACTED]');
    expect(summary?.authorization).toBe('[REDACTED]');
    expect(summary?.rawBody).toBeUndefined();

    expect(
      isStaleEventTimestamp(new Date('2026-12-23T09:00:00Z'), new Date('2026-12-23T09:05:00Z'))
    ).toBe(true);
    expect(
      isStaleEventTimestamp(new Date('2026-12-23T09:05:00Z'), new Date('2026-12-23T09:05:00Z'))
    ).toBe(false);

    // First claim succeeds
    const c1 = await claimWebhookEvent({
      provider: 'resend',
      providerEventId: 'msg_1',
      eventType: 'email.received',
      eventTimestamp: new Date('2026-12-23T09:00:00Z'),
      payloadSummary: { eventType: 'email.received', secret: 'top_secret' },
    });
    expect(c1.claimed).toBe(true);
    expect(c1.duplicate).toBe(false);
    expect(c1.event.attempts).toBe(1);
    expect((c1.event.payloadSummary as Record<string, unknown>)?.secret).toBe('[REDACTED]');

    // Mark failed -> retry MUST succeed and increment attempts
    await finalizeWebhookEvent(c1.event.id, 'failed', { lastError: 'network timeout' });
    const cRetry = await claimWebhookEvent({
      provider: 'resend',
      providerEventId: 'msg_1',
      eventType: 'email.received',
    });
    expect(cRetry.claimed).toBe(true);
    expect(cRetry.retried).toBe(true);
    expect(cRetry.event.attempts).toBe(2);

    // Mark processed -> duplicate rejected with ignored_dup status and attempts incremented
    await finalizeWebhookEvent(cRetry.event.id, 'processed');
    const cDup = await claimWebhookEvent({
      provider: 'resend',
      providerEventId: 'msg_1',
      eventType: 'email.received',
    });
    expect(cDup.claimed).toBe(false);
    expect(cDup.duplicate).toBe(true);
    expect(cDup.status).toBe('ignored_dup');
    expect(cDup.event.attempts).toBe(3);
    expect(cDup.event.status).toBe('processed');
  });

  it('persists Resend webhooks durably with Redis disabled, retries failed forwards, and marks out-of-order deliveries ignored_stale', async () => {
    dbHandle = await createTestDb();
    // Simulate Redis completely unavailable (always throws)
    setRateLimitStoreForTests({
      async increment() {
        throw new Error('Redis offline');
      },
    });

    const org = await seedWorkspace(dbHandle.db, { email: 'resend@test.local', plan: 'pro' });
    const [inv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: org.organization.id,
        createdByUserId: org.user.id,
        invoiceNumber: 'INV-RESEND-1',
        publicToken: 'tok_resend_1',
        status: 'Sent',
        issueDate: '2026-12-23',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Client', address: '' },
        grandTotalMu: 1000,
        balanceDueMu: 1000,
      })
      .returning();

    await dbHandle.db.insert(schema.invoiceDeliveries).values({
      organizationId: org.organization.id,
      invoiceId: inv.id,
      channel: 'email',
      recipient: 'buyer@example.com',
      providerMessageId: 're_msg_100',
      status: 'sent',
    });

    const nowSec = Math.floor(Date.now() / 1000);

    // 1. Newer event (email.opened) arrives first
    const openBody = JSON.stringify({ type: 'email.opened', data: { email_id: 're_msg_100' } });
    const openRes1 = await RESEND_WEBHOOK_POST(
      new Request('http://localhost:3000/api/webhooks/resend', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'svix-id': 'svix_open_1',
          'svix-timestamp': String(nowSec),
          'svix-signature': signSvix({
            svixId: 'svix_open_1',
            timestampSec: nowSec,
            rawBody: openBody,
            secretBase64: testSecretB64,
          }),
        },
        body: openBody,
      })
    );
    expect(openRes1.status).toBe(200);
    expect((await openRes1.json()).status).toBe('opened');

    // Duplicate delivery of svix_open_1 blocked durably even with Redis offline
    const openResDup = await RESEND_WEBHOOK_POST(
      new Request('http://localhost:3000/api/webhooks/resend', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'svix-id': 'svix_open_1',
          'svix-timestamp': String(nowSec),
          'svix-signature': signSvix({
            svixId: 'svix_open_1',
            timestampSec: nowSec,
            rawBody: openBody,
            secretBase64: testSecretB64,
          }),
        },
        body: openBody,
      })
    );
    expect(openResDup.status).toBe(200);
    expect((await openResDup.json()).duplicate).toBe(true);

    // 2. Older event (email.delivered) arrives late -> ignored_stale
    const olderSec = nowSec - 60;
    const deliveredBody = JSON.stringify({ type: 'email.delivered', data: { email_id: 're_msg_100' } });
    const deliveredRes = await RESEND_WEBHOOK_POST(
      new Request('http://localhost:3000/api/webhooks/resend', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'svix-id': 'svix_deliv_old',
          'svix-timestamp': String(olderSec),
          'svix-signature': signSvix({
            svixId: 'svix_deliv_old',
            timestampSec: olderSec,
            rawBody: deliveredBody,
            secretBase64: testSecretB64,
          }),
        },
        body: deliveredBody,
      })
    );
    expect(deliveredRes.status).toBe(200);
    const deliveredJson = await deliveredRes.json();
    expect(deliveredJson.status).toBe('opened');
    expect(deliveredJson.ignoredOutOfOrder).toBe(true);

    const [staleRow] = await dbHandle.db
      .select()
      .from(schema.webhookEvents)
      .where(eq(schema.webhookEvents.providerEventId, 'svix_deliv_old'));
    expect(staleRow.status).toBe('ignored_stale');

    // 3. Inbound forward fails once (500 + status=failed), then retry succeeds (200 + status=processed)
    const fwdSpy = vi
      .spyOn(emailMod, 'forwardInboundSupportEmail')
      .mockRejectedValueOnce(new Error('temporary smtp outage'))
      .mockResolvedValueOnce({ forwarded: true, id: 'fwd_ok_1' });

    const inboundBody = JSON.stringify({
      type: 'email.received',
      data: {
        email_id: 're_in_1',
        from: 'customer@secret-pii.example',
        to: ['support@freeinvoice.live'],
        subject: 'Private subject',
      },
    });
    const makeInboundReq = () =>
      new Request('http://localhost:3000/api/webhooks/resend', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'svix-id': 'svix_in_retry',
          'svix-timestamp': String(nowSec),
          'svix-signature': signSvix({
            svixId: 'svix_in_retry',
            timestampSec: nowSec,
            rawBody: inboundBody,
            secretBase64: testSecretB64,
          }),
        },
        body: inboundBody,
      });

    const failRes = await RESEND_WEBHOOK_POST(makeInboundReq());
    expect(failRes.status).toBe(500);

    const [failedRow] = await dbHandle.db
      .select()
      .from(schema.webhookEvents)
      .where(eq(schema.webhookEvents.providerEventId, 'svix_in_retry'));
    expect(failedRow.status).toBe('failed');
    // Ensure raw PII email/subject is NOT persisted in payloadSummary
    expect(JSON.stringify(failedRow.payloadSummary)).not.toContain('customer@secret-pii.example');
    expect(JSON.stringify(failedRow.payloadSummary)).not.toContain('Private subject');

    const okRes = await RESEND_WEBHOOK_POST(makeInboundReq());
    expect(okRes.status).toBe(200);
    expect(fwdSpy).toHaveBeenCalledTimes(2);

    const [recoveredRow] = await dbHandle.db
      .select()
      .from(schema.webhookEvents)
      .where(eq(schema.webhookEvents.providerEventId, 'svix_in_retry'));
    expect(recoveredRow.status).toBe('processed');
    expect(recoveredRow.attempts).toBe(2);
  });

  it('records Dodo events in webhook_events, rejects stale subscription events, and writes audit_logs in syncOrgFromCheckoutSession tx', async () => {
    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'dodo@test.local', plan: 'free' });

    const newerEvent: NormalizedBillingEvent = {
      id: 'dodo_evt_new',
      provider: 'dodo',
      type: 'subscription.active',
      kind: 'subscription_sync',
      eventTimestamp: new Date('2026-12-23T10:10:00Z'),
      snapshot: {
        provider: 'dodo',
        organizationId: org.organization.id,
        customerId: 'cus_dodo_1',
        subscriptionId: 'sub_dodo_1',
        plan: 'pro',
        subscriptionStatus: 'active',
        billingInterval: 'month',
        seatsPurchased: 1,
        seatItemId: null,
        currentPeriodEnd: new Date('2027-01-23T10:10:00Z'),
        cancelAtPeriodEnd: false,
      },
      rawSummary: { subscriptionId: 'sub_dodo_1', status: 'active', webhookKey: 'whsec_leak' },
    };

    const r1 = await processBillingEvent(newerEvent, new Date('2026-12-23T10:10:05Z'));
    expect(r1).toEqual({ processed: true, duplicate: false, organizationId: org.organization.id });

    // Same event ID -> duplicate
    const rDup = await processBillingEvent(newerEvent, new Date('2026-12-23T10:10:10Z'));
    expect(rDup.duplicate).toBe(true);

    // Older event for same subscription -> ignored_stale (does NOT downgrade active Pro)
    const staleEvent: NormalizedBillingEvent = {
      id: 'dodo_evt_old',
      provider: 'dodo',
      type: 'subscription.cancelled',
      kind: 'subscription_sync',
      eventTimestamp: new Date('2026-12-23T10:00:00Z'),
      snapshot: {
        provider: 'dodo',
        organizationId: org.organization.id,
        customerId: 'cus_dodo_1',
        subscriptionId: null,
        sourceSubscriptionId: 'sub_dodo_1',
        plan: 'free',
        subscriptionStatus: 'canceled',
        billingInterval: null,
        seatsPurchased: 1,
        seatItemId: null,
        currentPeriodEnd: null,
        cancelAtPeriodEnd: false,
      },
      rawSummary: { subscriptionId: 'sub_dodo_1', status: 'cancelled' },
    };

    const rStale = await processBillingEvent(staleEvent, new Date('2026-12-23T10:12:00Z'));
    expect(rStale.processed).toBe(false);
    expect(rStale.stale).toBe(true);

    const [afterOrg] = await dbHandle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, org.organization.id));
    expect(afterOrg.plan).toBe('pro');

    const [newWh] = await dbHandle.db
      .select()
      .from(schema.webhookEvents)
      .where(eq(schema.webhookEvents.providerEventId, 'dodo_evt_new'));
    expect(newWh.status).toBe('processed');
    expect((newWh.payloadSummary as Record<string, unknown>)?.webhookKey).toBe('[REDACTED]');

    const [staleWh] = await dbHandle.db
      .select()
      .from(schema.webhookEvents)
      .where(eq(schema.webhookEvents.providerEventId, 'dodo_evt_old'));
    expect(staleWh.status).toBe('ignored_stale');

    // syncOrgFromCheckoutSession optional 3rd audit param writes audit_logs in same tx
    vi.spyOn(dodoMod, 'getBillingProvider').mockReturnValueOnce({
      retrieveCheckoutSession: async () => ({
        provider: 'dodo',
        organizationId: org.organization.id,
        customerId: 'cus_dodo_1',
        subscriptionId: 'sub_dodo_1',
        plan: 'business',
        subscriptionStatus: 'active',
        billingInterval: 'year',
        seatsPurchased: 4,
        seatItemId: 'adn_1',
        currentPeriodEnd: new Date('2027-12-23T10:10:00Z'),
        cancelAtPeriodEnd: false,
      }),
    } as never);

    const synced = await syncOrgFromCheckoutSession(org.organization.id, 'cks_test_1', {
      audit: {
        actorUserId: org.user.id,
        actorRole: 'owner',
        req: new Request('http://localhost:3000/api/billing/sync', { method: 'POST' }),
      },
    });
    expect(synced?.plan).toBe('business');

    const syncAudits = await dbHandle.db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.organizationId, org.organization.id));
    expect(syncAudits).toHaveLength(1);
    expect(syncAudits[0].action).toBe('billing.checkout_synced');
  });

  it('applies migration 0005, rolls back cleanly via 0005.down.sql preserving invoices, and re-applies cleanly', async () => {
    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'mig0005@test.local', plan: 'pro' });
    const [inv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: org.organization.id,
        createdByUserId: org.user.id,
        invoiceNumber: 'INV-KEEP-0005',
        publicToken: 'tok_keep_0005',
        status: 'Sent',
        issueDate: '2026-12-23',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Preserve Me', address: '' },
        grandTotalMu: 12345,
        balanceDueMu: 12345,
      })
      .returning();

    const downSql = fs.readFileSync(
      path.resolve(process.cwd(), 'drizzle/rollback/0005_r1b_tax_rates_and_webhooks.down.sql'),
      'utf8'
    );
    await dbHandle.client.exec(downSql);

    // Tables dropped
    const afterDown = await dbHandle.client.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename IN ('tax_rates', 'webhook_events')`
    );
    expect(afterDown.rows).toHaveLength(0);

    // Existing invoice row untouched
    const invCheck = await dbHandle.client.query<{ invoice_number: string; grand_total_mu: string }>(
      `SELECT invoice_number, grand_total_mu FROM invoices WHERE id = $1`,
      [inv.id]
    );
    expect(invCheck.rows).toHaveLength(1);
    expect(invCheck.rows[0].invoice_number).toBe('INV-KEEP-0005');
    expect(Number(invCheck.rows[0].grand_total_mu)).toBe(12345);

    // Re-apply 0005 SQL cleanly
    const upSql = fs.readFileSync(
      path.resolve(process.cwd(), 'drizzle/0005_r1b_tax_rates_and_webhooks.sql'),
      'utf8'
    );
    for (const stmt of upSql.split('--> statement-breakpoint')) {
      const trimmed = stmt.trim();
      if (trimmed) await dbHandle.client.exec(trimmed);
    }

    const afterUp = await dbHandle.client.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename IN ('tax_rates', 'webhook_events') ORDER BY tablename`
    );
    expect(afterUp.rows.map((r) => r.tablename)).toEqual(['tax_rates', 'webhook_events']);
  });
});
