import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { eq } from 'drizzle-orm';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as cancelPost } from '../../app/api/billing/cancel/route';
import { POST as checkoutPost } from '../../app/api/billing/checkout/route';
import { POST as saveOfferPost } from '../../app/api/billing/save-offer/route';
import { setBillingProviderForTests } from '../billing/dodo';
import type { BillingProvider, NormalizedSubscriptionSnapshot } from '../billing/provider';
import {
  getSaveOfferSpec,
  getSaveOfferStatus,
  getTrialEligibility,
  PAID_TRIAL_DAYS,
  recordTrialClaim,
  SAVE_OFFER_GLOBAL_CAP,
} from '../billing/retention';
import { applySubscriptionSnapshot } from '../billing/sync';
import { setDbForTests, type AppDb } from '../server/db';
import { withOrgScope } from '../server/db/orgScope';
import * as schema from '../server/db/schema';
import { dailyIpHash, trialIpHash } from '../server/ip';
import * as sessionMod from '../server/session';

const mockState = {
  userId: 'usr_owner_1',
  sessionId: 'sess_1',
  orgId: 'org_1',
};

function makeFakeSessionHeaders(ip = '203.0.113.10') {
  return {
    origin: 'http://localhost:3000',
    host: 'localhost:3000',
    'content-type': 'application/json',
    cookie: 'fig_auth.session_token=valid-token',
    'x-forwarded-for': ip,
  };
}

let pglite: PGlite;
let db: AppDb;
let lastCheckoutInput: Record<string, unknown> | null = null;
let appliedDiscounts: Array<{ subscriptionId: string; discountCode: string }> = [];
let cancelCalls: Array<{ subscriptionId: string; cancelAtPeriodEnd: boolean }> = [];

const fakeProvider: BillingProvider = {
  providerName: 'dodo',
  isConfigured: () => true,
  async createCheckoutSession(input) {
    lastCheckoutInput = input as unknown as Record<string, unknown>;
    return { url: 'https://checkout.dodopayments.com/session/cks_test', sessionId: 'cks_test' };
  },
  async createPortalSession() {
    return { url: 'https://customer.dodopayments.com/portal/test' };
  },
  async updateSubscriptionSeats(input) {
    return { seatsPurchased: input.totalSeats, seatItemId: 'adn_test' };
  },
  async cancelSubscriptionAtPeriodEnd(input) {
    cancelCalls.push({
      subscriptionId: input.subscriptionId,
      cancelAtPeriodEnd: input.cancelAtPeriodEnd,
    });
    return {
      provider: 'dodo',
      organizationId: mockState.orgId,
      customerId: 'cus_test',
      subscriptionId: input.subscriptionId,
      plan: 'pro',
      subscriptionStatus: 'active',
      billingInterval: 'month',
      seatsPurchased: 1,
      seatItemId: null,
      currentPeriodEnd: new Date('2027-01-21T00:00:00.000Z'),
      cancelAtPeriodEnd: input.cancelAtPeriodEnd,
    };
  },
  async applySubscriptionDiscount(input) {
    appliedDiscounts.push(input);
  },
  async retrieveCheckoutSession(): Promise<NormalizedSubscriptionSnapshot | null> {
    return null;
  },
  async verifyAndParseWebhook() {
    throw new Error('not used');
  },
};

beforeAll(async () => {
  pglite = new PGlite();
  db = drizzle(pglite, { schema }) as unknown as AppDb;
  await migrate(db as never, { migrationsFolder: path.join(process.cwd(), 'drizzle') });
  setDbForTests(db);
  setBillingProviderForTests(fakeProvider);
});

afterAll(async () => {
  setBillingProviderForTests(null);
  setDbForTests(null);
  await pglite.close();
});

beforeEach(async () => {
  lastCheckoutInput = null;
  appliedDiscounts = [];
  cancelCalls = [];
  await db.delete(schema.billingSaveOffers);
  await db.delete(schema.trialClaims);
  await db.delete(schema.member);
  await db.delete(schema.session);
  await db.delete(schema.organization);
  await db.delete(schema.user);

  const now = new Date();
  mockState.userId = 'usr_owner_1';
  mockState.orgId = 'org_1';

  await db.insert(schema.user).values({
    id: mockState.userId,
    name: 'Test Owner',
    email: 'owner@test.example',
    emailVerified: true,
    activeOrganizationId: mockState.orgId,
    createdAt: now,
    updatedAt: now,
  });

  await db.insert(schema.organization).values({
    id: mockState.orgId,
    name: 'Test Workspace',
    slug: 'test-ws-1',
    type: 'personal',
    plan: 'free',
    subscriptionStatus: 'active',
    createdAt: now,
    updatedAt: now,
  });

  await db.insert(schema.member).values({
    id: 'mem_1',
    organizationId: mockState.orgId,
    userId: mockState.userId,
    role: 'owner',
    createdAt: now,
  });

  const [orgRow] = await db
    .select()
    .from(schema.organization)
    .where(eq(schema.organization.id, mockState.orgId));

  vi.restoreAllMocks();
  vi.spyOn(sessionMod, 'requireOrgContext').mockImplementation(async () => {
    const [curOrg] = await db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, mockState.orgId));
    const [curUser] = await db
      .select()
      .from(schema.user)
      .where(eq(schema.user.id, mockState.userId));
    return {
      user: {
        id: curUser.id,
        email: curUser.email,
        emailVerified: true,
        name: curUser.name,
        image: null,
        trialClaimedAt: curUser.trialClaimedAt,
      },
      sessionId: mockState.sessionId,
      organization: curOrg ?? orgRow,
      role: 'owner',
      effectivePlan: curOrg?.plan ?? 'free',
      trial: { active: false, expired: false, daysRemaining: 0, endsAt: null },
      scoped: withOrgScope(mockState.orgId, db),
    };
  });
});

describe('7-day trial IP guard & retention save offer', () => {
  it('computes persistent HMAC trial IP hash without leaking raw IP', () => {
    const h1 = trialIpHash('203.0.113.10');
    const h2 = trialIpHash('203.0.113.10');
    const h3 = trialIpHash('203.0.113.11');
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(h1).not.toContain('203.0.113');
    expect(h1).not.toBe(dailyIpHash('203.0.113.10'));
  });

  it('grants 7-day trial once per user and blocks reuse from same hashed IP with graceful checkout fallback', async () => {
    const res1 = await checkoutPost(
      new Request('http://localhost:3000/api/billing/checkout', {
        method: 'POST',
        headers: makeFakeSessionHeaders('198.51.100.25'),
        body: JSON.stringify({ plan: 'pro', interval: 'month' }),
      })
    );
    expect(res1.status).toBe(200);
    const body1 = (await res1.json()) as { trialApplied: boolean; trialDays: number };
    expect(body1.trialApplied).toBe(true);
    expect(body1.trialDays).toBe(PAID_TRIAL_DAYS);
    expect(lastCheckoutInput?.trialPeriodDays).toBe(7);

    // Simulate Dodo activating the subscription with trial metadata
    const [orgRow] = await db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, mockState.orgId));

    await applySubscriptionSnapshot(db, orgRow, {
      provider: 'dodo',
      organizationId: mockState.orgId,
      customerId: 'cus_1',
      subscriptionId: 'sub_1',
      plan: 'pro',
      subscriptionStatus: 'active',
      billingInterval: 'month',
      seatsPurchased: 1,
      seatItemId: null,
      currentPeriodEnd: new Date('2027-01-21T00:00:00.000Z'),
      cancelAtPeriodEnd: false,
      trialApplied: true,
      trialUserId: String(lastCheckoutInput?.trialUserId),
      trialIpHash: String(lastCheckoutInput?.trialIpHash),
    });

    // Different email on the same IP must NOT get a second free trial (but can still buy without trial)
    const now = new Date();
    await db.insert(schema.user).values({
      id: 'usr_owner_2',
      name: 'Second Account',
      email: 'second@test.example',
      emailVerified: true,
      activeOrganizationId: 'org_2',
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(schema.organization).values({
      id: 'org_2',
      name: 'Second Workspace',
      slug: 'test-ws-2',
      type: 'personal',
      plan: 'free',
      subscriptionStatus: 'active',
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(schema.member).values({
      id: 'mem_2',
      organizationId: 'org_2',
      userId: 'usr_owner_2',
      role: 'owner',
      createdAt: now,
    });

    mockState.userId = 'usr_owner_2';
    mockState.orgId = 'org_2';

    const res2 = await checkoutPost(
      new Request('http://localhost:3000/api/billing/checkout', {
        method: 'POST',
        headers: makeFakeSessionHeaders('198.51.100.25'),
        body: JSON.stringify({ plan: 'pro', interval: 'month' }),
      })
    );
    expect(res2.status).toBe(200);
    const body2 = (await res2.json()) as {
      trialApplied: boolean;
      trialDays: number;
      trialIneligibleReason?: string;
    };
    expect(body2.trialApplied).toBe(false);
    expect(body2.trialDays).toBe(0);
    expect(body2.trialIneligibleReason).toBe('ip_used');
    expect(lastCheckoutInput?.trialPeriodDays).toBe(0);

    // Same original user from a brand new IP is also blocked by userId
    const eligSameUser = await getTrialEligibility(db, 'usr_owner_1', trialIpHash('192.0.2.99'));
    expect(eligSameUser).toEqual({ eligible: false, reason: 'already_used', trialDays: 0 });
  });

  it('recordTrialClaim is idempotent and enforces 1 claim', async () => {
    await recordTrialClaim(db, {
      userId: 'usr_owner_1',
      ipHash: trialIpHash('198.51.100.77'),
      organizationId: 'org_1',
    });
    await recordTrialClaim(db, {
      userId: 'usr_owner_1',
      ipHash: trialIpHash('198.51.100.77'),
      organizationId: 'org_1',
    });
    const rows = await db.select().from(schema.trialClaims);
    expect(rows.length).toBe(1);
  });

  it('cancels renewal at period end and resumes cleanly without refunding', async () => {
    await db
      .update(schema.organization)
      .set({
        plan: 'pro',
        subscriptionStatus: 'active',
        billingProvider: 'dodo',
        billingInterval: 'month',
        billingCustomerId: 'cus_test',
        billingSubscriptionId: 'sub_active_1',
        currentPeriodEnd: new Date('2027-01-21T00:00:00.000Z'),
      })
      .where(eq(schema.organization.id, 'org_1'));

    const cancelRes = await cancelPost(
      new Request('http://localhost:3000/api/billing/cancel', {
        method: 'POST',
        headers: makeFakeSessionHeaders(),
        body: JSON.stringify({ action: 'cancel', feedback: 'too_expensive' }),
      })
    );
    expect(cancelRes.status).toBe(200);
    const cBody = (await cancelRes.json()) as { cancelAtPeriodEnd: boolean };
    expect(cBody.cancelAtPeriodEnd).toBe(true);
    expect(cancelCalls[0]).toEqual({ subscriptionId: 'sub_active_1', cancelAtPeriodEnd: true });

    const [afterCancel] = await db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, 'org_1'));
    expect(afterCancel.plan).toBe('pro');
    expect(afterCancel.cancelAtPeriodEnd).toBe(true);

    const resumeRes = await cancelPost(
      new Request('http://localhost:3000/api/billing/cancel', {
        method: 'POST',
        headers: makeFakeSessionHeaders(),
        body: JSON.stringify({ action: 'resume' }),
      })
    );
    expect(resumeRes.status).toBe(200);
    const rBody = (await resumeRes.json()) as { cancelAtPeriodEnd: boolean };
    expect(rBody.cancelAtPeriodEnd).toBe(false);
  });

  it('applies 50% off 3-cycle save offer, prevents double-claim, and hard-caps at 10 global claims', async () => {
    expect(getSaveOfferSpec('month')).toMatchObject({
      code: 'STAY50M',
      discountPercent: 50,
      cycles: 3,
    });
    expect(getSaveOfferSpec('year')).toMatchObject({
      code: 'STAY25Y',
      discountPercent: 25,
      cycles: 1,
    });

    await db
      .update(schema.organization)
      .set({
        plan: 'pro',
        subscriptionStatus: 'active',
        billingProvider: 'dodo',
        billingInterval: 'month',
        billingCustomerId: 'cus_1',
        billingSubscriptionId: 'sub_save_1',
        cancelAtPeriodEnd: true,
      })
      .where(eq(schema.organization.id, 'org_1'));

    // Claim #1 succeeds and clears scheduled cancellation
    const claim1 = await saveOfferPost(
      new Request('http://localhost:3000/api/billing/save-offer', {
        method: 'POST',
        headers: makeFakeSessionHeaders(),
      })
    );
    expect(claim1.status).toBe(200);
    const j1 = (await claim1.json()) as { code: string; spotsRemaining: number };
    expect(j1.code).toBe('STAY50M');
    expect(j1.spotsRemaining).toBe(SAVE_OFFER_GLOBAL_CAP - 1);
    expect(appliedDiscounts).toEqual([{ subscriptionId: 'sub_save_1', discountCode: 'STAY50M' }]);

    // Same org claiming again returns 409
    const dup = await saveOfferPost(
      new Request('http://localhost:3000/api/billing/save-offer', {
        method: 'POST',
        headers: makeFakeSessionHeaders(),
      })
    );
    expect(dup.status).toBe(409);

    // Seed remaining 9 claims (total = 10)
    const now = new Date();
    for (let i = 2; i <= SAVE_OFFER_GLOBAL_CAP; i++) {
      await db.insert(schema.organization).values({
        id: `org_seed_${i}`,
        name: `Seed ${i}`,
        slug: `seed-${i}`,
        type: 'personal',
        plan: 'pro',
        subscriptionStatus: 'active',
        createdAt: now,
        updatedAt: now,
      });
      await db.insert(schema.billingSaveOffers).values({
        organizationId: `org_seed_${i}`,
        userId: `usr_seed_${i}`,
        subscriptionId: `sub_seed_${i}`,
        code: 'STAY50M',
        discountPercent: 50,
        cycles: 3,
        claimedAt: now,
      });
    }

    // 11th customer sees ineligible and gets 409 exhausted
    await db.insert(schema.user).values({
      id: 'usr_11',
      name: 'User 11',
      email: 'eleven@test.example',
      emailVerified: true,
      activeOrganizationId: 'org_11',
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(schema.organization).values({
      id: 'org_11',
      name: 'Org 11',
      slug: 'org-11',
      type: 'personal',
      plan: 'pro',
      subscriptionStatus: 'active',
      billingProvider: 'dodo',
      billingInterval: 'month',
      billingSubscriptionId: 'sub_11',
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(schema.member).values({
      id: 'mem_11',
      organizationId: 'org_11',
      userId: 'usr_11',
      role: 'owner',
      createdAt: now,
    });

    const status11 = await getSaveOfferStatus(db, 'org_11', 'month', true);
    expect(status11.eligible).toBe(false);
    expect(status11.spotsRemaining).toBe(0);

    mockState.userId = 'usr_11';
    mockState.orgId = 'org_11';
    const res11 = await saveOfferPost(
      new Request('http://localhost:3000/api/billing/save-offer', {
        method: 'POST',
        headers: makeFakeSessionHeaders('198.51.100.99'),
      })
    );
    expect(res11.status).toBe(409);
  });

  it('blocks save-offer claim during unpaid 7-day free trial so spots stay reserved for paid subscribers', async () => {
    await db
      .update(schema.organization)
      .set({
        plan: 'pro',
        subscriptionStatus: 'trialing',
        trialEndsAt: new Date(Date.now() + 5 * 86_400_000),
        billingProvider: 'dodo',
        billingInterval: 'month',
        billingSubscriptionId: 'sub_trial_1',
      })
      .where(eq(schema.organization.id, 'org_1'));

    const status = await getSaveOfferStatus(db, 'org_1', 'month', true, true);
    expect(status.eligible).toBe(false);

    const res = await saveOfferPost(
      new Request('http://localhost:3000/api/billing/save-offer', {
        method: 'POST',
        headers: makeFakeSessionHeaders(),
      })
    );
    expect(res.status).toBe(409);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe('save_offer_trial_only');
    expect(appliedDiscounts).toEqual([]);
  });
});
