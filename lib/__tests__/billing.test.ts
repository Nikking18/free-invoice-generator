import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import {
  BUSINESS_INCLUDED_SEATS,
  clampBusinessSeats,
  computePlanCostCents,
  formatUsdCents,
} from '../billing/plans';
import type {
  BillingProvider,
  NormalizedBillingEvent,
  NormalizedSubscriptionSnapshot,
} from '../billing/provider';
import {
  DodoBillingProvider,
  normalizeDodoSubscription,
  setBillingProviderForTests,
} from '../billing/dodo';
import { processBillingEvent, syncOrgFromCheckoutSession } from '../billing/sync';
import { getEffectivePlan } from '../entitlements';
import * as schema from '../server/db/schema';
import { POST as webhookPost } from '../../app/api/billing/webhook/route';
import {
  createTestDb,
  seedWorkspace,
  type TestDbHandle,
} from './helpers/testDb';

describe('Stage 3 Billing: pricing, webhooks, idempotency & sync', () => {
  let handle: TestDbHandle;

  beforeAll(async () => {
    handle = await createTestDb();
  });

  beforeEach(async () => {
    setBillingProviderForTests(null);
  });

  afterAll(async () => {
    setBillingProviderForTests(null);
    await handle.close();
  });

  it('computes Pro and Business (3 included + extra seats) pricing accurately', () => {
    expect(computePlanCostCents('pro', 'month')).toEqual({
      baseCents: 1000,
      extraSeats: 0,
      extraSeatsCents: 0,
      totalCents: 1000,
      effectiveMonthlyCents: 1000,
    });

    expect(computePlanCostCents('pro', 'year')).toEqual({
      baseCents: 9600,
      extraSeats: 0,
      extraSeatsCents: 0,
      totalCents: 9600,
      effectiveMonthlyCents: 800,
    });

    expect(computePlanCostCents('business', 'month', 3)).toEqual({
      baseCents: 1999,
      extraSeats: 0,
      extraSeatsCents: 0,
      totalCents: 1999,
      effectiveMonthlyCents: 1999,
    });

    // 5 seats = 3 included ($19.99) + 2 extra ($4.99 * 2 = $9.98) = $29.97
    expect(computePlanCostCents('business', 'month', 5)).toEqual({
      baseCents: 1999,
      extraSeats: 2,
      extraSeatsCents: 998,
      totalCents: 2997,
      effectiveMonthlyCents: 2997,
    });

    // 5 seats yearly = $192 + 2 * $48 = $288 ($24/mo)
    expect(computePlanCostCents('business', 'year', 5)).toEqual({
      baseCents: 19200,
      extraSeats: 2,
      extraSeatsCents: 9600,
      totalCents: 28800,
      effectiveMonthlyCents: 2400,
    });

    expect(clampBusinessSeats(1)).toBe(BUSINESS_INCLUDED_SEATS);
    expect(clampBusinessSeats(999)).toBe(100);
    expect(formatUsdCents(1000)).toBe('$10');
    expect(formatUsdCents(1999)).toBe('$19.99');
  });

  it('processes subscription upgrades, seat updates, 7-day grace period, recovery, and cancellation idempotently', async () => {
    const ws = await seedWorkspace(handle.db, {
      email: 'founder@example.com',
      plan: 'free',
    });
    const orgId = ws.organization.id;

    const t0 = new Date('2026-12-17T10:00:00.000Z');
    const periodEnd = new Date('2027-01-17T10:00:00.000Z');

    // 1. Upgrade to Business with 5 seats
    const upgradeEvent: NormalizedBillingEvent = {
      id: 'evt_upgrade_1',
      provider: 'dodo',
      type: 'subscription.active',
      kind: 'subscription_sync',
      snapshot: {
        provider: 'dodo',
        organizationId: orgId,
        customerId: 'cus_test_1',
        subscriptionId: 'sub_test_1',
        plan: 'business',
        subscriptionStatus: 'active',
        billingInterval: 'month',
        seatsPurchased: 5,
        seatItemId: 'adn_seat_monthly',
        currentPeriodEnd: periodEnd,
        cancelAtPeriodEnd: false,
      },
    };

    const res1 = await processBillingEvent(upgradeEvent, t0);
    expect(res1).toEqual({ processed: true, duplicate: false, organizationId: orgId });

    // Duplicate delivery of the exact same event ID must be ignored
    const resDup = await processBillingEvent(upgradeEvent, t0);
    expect(resDup.duplicate).toBe(true);
    expect(resDup.processed).toBe(false);

    let [org] = await handle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, orgId));
    expect(org.plan).toBe('business');
    expect(org.type).toBe('team');
    expect(org.seatsPurchased).toBe(5);
    expect(org.billingCustomerId).toBe('cus_test_1');
    expect(org.billingSubscriptionId).toBe('sub_test_1');
    expect(getEffectivePlan(org, t0)).toBe('business');

    // 2. Payment fails -> starts 7-day grace period (still Business during grace!)
    const fail1 = await processBillingEvent(
      {
        id: 'evt_fail_1',
        provider: 'dodo',
        type: 'payment.failed',
        kind: 'payment_failed',
        organizationId: null,
        customerId: 'cus_test_1',
        subscriptionId: 'sub_test_1',
      },
      t0
    );
    expect(fail1.processed).toBe(true);

    [org] = await handle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, orgId));
    expect(org.subscriptionStatus).toBe('past_due');
    expect(org.gracePeriodEndsAt?.toISOString()).toBe('2026-12-24T10:00:00.000Z');
    // Inside grace period -> still Business
    expect(getEffectivePlan(org, new Date('2026-12-20T10:00:00.000Z'))).toBe('business');
    // After 7-day grace expires -> drops to Free cleanly
    expect(getEffectivePlan(org, new Date('2026-12-25T10:00:00.000Z'))).toBe('free');

    // Second retry failure 2 days later must NOT extend original grace end
    await processBillingEvent(
      {
        id: 'evt_fail_2',
        provider: 'dodo',
        type: 'payment.failed',
        kind: 'payment_failed',
        organizationId: null,
        customerId: 'cus_test_1',
        subscriptionId: 'sub_test_1',
      },
      new Date('2026-12-19T10:00:00.000Z')
    );
    [org] = await handle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, orgId));
    expect(org.gracePeriodEndsAt?.toISOString()).toBe('2026-12-24T10:00:00.000Z');

    // 3. Payment succeeds -> clears grace period and restores active
    await processBillingEvent(
      {
        id: 'evt_paid_1',
        provider: 'dodo',
        type: 'payment.succeeded',
        kind: 'payment_succeeded',
        organizationId: null,
        customerId: 'cus_test_1',
        subscriptionId: 'sub_test_1',
      },
      new Date('2026-12-20T10:00:00.000Z')
    );
    [org] = await handle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, orgId));
    expect(org.subscriptionStatus).toBe('active');
    expect(org.gracePeriodEndsAt).toBeNull();

    // 4. Subscription canceled -> downgrades to free without deleting org
    await processBillingEvent(
      {
        id: 'evt_cancel_1',
        provider: 'dodo',
        type: 'subscription.cancelled',
        kind: 'subscription_sync',
        snapshot: {
          provider: 'dodo',
          organizationId: orgId,
          customerId: 'cus_test_1',
          subscriptionId: null,
          plan: 'free',
          subscriptionStatus: 'canceled',
          billingInterval: null,
          seatsPurchased: 1,
          seatItemId: null,
          currentPeriodEnd: null,
          cancelAtPeriodEnd: false,
        },
      },
      new Date('2027-01-17T10:00:00.000Z')
    );
    [org] = await handle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, orgId));
    expect(org.plan).toBe('free');
    expect(org.seatsPurchased).toBe(1);
    expect(org.billingSubscriptionId).toBeNull();
    expect(getEffectivePlan(org)).toBe('free');
  });

  it('rejects invalid webhook signatures and processes verified webhook requests once', async () => {
    const ws = await seedWorkspace(handle.db, {
      email: 'webhook@example.com',
      plan: 'free',
    });
    const orgId = ws.organization.id;

    const mockProvider: BillingProvider = {
      providerName: 'dodo',
      isConfigured: () => true,
      createCheckoutSession: async () => ({
        url: 'https://checkout.dodopayments.com/session/cks_1',
        sessionId: 'cks_1',
      }),
      createPortalSession: async () => ({ url: 'https://customer.dodopayments.com/portal/1' }),
      updateSubscriptionSeats: async ({ totalSeats }) => ({
        seatsPurchased: totalSeats,
        seatItemId: 'adn_seat_monthly',
      }),
      retrieveCheckoutSession: async () => null,
      verifyAndParseWebhook: async (_rawBody, headers) => {
        const sig =
          headers instanceof Headers
            ? headers.get('webhook-signature')
            : headers['webhook-signature'];
        if (sig !== 'valid-sig') {
          throw new Error('Invalid Dodo Payments signature');
        }
        return {
          id: 'evt_webhook_pro_1',
          provider: 'dodo',
          type: 'subscription.active',
          kind: 'subscription_sync',
          snapshot: {
            provider: 'dodo',
            organizationId: orgId,
            customerId: 'cus_wh_1',
            subscriptionId: 'sub_wh_1',
            plan: 'pro',
            subscriptionStatus: 'active',
            billingInterval: 'year',
            seatsPurchased: 1,
            seatItemId: null,
            currentPeriodEnd: new Date('2027-12-17T00:00:00.000Z'),
            cancelAtPeriodEnd: false,
          },
        };
      },
    };
    setBillingProviderForTests(mockProvider);

    // Missing signature headers -> 400
    const missingSigRes = await webhookPost(
      new Request('https://www.freeinvoice.live/api/billing/webhook', {
        method: 'POST',
        body: '{}',
      })
    );
    expect(missingSigRes.status).toBe(400);

    // Bad signature -> 400
    const badSigRes = await webhookPost(
      new Request('https://www.freeinvoice.live/api/billing/webhook', {
        method: 'POST',
        headers: {
          'webhook-id': 'msg_bad_1',
          'webhook-timestamp': '1700000000',
          'webhook-signature': 'tampered',
        },
        body: '{}',
      })
    );
    expect(badSigRes.status).toBe(400);

    // Valid signature -> 200 processed=true
    const goodRes1 = await webhookPost(
      new Request('https://www.freeinvoice.live/api/billing/webhook', {
        method: 'POST',
        headers: {
          'webhook-id': 'evt_webhook_pro_1',
          'webhook-timestamp': '1700000000',
          'webhook-signature': 'valid-sig',
        },
        body: '{"type":"subscription.active"}',
      })
    );
    expect(goodRes1.status).toBe(200);
    expect(await goodRes1.json()).toEqual({ received: true, duplicate: false, processed: true });

    // Duplicate delivery -> 200 duplicate=true
    const goodRes2 = await webhookPost(
      new Request('https://www.freeinvoice.live/api/billing/webhook', {
        method: 'POST',
        headers: {
          'webhook-id': 'evt_webhook_pro_1',
          'webhook-timestamp': '1700000000',
          'webhook-signature': 'valid-sig',
        },
        body: '{"type":"subscription.active"}',
      })
    );
    expect(goodRes2.status).toBe(200);
    expect(await goodRes2.json()).toEqual({ received: true, duplicate: true, processed: false });

    const [org] = await handle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, orgId));
    expect(org.plan).toBe('pro');
    expect(org.billingInterval).toBe('year');
  });

  it('prevents cross-organization checkout session spoofing in syncOrgFromCheckoutSession', async () => {
    const wsA = await seedWorkspace(handle.db, { email: 'a@example.com', plan: 'free' });
    const wsB = await seedWorkspace(handle.db, { email: 'b@example.com', plan: 'free' });
    const orgA = { orgId: wsA.organization.id };
    const orgB = { orgId: wsB.organization.id };

    const snapshotForA: NormalizedSubscriptionSnapshot = {
      provider: 'dodo',
      organizationId: orgA.orgId,
      customerId: 'cus_a',
      subscriptionId: 'sub_a',
      plan: 'pro',
      subscriptionStatus: 'active',
      billingInterval: 'month',
      seatsPurchased: 1,
      seatItemId: null,
      currentPeriodEnd: new Date('2027-01-17T00:00:00.000Z'),
      cancelAtPeriodEnd: false,
    };

    setBillingProviderForTests({
      providerName: 'dodo',
      isConfigured: () => true,
      createCheckoutSession: async () => ({ url: '', sessionId: '' }),
      createPortalSession: async () => ({ url: '' }),
      updateSubscriptionSeats: async () => ({ seatsPurchased: 3, seatItemId: null }),
      retrieveCheckoutSession: async () => snapshotForA,
      verifyAndParseWebhook: async () => ({
        id: 'evt_noop',
        provider: 'dodo',
        type: 'noop',
        kind: 'ignored',
      }),
    });

    // Org B attempting to sync Org A's checkout session must be rejected
    const spoofAttempt = await syncOrgFromCheckoutSession(orgB.orgId, 'sub_test_a');
    expect(spoofAttempt).toBeNull();

    // Org A syncing its own checkout session succeeds
    const validSync = await syncOrgFromCheckoutSession(orgA.orgId, 'sub_test_a');
    expect(validSync?.plan).toBe('pro');
  });

  it('verifies real Dodo Payments Standard Webhooks HMAC signatures and normalizes Business seat add-ons', async () => {
    const prevKey = process.env.DODO_PAYMENTS_WEBHOOK_KEY;
    const prevBizBase = process.env.DODO_PRODUCT_BUSINESS_BASE_YEARLY;
    const prevSeatAddon = process.env.DODO_ADDON_BUSINESS_SEAT_YEARLY;
    try {
      const rawSecretBytes = Buffer.from('test-dodo-webhook-secret-32bytes!');
      const whSecret = `whsec_${rawSecretBytes.toString('base64')}`;
      process.env.DODO_PAYMENTS_WEBHOOK_KEY = whSecret;
      process.env.DODO_PRODUCT_BUSINESS_BASE_YEARLY = 'pdt_biz_yr';
      process.env.DODO_ADDON_BUSINESS_SEAT_YEARLY = 'adn_seat_yr';

      const payload = JSON.stringify({
        business_id: 'bus_123',
        timestamp: new Date().toISOString(),
        type: 'subscription.active',
        data: {
          subscription_id: 'sub_dodo_biz_5',
          product_id: 'pdt_biz_yr',
          status: 'active',
          quantity: 1,
          currency: 'USD',
          recurring_pre_tax_amount: 19200,
          payment_frequency_count: 1,
          payment_frequency_interval: 'Year',
          subscription_period_count: 1,
          subscription_period_interval: 'Year',
          next_billing_date: '2027-12-18T00:00:00.000Z',
          previous_billing_date: '2026-12-18T00:00:00.000Z',
          cancel_at_next_billing_date: false,
          created_at: '2026-12-18T00:00:00.000Z',
          tax_inclusive: false,
          trial_period_days: 0,
          on_demand: false,
          billing_mode: 'normal',
          brand_id: 'brd_1',
          has_payment_method: true,
          billing: { country: 'US' },
          customer: {
            customer_id: 'cus_dodo_1',
            email: 'agency@example.com',
            name: 'Agency Owner',
          },
          metadata: { organizationId: 'org_dodo_1' },
          addons: [{ addon_id: 'adn_seat_yr', quantity: 2 }],
          meters: [],
          credit_entitlement_cart: [],
          meter_credit_entitlement_cart: [],
        },
      });

      const msgId = 'msg_dodo_sig_1';
      const ts = String(Math.floor(Date.now() / 1000));
      const sig = createHmac('sha256', rawSecretBytes)
        .update(`${msgId}.${ts}.${payload}`)
        .digest('base64');

      const dodoProvider = new DodoBillingProvider();
      const parsed = await dodoProvider.verifyAndParseWebhook(payload, {
        'webhook-id': msgId,
        'webhook-timestamp': ts,
        'webhook-signature': `v1,${sig}`,
      });

      expect(parsed.kind).toBe('subscription_sync');
      if (parsed.kind === 'subscription_sync') {
        expect(parsed.id).toBe(msgId);
        expect(parsed.snapshot.provider).toBe('dodo');
        expect(parsed.snapshot.organizationId).toBe('org_dodo_1');
        expect(parsed.snapshot.plan).toBe('business');
        expect(parsed.snapshot.billingInterval).toBe('year');
        // 3 included seats + 2 extra add-on seats = 5 total
        expect(parsed.snapshot.seatsPurchased).toBe(5);
        expect(parsed.snapshot.seatItemId).toBe('adn_seat_yr');
      }

      // Direct unit check on cancelled subscription normalization
      const canceledSnap = normalizeDodoSubscription({
        ...(JSON.parse(payload).data),
        status: 'cancelled',
      });
      expect(canceledSnap.plan).toBe('free');
      expect(canceledSnap.subscriptionStatus).toBe('canceled');
      expect(canceledSnap.seatsPurchased).toBe(1);
    } finally {
      if (prevKey === undefined) delete process.env.DODO_PAYMENTS_WEBHOOK_KEY;
      else process.env.DODO_PAYMENTS_WEBHOOK_KEY = prevKey;
      if (prevBizBase === undefined) delete process.env.DODO_PRODUCT_BUSINESS_BASE_YEARLY;
      else process.env.DODO_PRODUCT_BUSINESS_BASE_YEARLY = prevBizBase;
      if (prevSeatAddon === undefined) delete process.env.DODO_ADDON_BUSINESS_SEAT_YEARLY;
      else process.env.DODO_ADDON_BUSINESS_SEAT_YEARLY = prevSeatAddon;
    }
  });
});
