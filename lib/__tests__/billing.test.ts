import { createHmac } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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
import { SUPER_ADMIN_EMAIL } from '../server/admin';
import * as schema from '../server/db/schema';
import { withOrgScope } from '../server/db/orgScope';
import { resetRateLimitStoreForTests } from '../server/rateLimit';
import * as sessionMod from '../server/session';
import { POST as checkoutPost } from '../../app/api/billing/checkout/route';
import { POST as portalPost } from '../../app/api/billing/portal/route';
import { POST as seatsPost } from '../../app/api/billing/seats/route';
import { POST as syncPost } from '../../app/api/billing/sync/route';
import { POST as webhookPost } from '../../app/api/billing/webhook/route';
import { GET as adminActivityGet } from '../../app/api/admin/activity/route';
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
    resetRateLimitStoreForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetRateLimitStoreForTests();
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
      cancelSubscriptionAtPeriodEnd: async () => ({
        provider: 'dodo',
        organizationId: orgId,
        customerId: 'cus_wh_1',
        subscriptionId: 'sub_wh_1',
        plan: 'pro',
        subscriptionStatus: 'active',
        billingInterval: 'year',
        seatsPurchased: 1,
        seatItemId: null,
        currentPeriodEnd: null,
        cancelAtPeriodEnd: true,
      }),
      applySubscriptionDiscount: async () => {},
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
      cancelSubscriptionAtPeriodEnd: async () => snapshotForA,
      applySubscriptionDiscount: async () => {},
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

  it('does NOT downgrade orgs when Dodo subscription is pending and returns synced=false, pending=true from POST /api/billing/sync', async () => {
    const ws = await seedWorkspace(handle.db, {
      email: 'pending-sync@example.com',
      plan: 'pro',
    });
    const orgId = ws.organization.id;
    await handle.db
      .update(schema.organization)
      .set({
        billingProvider: 'dodo',
        billingCustomerId: 'cus_existing_pro',
        billingSubscriptionId: 'sub_existing_pro',
        subscriptionStatus: 'active',
        billingInterval: 'month',
      })
      .where(eq(schema.organization.id, orgId));

    const [beforeOrg] = await handle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, orgId));

    // 1. normalizeDodoSubscription preserves pending instead of downgrading to canceled/free
    const pendingNormalized = normalizeDodoSubscription({
      subscription_id: 'sub_pending_1',
      product_id: 'pdt_pro_mo',
      status: 'pending',
      quantity: 1,
      currency: 'USD',
      recurring_pre_tax_amount: 1000,
      payment_frequency_count: 1,
      payment_frequency_interval: 'Month',
      subscription_period_count: 1,
      subscription_period_interval: 'Month',
      next_billing_date: '2027-01-18T00:00:00.000Z',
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
        customer_id: 'cus_existing_pro',
        email: 'pending-sync@example.com',
        name: 'Pending User',
      },
      metadata: { organizationId: orgId, plan: 'business', interval: 'month' },
      addons: [],
      meters: [],
      credit_entitlement_cart: [],
      meter_credit_entitlement_cart: [],
    } as Parameters<typeof normalizeDodoSubscription>[0]);

    expect(pendingNormalized.subscriptionStatus).toBe('pending');
    expect(pendingNormalized.plan).toBe('business');

    // 2. POST /api/billing/sync returns 200 { synced: false, pending: true, plan: 'pro', subscriptionStatus: 'pending' } without mutating DB
    setBillingProviderForTests({
      providerName: 'dodo',
      isConfigured: () => true,
      createCheckoutSession: async () => ({ url: '', sessionId: '' }),
      createPortalSession: async () => ({ url: '' }),
      updateSubscriptionSeats: async () => ({ seatsPurchased: 3, seatItemId: null }),
      cancelSubscriptionAtPeriodEnd: async () => pendingNormalized,
      applySubscriptionDiscount: async () => {},
      retrieveCheckoutSession: async () => pendingNormalized,
      verifyAndParseWebhook: async () => ({
        id: 'evt_noop',
        provider: 'dodo',
        type: 'noop',
        kind: 'ignored',
      }),
    });

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce({
      user: {
        id: ws.user.id,
        email: ws.user.email,
        emailVerified: true,
        name: ws.user.name,
        image: null,
        trialClaimedAt: null,
      },
      sessionId: 'sess_pending',
      organization: beforeOrg,
      role: 'owner',
      effectivePlan: 'pro',
      trial: { active: false, expired: false, daysRemaining: 0, endsAt: null },
      scoped: withOrgScope(orgId, handle.db),
    });

    const syncRes = await syncPost(
      new Request('http://localhost:3000/api/billing/sync', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ sessionId: 'sub_pending_1' }),
      })
    );
    expect(syncRes.status).toBe(200);
    const syncBody = (await syncRes.json()) as {
      synced: boolean;
      pending: boolean;
      plan: string;
      subscriptionStatus: string;
    };
    expect(syncBody.synced).toBe(false);
    expect(syncBody.pending).toBe(true);
    expect(syncBody.plan).toBe('pro');
    expect(syncBody.subscriptionStatus).toBe('pending');

    // Verify organization row was NOT downgraded or mutated in Postgres
    const [afterOrg] = await handle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, orgId));
    expect(afterOrg.plan).toBe('pro');
    expect(afterOrg.subscriptionStatus).toBe('active');
    expect(afterOrg.billingSubscriptionId).toBe('sub_existing_pro');
  });

  it('guards checkout, portal, and seats endpoints when billingProvider mismatches the active Dodo provider', async () => {
    const ws = await seedWorkspace(handle.db, {
      email: 'legacy-provider@example.com',
      plan: 'business',
    });
    const orgId = ws.organization.id;
    await handle.db
      .update(schema.organization)
      .set({
        seatsPurchased: 4,
        billingProvider: 'paddle',
        billingCustomerId: 'cus_legacy_mismatch_1',
        billingSubscriptionId: 'sub_legacy_mismatch_1',
        subscriptionStatus: 'active',
        billingInterval: 'month',
      })
      .where(eq(schema.organization.id, orgId));

    const [legacyOrg] = await handle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, orgId));

    const createCheckoutMock = vi.fn(async () => ({
      url: 'https://checkout.dodopayments.com/session/cks_fresh',
      sessionId: 'cks_fresh',
    }));
    const createPortalMock = vi.fn(async () => ({
      url: 'https://customer.dodopayments.com/portal/should-not-be-called',
    }));
    const updateSeatsMock = vi.fn(async () => ({
      seatsPurchased: 5,
      seatItemId: 'adn_seat_mo',
    }));

    setBillingProviderForTests({
      providerName: 'dodo',
      isConfigured: () => true,
      createCheckoutSession: createCheckoutMock,
      createPortalSession: createPortalMock,
      updateSubscriptionSeats: updateSeatsMock,
      cancelSubscriptionAtPeriodEnd: async () => {
        throw new Error('not called');
      },
      applySubscriptionDiscount: async () => {},
      retrieveCheckoutSession: async () => null,
      verifyAndParseWebhook: async () => ({
        id: 'evt_noop',
        provider: 'dodo',
        type: 'noop',
        kind: 'ignored',
      }),
    });

    const mockCtx = {
      user: {
        id: ws.user.id,
        email: ws.user.email,
        emailVerified: true,
        name: ws.user.name,
        image: null,
        trialClaimedAt: null,
      },
      sessionId: 'sess_legacy',
      organization: legacyOrg,
      role: 'owner' as const,
      effectivePlan: 'business' as const,
      trial: { active: false, expired: false, daysRemaining: 0, endsAt: null },
      scoped: withOrgScope(orgId, handle.db),
    };

    // 1. Checkout creates a fresh Dodo checkout with existingCustomerId: null (never calls portal with legacy ID)
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(mockCtx);
    const checkoutRes = await checkoutPost(
      new Request('http://localhost:3000/api/billing/checkout', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ plan: 'pro', interval: 'month' }),
      })
    );
    expect(checkoutRes.status).toBe(200);
    expect(await checkoutRes.json()).toMatchObject({ action: 'checkout', sessionId: 'cks_fresh' });
    expect(createPortalMock).not.toHaveBeenCalled();
    expect(createCheckoutMock).toHaveBeenCalledWith(
      expect.objectContaining({ existingCustomerId: null })
    );

    // 2. Portal returns 400 no_billing_account without calling Dodo portal API
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(mockCtx);
    const portalRes = await portalPost(
      new Request('http://localhost:3000/api/billing/portal', {
        method: 'POST',
        headers: { origin: 'http://localhost:3000' },
      })
    );
    expect(portalRes.status).toBe(400);
    expect(createPortalMock).not.toHaveBeenCalled();

    // 3. Seats returns 403 plan_required without calling Dodo subscription seat API
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(mockCtx);
    const seatsRes = await seatsPost(
      new Request('http://localhost:3000/api/billing/seats', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ seats: 5 }),
      })
    );
    expect(seatsRes.status).toBe(403);
    expect(updateSeatsMock).not.toHaveBeenCalled();
  });

  it('maps Dodo subscription.cancelled, expired, past_due, and on_hold webhooks to warn in GET /api/admin/activity', async () => {
    const prevAdmins = process.env.ADMIN_EMAILS;
    try {
      process.env.ADMIN_EMAILS = SUPER_ADMIN_EMAIL;
      const ws = await seedWorkspace(handle.db, {
        email: 'admin-warn@example.com',
        plan: 'pro',
      });
      const now = new Date();
      await handle.db.insert(schema.billingEvents).values([
        {
          id: 'evt_dodo_cancelled_warn',
          provider: 'dodo',
          type: 'subscription.cancelled',
          organizationId: ws.organization.id,
          processedAt: now,
        },
        {
          id: 'evt_dodo_expired_warn',
          provider: 'dodo',
          type: 'subscription.expired',
          organizationId: ws.organization.id,
          processedAt: now,
        },
        {
          id: 'evt_dodo_past_due_warn',
          provider: 'dodo',
          type: 'subscription.past_due',
          organizationId: ws.organization.id,
          processedAt: now,
        },
        {
          id: 'evt_dodo_on_hold_warn',
          provider: 'dodo',
          type: 'subscription.on_hold',
          organizationId: ws.organization.id,
          processedAt: now,
        },
        {
          id: 'evt_dodo_active_ok',
          provider: 'dodo',
          type: 'subscription.active',
          organizationId: ws.organization.id,
          processedAt: now,
        },
      ]);

      vi.spyOn(sessionMod, 'getAuthenticatedIdentity').mockResolvedValueOnce({
        user: {
          id: 'usr_super_admin',
          email: SUPER_ADMIN_EMAIL,
          emailVerified: true,
          name: 'Founder',
          image: null,
          trialClaimedAt: null,
          activeOrganizationId: null,
        },
        sessionId: null,
        provider: 'clerk',
      });

      const res = await adminActivityGet(new Request('http://localhost:3000/api/admin/activity'));
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        recentActivity: Array<{ id: string; status: string }>;
      };

      const statusById = new Map(body.recentActivity.map((item) => [item.id, item.status]));
      expect(statusById.get('billing:evt_dodo_cancelled_warn')).toBe('warn');
      expect(statusById.get('billing:evt_dodo_expired_warn')).toBe('warn');
      expect(statusById.get('billing:evt_dodo_past_due_warn')).toBe('warn');
      expect(statusById.get('billing:evt_dodo_on_hold_warn')).toBe('warn');
      expect(statusById.get('billing:evt_dodo_active_ok')).toBe('ok');
    } finally {
      if (prevAdmins === undefined) delete process.env.ADMIN_EMAILS;
      else process.env.ADMIN_EMAILS = prevAdmins;
    }
  });
});
