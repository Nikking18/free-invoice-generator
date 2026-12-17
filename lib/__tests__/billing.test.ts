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
import { setBillingProviderForTests } from '../billing/stripe';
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
      provider: 'stripe',
      type: 'customer.subscription.created',
      kind: 'subscription_sync',
      snapshot: {
        provider: 'stripe',
        organizationId: orgId,
        customerId: 'cus_test_1',
        subscriptionId: 'sub_test_1',
        plan: 'business',
        subscriptionStatus: 'active',
        billingInterval: 'month',
        seatsPurchased: 5,
        seatItemId: 'si_seat_1',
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
        provider: 'stripe',
        type: 'invoice.payment_failed',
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
        provider: 'stripe',
        type: 'invoice.payment_failed',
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
        provider: 'stripe',
        type: 'invoice.payment_succeeded',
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
        provider: 'stripe',
        type: 'customer.subscription.deleted',
        kind: 'subscription_sync',
        snapshot: {
          provider: 'stripe',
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
      providerName: 'stripe',
      isConfigured: () => true,
      createCheckoutSession: async () => ({ url: 'https://checkout.stripe.com/test', sessionId: 'cs_1' }),
      createPortalSession: async () => ({ url: 'https://billing.stripe.com/test' }),
      updateSubscriptionSeats: async ({ totalSeats }) => ({ seatsPurchased: totalSeats, seatItemId: 'si_1' }),
      retrieveCheckoutSession: async () => null,
      verifyAndParseWebhook: async (_rawBody, signature) => {
        if (signature !== 'valid-sig') {
          throw new Error('Invalid Stripe signature');
        }
        return {
          id: 'evt_webhook_pro_1',
          provider: 'stripe',
          type: 'checkout.session.completed',
          kind: 'subscription_sync',
          snapshot: {
            provider: 'stripe',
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

    // Missing signature -> 400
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
        headers: { 'stripe-signature': 'tampered' },
        body: '{}',
      })
    );
    expect(badSigRes.status).toBe(400);

    // Valid signature -> 200 processed=true
    const goodRes1 = await webhookPost(
      new Request('https://www.freeinvoice.live/api/billing/webhook', {
        method: 'POST',
        headers: { 'stripe-signature': 'valid-sig' },
        body: '{"id":"evt_webhook_pro_1"}',
      })
    );
    expect(goodRes1.status).toBe(200);
    expect(await goodRes1.json()).toEqual({ received: true, duplicate: false, processed: true });

    // Duplicate delivery -> 200 duplicate=true
    const goodRes2 = await webhookPost(
      new Request('https://www.freeinvoice.live/api/billing/webhook', {
        method: 'POST',
        headers: { 'stripe-signature': 'valid-sig' },
        body: '{"id":"evt_webhook_pro_1"}',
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
      provider: 'stripe',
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
      providerName: 'stripe',
      isConfigured: () => true,
      createCheckoutSession: async () => ({ url: '', sessionId: '' }),
      createPortalSession: async () => ({ url: '' }),
      updateSubscriptionSeats: async () => ({ seatsPurchased: 3, seatItemId: null }),
      retrieveCheckoutSession: async () => snapshotForA,
      verifyAndParseWebhook: async () => ({
        id: 'evt_noop',
        provider: 'stripe',
        type: 'noop',
        kind: 'ignored',
      }),
    });

    // Org B attempting to sync Org A's checkout session must be rejected
    const spoofAttempt = await syncOrgFromCheckoutSession(orgB.orgId, 'cs_test_a');
    expect(spoofAttempt).toBeNull();

    // Org A syncing its own checkout session succeeds
    const validSync = await syncOrgFromCheckoutSession(orgA.orgId, 'cs_test_a');
    expect(validSync?.plan).toBe('pro');
  });
});
