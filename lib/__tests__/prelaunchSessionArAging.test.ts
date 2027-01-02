import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as AR_AGING_GET } from '../../app/api/v1/dashboard/ar-aging/route';
import { ensurePersonalWorkspace } from '../auth';
import { hasClientSessionHint } from '../../hooks/useRepository';
import * as schema from '../server/db/schema';
import { resetRateLimitStoreForTests } from '../server/rateLimit';
import * as sessionMod from '../server/session';
import { createTestDb, seedWorkspace, type TestDbHandle } from './helpers/testDb';

const { mockClerkAuth, mockClerkCurrentUser } = vi.hoisted(() => ({
  mockClerkAuth: vi.fn(),
  mockClerkCurrentUser: vi.fn(),
}));

vi.mock('@clerk/nextjs/server', () => ({
  auth: () => mockClerkAuth(),
  currentUser: () => mockClerkCurrentUser(),
}));

const clerkReq = () =>
  new Request('http://localhost:3000/api/v1/workspace', {
    headers: { cookie: '__session=jwt; __client_uat=1735620000' },
  });

describe('Gate 2 prelaunch: session errors, first workspace, ar-aging settled totals', () => {
  const envSnapshot = { ...process.env };
  let dbHandle: TestDbHandle | null = null;

  beforeEach(() => {
    resetRateLimitStoreForTests();
    mockClerkAuth.mockReset();
    mockClerkCurrentUser.mockReset();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    if (dbHandle) {
      await dbHandle.close();
      dbHandle = null;
    }
    for (const key of Object.keys(process.env)) {
      if (!(key in envSnapshot)) delete process.env[key];
    }
    Object.assign(process.env, envSnapshot);
  });

  function enableClerk() {
    process.env.CLERK_SECRET_KEY = 'sk_test_mock';
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = 'pk_test_mock';
  }

  it('turns a transient Clerk failure into 503, not null / 401', async () => {
    dbHandle = await createTestDb();
    enableClerk();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockClerkAuth.mockRejectedValue(new Error('fetch failed: ECONNRESET'));

    await expect(sessionMod.getAuthenticatedIdentity(clerkReq())).rejects.toMatchObject({
      status: 503,
      code: 'service_unavailable',
    });
    await expect(sessionMod.requireOrgContext(clerkReq())).rejects.toMatchObject({
      status: 503,
      code: 'service_unavailable',
    });

    // Genuinely signed out is still null -> 401
    mockClerkAuth.mockResolvedValue({ userId: null });
    expect(await sessionMod.getAuthenticatedIdentity(clerkReq())).toBeNull();
    await expect(sessionMod.requireOrgContext(clerkReq())).rejects.toMatchObject({ status: 401 });
  });

  it('returns 403 email_unverified from requireOrgContext for an unverified Clerk email', async () => {
    dbHandle = await createTestDb();
    enableClerk();
    mockClerkAuth.mockResolvedValue({ userId: 'clerk_unverified_gate2' });
    mockClerkCurrentUser.mockResolvedValue({
      id: 'clerk_unverified_gate2',
      primaryEmailAddress: {
        emailAddress: 'gate2@example.com',
        verification: { status: 'unverified' },
      },
      emailAddresses: [
        { emailAddress: 'gate2@example.com', verification: { status: 'unverified' } },
      ],
    });

    await expect(sessionMod.requireOrgContext(clerkReq())).rejects.toMatchObject({
      status: 403,
      code: 'email_unverified',
    });
    // Optional callers (guest PDF) still treat the user as a guest.
    expect(await sessionMod.getOptionalOrgContext(clerkReq())).toBeNull();
  });

  it('sets activeOrganizationId when the first personal workspace is created', async () => {
    dbHandle = await createTestDb();
    await dbHandle.db.insert(schema.user).values({
      id: 'usr_gate2_first',
      email: 'first@example.com',
      name: 'First',
      emailVerified: true,
    });
    const orgId = await ensurePersonalWorkspace({
      id: 'usr_gate2_first',
      name: 'First',
      email: 'first@example.com',
    });
    const [row] = await dbHandle.db
      .select({ activeOrganizationId: schema.user.activeOrganizationId })
      .from(schema.user)
      .where(eq(schema.user.id, 'usr_gate2_first'));
    expect(row.activeOrganizationId).toBe(orgId);
  });

  it('counts Paid invoices with no payment rows in paidLast30Days and monthlySettled, without double counting', async () => {
    dbHandle = await createTestDb();
    const ws = await seedWorkspace(dbHandle.db, { email: 'gate2-aging@test.local', plan: 'pro' });
    const today = new Date().toISOString().slice(0, 10);
    const base = {
      organizationId: ws.organization.id,
      createdByUserId: ws.user.id,
      status: 'Paid' as const,
      issueDate: today,
      currencyCode: 'USD',
      currencySymbol: '$',
      clientSnapshot: { name: 'Imported Client', email: 'c@client.test', address: '' },
      subtotalMu: 12500,
      grandTotalMu: 12500,
      amountPaidMu: 12500,
      balanceDueMu: 0,
    };
    // Imported / directly marked Paid: no payment rows
    await dbHandle.db.insert(schema.invoices).values({
      ...base,
      invoiceNumber: 'INV-IMPORT-1',
      publicToken: 'tok_gate2_import_0001',
    });
    // Paid with a real payment row: must be counted once (from the payment)
    const [withPayment] = await dbHandle.db
      .insert(schema.invoices)
      .values({ ...base, invoiceNumber: 'INV-PAID-2', publicToken: 'tok_gate2_paid_00002' })
      .returning();
    await dbHandle.db.insert(schema.payments).values({
      organizationId: ws.organization.id,
      invoiceId: withPayment.id,
      idempotencyKey: 'gate2-pay-2',
      amountMu: 12500,
      currencyCode: 'USD',
    });

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ws);
    const res = await AR_AGING_GET(new Request('http://localhost:3000/api/v1/dashboard/ar-aging'));
    expect(res.status).toBe(200);
    const usd = (await res.json()).byCurrency.USD;
    expect(usd.paidLast30DaysMu).toBe(25000);
    expect(usd.pipeline.settledLast6m.amountMu).toBe(25000);
    const monthKey = new Date().toISOString().slice(0, 7);
    const point = usd.monthlySettled.find((m: { monthKey: string }) => m.monthKey === monthKey);
    expect(point.amountMu).toBe(25000);
  });

  it('does not count historical imported Paid invoices or edited old Paid invoices in recent totals', async () => {
    dbHandle = await createTestDb();
    const ws = await seedWorkspace(dbHandle.db, { email: 'gate2-hist@test.local', plan: 'pro' });
    const today = new Date().toISOString().slice(0, 10);
    const now = new Date();
    const base = {
      organizationId: ws.organization.id,
      createdByUserId: ws.user.id,
      status: 'Paid' as const,
      currencyCode: 'USD',
      currencySymbol: '$',
      clientSnapshot: { name: 'Legacy Client', email: 'legacy@client.test', address: '' },
      subtotalMu: 10000,
      grandTotalMu: 10000,
      amountPaidMu: 10000,
      balanceDueMu: 0,
      createdAt: now,
      updatedAt: now,
    };
    // Historical 2024 Paid invoice whose updatedAt was stamped today (import or later note edit)
    await dbHandle.db.insert(schema.invoices).values({
      ...base,
      invoiceNumber: 'INV-HIST-2024',
      publicToken: 'tok_gate2_hist_2024_1',
      issueDate: '2024-03-15',
      externalLocalId: 'inv_csv_2024',
    });
    // Newly issued Paid invoice created today (no payment row) must still count
    await dbHandle.db.insert(schema.invoices).values({
      ...base,
      invoiceNumber: 'INV-NEW-TODAY',
      publicToken: 'tok_gate2_new_today_1',
      issueDate: today,
      amountPaidMu: 7500,
      subtotalMu: 7500,
      grandTotalMu: 7500,
    });

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ws);
    const res = await AR_AGING_GET(new Request('http://localhost:3000/api/v1/dashboard/ar-aging'));
    expect(res.status).toBe(200);
    const usd = (await res.json()).byCurrency.USD;
    expect(usd.paidLast30DaysMu).toBe(7500);
    expect(usd.pipeline.settledLast6m.amountMu).toBe(7500);
    const monthKey = new Date().toISOString().slice(0, 7);
    const point = usd.monthlySettled.find((m: { monthKey: string }) => m.monthKey === monthKey);
    expect(point.amountMu).toBe(7500);
  });

  it('treats a Clerk __session cookie as a client session hint', () => {
    const origWindow = (globalThis as { window?: unknown }).window;
    const origDocument = (globalThis as { document?: unknown }).document;
    const store = new Map<string, string>();
    const sessionStorage = {
      get length() {
        return store.size;
      },
      key: (i: number) => [...store.keys()][i] ?? null,
    };
    const doc = { cookie: '' };
    Object.defineProperty(globalThis, 'window', { value: { sessionStorage }, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'document', { value: doc, configurable: true, writable: true });
    try {
      expect(hasClientSessionHint()).toBe(false);
      doc.cookie = '__session=eyJhbGciOi.jwt';
      expect(hasClientSessionHint()).toBe(true);
      doc.cookie = 'other=1; __session_abc123=eyJ.jwt';
      expect(hasClientSessionHint()).toBe(true);
      doc.cookie = '__session=';
      expect(hasClientSessionHint()).toBe(false);
    } finally {
      Object.defineProperty(globalThis, 'window', { value: origWindow, configurable: true, writable: true });
      Object.defineProperty(globalThis, 'document', { value: origDocument, configurable: true, writable: true });
    }
  });
});
