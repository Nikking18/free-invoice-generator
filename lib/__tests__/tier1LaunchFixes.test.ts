import { createHmac, randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAuth } from '../auth';
import { getDevMagicLink } from '../server/email';
import { SUPER_ADMIN_EMAIL } from '../server/admin';
import * as schema from '../server/db/schema';
import { withOrgScope } from '../server/db/orgScope';
import { loadPublicInvoiceByToken } from '../server/delivery';
import { resetRateLimitStoreForTests } from '../server/rateLimit';
import * as sessionMod from '../server/session';
import { generatePublicToken } from '../server/serializers';
import { buildWhatsAppInvoiceMessage } from '../whatsapp';
import type { BusinessProfile, Invoice } from '../types';
import { createTestDb, seedWorkspace, type TestDbHandle } from './helpers/testDb';

const { mockClerkAuth, mockSendInvoiceEmail, mockSendTeamInviteEmail } = vi.hoisted(() => ({
  mockClerkAuth: vi.fn(),
  mockSendInvoiceEmail: vi.fn(),
  mockSendTeamInviteEmail: vi.fn(),
}));

vi.mock('@clerk/nextjs/server', () => ({
  auth: mockClerkAuth,
  currentUser: vi.fn(),
}));

vi.mock('../server/email', async () => {
  const actual = await vi.importActual<typeof import('../server/email')>('../server/email');
  return {
    ...actual,
    sendInvoiceEmail: mockSendInvoiceEmail,
    sendTeamInviteEmail: mockSendTeamInviteEmail,
  };
});

import { POST as INVITE_POST } from '../../app/api/v1/team/invitations/route';
import { DELETE as INVITE_DELETE } from '../../app/api/v1/team/invitations/[id]/route';
import { POST as INVITE_ACCEPT } from '../../app/api/v1/team/invitations/[id]/accept/route';
import { POST as SEATS_POST } from '../../app/api/billing/seats/route';
import { POST as SEND_EMAIL_POST } from '../../app/api/v1/invoices/[id]/send-email/route';
import { POST as RESEND_WEBHOOK_POST } from '../../app/api/webhooks/resend/route';
import { GET as ADMIN_WORKSPACES_GET } from '../../app/api/admin/workspaces/route';
import { PATCH as ADMIN_WORKSPACE_PATCH } from '../../app/api/admin/workspaces/[id]/route';
import { POST as INVOICES_POST } from '../../app/api/v1/invoices/route';
import { setBillingProviderForTests } from '../billing/dodo';
import type { BillingProvider } from '../billing/provider';

function signSvix(rawBody: string, secret: string, svixId: string) {
  const ts = String(Math.floor(Date.now() / 1000));
  const keyBytes = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const sig = createHmac('sha256', keyBytes).update(`${svixId}.${ts}.${rawBody}`).digest('base64');
  return {
    'svix-id': svixId,
    'svix-timestamp': ts,
    'svix-signature': `v1,${sig}`,
  };
}

describe('Tier 1 Pre-Marketing Launch Fixes Regression Suite', () => {
  let dbHandle: TestDbHandle | null = null;
  const savedEnv = { ...process.env };

  beforeEach(() => {
    resetRateLimitStoreForTests();
    mockClerkAuth.mockReset();
    mockSendInvoiceEmail.mockReset();
    mockSendTeamInviteEmail.mockReset();
    mockSendTeamInviteEmail.mockResolvedValue({ delivered: true });
    mockSendInvoiceEmail.mockImplementation(async () => ({
      id: `re_${randomUUID().slice(0, 12)}`,
    }));
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    setBillingProviderForTests(null);
    for (const k of Object.keys(process.env)) {
      if (!(k in savedEnv)) delete process.env[k];
    }
    Object.assign(process.env, savedEnv);
    if (dbHandle) {
      await dbHandle.close();
      dbHandle = null;
    }
  });

  it('T1-2 & T1-8a: blocks Admin from inviting/revoking Admin roles & blocks seat reduction below activeMembers + pendingInvites', async () => {
    dbHandle = await createTestDb();
    delete process.env.CLERK_SECRET_KEY;
    delete process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;

    const biz = await seedWorkspace(dbHandle.db, {
      email: 'owner@agency.test',
      name: 'Agency Owner',
      plan: 'business',
    });
    await dbHandle.db
      .update(schema.organization)
      .set({
        seatsPurchased: 4,
        billingProvider: 'dodo',
        billingSubscriptionId: 'sub_biz_test_1',
        billingInterval: 'month',
      })
      .where(eq(schema.organization.id, biz.organization.id));

    // Seed an Admin and a Member (total activeMembers = 3)
    await dbHandle.db.insert(schema.user).values([
      { id: 'usr_admin', email: 'manager@agency.test', name: 'Manager', emailVerified: true },
      { id: 'usr_mem', email: 'staff@agency.test', name: 'Staff', emailVerified: true },
    ]);
    await dbHandle.db.insert(schema.member).values([
      { id: 'mem_admin', organizationId: biz.organization.id, userId: 'usr_admin', role: 'admin' },
      { id: 'mem_staff', organizationId: biz.organization.id, userId: 'usr_mem', role: 'member' },
    ]);

    const scoped = withOrgScope(biz.organization.id, dbHandle.db);
    const [freshOrg] = await dbHandle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, biz.organization.id));

    // 1. Admin tries to invite an accomplice as 'admin' -> MUST be 403
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce({
      user: {
        id: 'usr_admin',
        email: 'manager@agency.test',
        emailVerified: true,
        name: 'Manager',
        image: null,
        trialClaimedAt: null,
      },
      sessionId: 'sess_admin',
      organization: freshOrg,
      role: 'admin',
      effectivePlan: 'business',
      trial: { active: false, expired: false, daysRemaining: 0, endsAt: null },
      scoped,
    });

    const adminEscalateRes = await INVITE_POST(
      new Request('http://localhost:3000/api/v1/team/invitations', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ email: 'accomplice@agency.test', role: 'admin' }),
      })
    );
    expect(adminEscalateRes.status).toBe(403);

    // 2. Owner invites a real 'admin' -> 201 Created (now 3 active + 1 pending = 4 allocated)
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce({
      user: {
        id: biz.user.id,
        email: biz.user.email,
        emailVerified: true,
        name: biz.user.name,
        image: null,
        trialClaimedAt: null,
      },
      sessionId: 'sess_owner',
      organization: freshOrg,
      role: 'owner',
      effectivePlan: 'business',
      trial: { active: false, expired: false, daysRemaining: 0, endsAt: null },
      scoped,
    });
    const ownerInviteRes = await INVITE_POST(
      new Request('http://localhost:3000/api/v1/team/invitations', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ email: 'co-admin@agency.test', role: 'admin' }),
      })
    );
    expect(ownerInviteRes.status).toBe(201);
    const { invitation } = (await ownerInviteRes.json()) as { invitation: { id: string } };

    // 3. Admin tries to revoke Owner's pending 'admin' invite -> 403
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce({
      user: {
        id: 'usr_admin',
        email: 'manager@agency.test',
        emailVerified: true,
        name: 'Manager',
        image: null,
        trialClaimedAt: null,
      },
      sessionId: 'sess_admin',
      organization: freshOrg,
      role: 'admin',
      effectivePlan: 'business',
      trial: { active: false, expired: false, daysRemaining: 0, endsAt: null },
      scoped,
    });
    const adminRevokeRes = await INVITE_DELETE(
      new Request(`http://localhost:3000/api/v1/team/invitations/${invitation.id}`, {
        method: 'DELETE',
        headers: { origin: 'http://localhost:3000' },
      }),
      { params: Promise.resolve({ id: invitation.id }) }
    );
    expect(adminRevokeRes.status).toBe(403);

    // 4. Owner tries to lower seats 4 -> 3 while 3 active + 1 pending invite exist -> 400 seats_below_allocated
    setBillingProviderForTests({
      providerName: 'dodo',
      isConfigured: () => true,
      updateSubscriptionSeats: vi.fn(),
    } as unknown as BillingProvider);
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce({
      user: {
        id: biz.user.id,
        email: biz.user.email,
        emailVerified: true,
        name: biz.user.name,
        image: null,
        trialClaimedAt: null,
      },
      sessionId: 'sess_owner',
      organization: freshOrg,
      role: 'owner',
      effectivePlan: 'business',
      trial: { active: false, expired: false, daysRemaining: 0, endsAt: null },
      scoped,
    });
    const seatDropRes = await SEATS_POST(
      new Request('http://localhost:3000/api/billing/seats', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ seats: 3 }),
      })
    );
    expect(seatDropRes.status).toBe(400);
    const seatDropBody = (await seatDropRes.json()) as { error: string };
    expect(seatDropBody.error).toBe('seats_below_allocated');
  });

  it('T1-4, T1-7a & L1: shows $0.00 due on paid/zero-balance WhatsApp, marks Viewed past-due Overdue, and strips workspace defaults from public invoice', async () => {
    dbHandle = await createTestDb();
    const pro = await seedWorkspace(dbHandle.db, {
      email: 'pro@studio.test',
      name: 'Pro Studio',
      plan: 'pro',
    });

    // $0 remaining balance on Sent invoice must display $0.00 (NOT $900.00)
    const zeroBalanceInvoice = {
      id: 'inv-zero',
      invoiceNumber: 'INV-0900',
      date: '2026-12-01',
      dueDate: '2026-12-10',
      paymentTerms: 'Net 15 Days',
      status: 'Sent',
      clientName: 'Carlos Client',
      clientAddress: '',
      currencyCode: 'USD',
      currencySymbol: '$',
      lineItems: [],
      invoiceDiscountType: 'flat',
      invoiceDiscountValue: 0,
      taxRate: 0,
      shippingFee: 0,
      amountPaid: 900,
      notes: '',
      paymentInstructions: '',
      terms: '',
      subtotal: 900,
      discountTotal: 0,
      taxableSubtotal: 900,
      taxTotal: 0,
      grandTotal: 900,
      balanceDue: 0,
      createdAt: '',
      updatedAt: '',
    } as Invoice;

    const msg = buildWhatsAppInvoiceMessage({
      invoice: zeroBalanceInvoice,
      profile: {
        name: 'Carlos Plumbing',
        ownerName: 'Carlos',
        email: 'carlos@plumbing.test',
        phone: '',
        website: '',
        address: '',
        defaultCurrency: 'USD',
        defaultCurrencySymbol: '$',
        defaultTaxRate: 0,
        defaultPaymentTerms: 'Net 15 Days',
        defaultNotes: '',
        defaultTerms: '',
      } as BusinessProfile,
      hostedUrl: 'https://www.freeinvoice.live/i/tok123',
    });
    expect(msg).toContain('$0.00');
    expect(msg).not.toContain('$900.00');

    // Update profile with private defaultNotes / defaultTerms / defaultPaymentLink
    await dbHandle.db
      .update(schema.businessProfiles)
      .set({
        defaultNotes: 'INTERNAL DEFAULT NOTE',
        defaultTerms: 'INTERNAL DEFAULT TERMS',
        defaultPaymentLink: 'https://pay.example.com/old-default',
      })
      .where(eq(schema.businessProfiles.organizationId, pro.organization.id));

    // Seed a past-due Viewed invoice with a public token
    const token = generatePublicToken();
    const [viewedInv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: pro.organization.id,
        invoiceNumber: 'PRO-VIEWED-OD',
        publicToken: token,
        status: 'Viewed',
        issueDate: '2026-11-01',
        dueDate: '2026-11-15',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Client A', address: '' },
        subtotalMu: 50000,
        grandTotalMu: 50000,
        balanceDueMu: 50000,
      })
      .returning();

    // L1: loadPublicInvoiceByToken strips workspace defaultNotes/defaultTerms/defaultPaymentLink
    const bundle = await loadPublicInvoiceByToken(token);
    expect(bundle).not.toBeNull();
    expect(bundle!.profile.defaultNotes).toBe('');
    expect(bundle!.profile.defaultTerms).toBe('');
    expect(bundle!.profile.defaultPaymentLink).toBe('');
    expect(bundle!.profile.emailVerified).toBeUndefined();

    // T1-7a: markOverdueInvoices transitions Viewed -> Overdue
    const scoped = withOrgScope(pro.organization.id, dbHandle.db);
    await scoped.markOverdueInvoices('2026-12-18');
    const [afterOd] = await dbHandle.db
      .select({ status: schema.invoices.status })
      .from(schema.invoices)
      .where(eq(schema.invoices.id, viewedInv.id));
    expect(afterOd.status).toBe('Overdue');
  });

  it('T1-5 (H2): serializes 25 concurrent send-email calls so exactly 20 succeed and 5 hit 429 daily_send_limit', async () => {
    dbHandle = await createTestDb();
    const pro = await seedWorkspace(dbHandle.db, {
      email: 'sender@studio.test',
      name: 'Fast Studio',
      plan: 'pro',
    });

    await dbHandle.db
      .update(schema.businessProfiles)
      .set({ email: 'sender@studio.test', emailVerified: true })
      .where(eq(schema.businessProfiles.organizationId, pro.organization.id));

    const [inv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: pro.organization.id,
        invoiceNumber: 'INV-BURST-1',
        publicToken: generatePublicToken(),
        status: 'Draft',
        issueDate: '2026-12-18',
        dueDate: '2027-01-01',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Burst Client', address: '' },
        subtotalMu: 10000,
        grandTotalMu: 10000,
        balanceDueMu: 10000,
      })
      .returning();

    const scoped = withOrgScope(pro.organization.id, dbHandle.db);
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValue({
      user: {
        id: pro.user.id,
        email: pro.user.email,
        emailVerified: true,
        name: pro.user.name,
        image: null,
        trialClaimedAt: null,
      },
      sessionId: 'sess_pro',
      organization: pro.organization,
      role: 'owner',
      effectivePlan: 'pro',
      trial: { active: false, expired: false, daysRemaining: 0, endsAt: null },
      scoped,
    });

    const responses = await Promise.all(
      Array.from({ length: 25 }, (_, i) =>
        SEND_EMAIL_POST(
          new Request(`http://localhost:3000/api/v1/invoices/${inv.id}/send-email`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
            body: JSON.stringify({ to: `client${i}@example.com`, note: 'Test burst' }),
          }),
          { params: Promise.resolve({ id: inv.id }) }
        )
      )
    );

    const okCount = responses.filter((r) => r.status === 200).length;
    const throttledCount = responses.filter((r) => r.status === 429).length;
    expect(okCount).toBe(20);
    expect(throttledCount).toBe(5);
    expect(mockSendInvoiceEmail).toHaveBeenCalledTimes(20);
  });

  it('T1-6 (M1 & M2): disables Better Auth cookie fallback when Clerk is configured & blocks unverified invite acceptance', async () => {
    dbHandle = await createTestDb();
    delete process.env.CLERK_SECRET_KEY;
    delete process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
    delete process.env.RESEND_API_KEY;
    delete process.env.TURNSTILE_SECRET_KEY;

    const auth = getAuth();
    await auth.handler(
      new Request('http://localhost:3000/api/auth/sign-in/magic-link', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ email: 'legacy@example.com', callbackURL: '/' }),
      })
    );
    const devLink = getDevMagicLink('legacy@example.com');
    const verifyRes = await auth.handler(
      new Request(devLink!.url, { method: 'GET', headers: { origin: 'http://localhost:3000' } })
    );
    const cookieHeader = verifyRes.headers
      .getSetCookie()
      .find((c) => c.includes('fig.session_token='))!
      .split(';')[0];

    // M1: Enable Clerk and return { userId: null } -> Better Auth cookie MUST be rejected (401)
    process.env.CLERK_SECRET_KEY = 'sk_test_mock';
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = 'pk_test_mock';
    mockClerkAuth.mockResolvedValue({ userId: null });

    const identity = await sessionMod.getAuthenticatedIdentity(
      new Request('http://localhost:3000/api/v1/invoices', {
        headers: { cookie: cookieHeader },
      })
    );
    expect(identity).toBeNull();

    const blockedInvRes = await INVOICES_POST(
      new Request('http://localhost:3000/api/v1/invoices', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3000',
          cookie: cookieHeader,
        },
        body: JSON.stringify({ invoiceNumber: 'SHOULD-FAIL' }),
      })
    );
    expect(blockedInvRes.status).toBe(401);

    // M2: Without Clerk, unverified Better Auth user cannot accept an invitation (403 email_unverified)
    delete process.env.CLERK_SECRET_KEY;
    delete process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
    await dbHandle.db
      .update(schema.user)
      .set({ emailVerified: false })
      .where(eq(schema.user.email, 'legacy@example.com'));

    const acceptRes = await INVITE_ACCEPT(
      new Request('http://localhost:3000/api/v1/team/invitations/inv_fake/accept', {
        method: 'POST',
        headers: { origin: 'http://localhost:3000', cookie: cookieHeader },
      }),
      { params: Promise.resolve({ id: 'inv_fake' }) }
    );
    expect(acceptRes.status).toBe(403);
    expect(((await acceptRes.json()) as { error: string }).error).toBe('email_unverified');
  });

  it('T1-9a (M4): deduplicates Resend svix-id replays & prevents opened -> delivered regression', async () => {
    dbHandle = await createTestDb();
    const secret = 'whsec_dGVzdF9zZWNyZXRfMzJfYnl0ZXNfbG9uZ19rZXk=';
    process.env.RESEND_WEBHOOK_SECRET = secret;

    const pro = await seedWorkspace(dbHandle.db, {
      email: 'webhook@studio.test',
      name: 'Webhook Studio',
      plan: 'pro',
    });
    const [inv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: pro.organization.id,
        invoiceNumber: 'INV-WH-1',
        publicToken: generatePublicToken(),
        status: 'Sent',
        issueDate: '2026-12-18',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'WH Client', address: '' },
      })
      .returning();
    const [delivery] = await dbHandle.db
      .insert(schema.invoiceDeliveries)
      .values({
        organizationId: pro.organization.id,
        invoiceId: inv.id,
        channel: 'email',
        recipient: 'client@example.com',
        providerMessageId: 're_msg_mono_1',
        status: 'opened',
      })
      .returning();

    // 1. Out-of-order 'email.delivered' after 'opened' must NOT regress status back to 'delivered'
    const deliveredBody = JSON.stringify({
      type: 'email.delivered',
      data: { email_id: 're_msg_mono_1' },
    });
    const resDelivered = await RESEND_WEBHOOK_POST(
      new Request('http://localhost:3000/api/webhooks/resend', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...signSvix(deliveredBody, secret, 'msg_svix_1'),
        },
        body: deliveredBody,
      })
    );
    expect(resDelivered.status).toBe(200);
    const [afterDelivered] = await dbHandle.db
      .select({ status: schema.invoiceDeliveries.status })
      .from(schema.invoiceDeliveries)
      .where(eq(schema.invoiceDeliveries.id, delivery.id));
    expect(afterDelivered.status).toBe('opened');

    // 2. 'email.complained' pauses org -> admin unpauses -> replaying exact same svix-id is ignored
    const complainBody = JSON.stringify({
      type: 'email.complained',
      data: { email_id: 're_msg_mono_1' },
    });
    const complainHeaders = {
      'content-type': 'application/json',
      ...signSvix(complainBody, secret, 'msg_svix_complain_1'),
    };
    const res1 = await RESEND_WEBHOOK_POST(
      new Request('http://localhost:3000/api/webhooks/resend', {
        method: 'POST',
        headers: complainHeaders,
        body: complainBody,
      })
    );
    expect(res1.status).toBe(200);

    // Founder unpauses org
    await dbHandle.db
      .update(schema.organization)
      .set({ emailSendingPaused: false, emailPauseReason: null })
      .where(eq(schema.organization.id, pro.organization.id));

    // Replaying exact signed complaint must return duplicate: true and NOT re-pause org
    const res2 = await RESEND_WEBHOOK_POST(
      new Request('http://localhost:3000/api/webhooks/resend', {
        method: 'POST',
        headers: complainHeaders,
        body: complainBody,
      })
    );
    expect(res2.status).toBe(200);
    expect(((await res2.json()) as { duplicate?: boolean }).duplicate).toBe(true);

    const [orgRow] = await dbHandle.db
      .select({ emailSendingPaused: schema.organization.emailSendingPaused })
      .from(schema.organization)
      .where(eq(schema.organization.id, pro.organization.id));
    expect(orgRow.emailSendingPaused).toBe(false);
  });

  it('T1-8b (H-6, H-7, H-8): Admin SQL search works cleanly, default pause mentions Free Invoice Support, and set_plan enforces seat floor & Dodo Payments detach', async () => {
    dbHandle = await createTestDb();
    process.env.ADMIN_EMAILS = SUPER_ADMIN_EMAIL;

    const biz = await seedWorkspace(dbHandle.db, {
      email: 'needle-founder@agency.test',
      name: 'Needle Agency',
      plan: 'business',
    });
    await dbHandle.db
      .update(schema.organization)
      .set({
        seatsPurchased: 4,
        billingProvider: 'dodo',
        billingSubscriptionId: 'sub_live_123',
        billingInterval: 'year',
      })
      .where(eq(schema.organization.id, biz.organization.id));

    // Add 3 extra members (total activeMembers = 4)
    await dbHandle.db.insert(schema.user).values([
      { id: 'u1', email: 'm1@agency.test', name: 'M1', emailVerified: true },
      { id: 'u2', email: 'm2@agency.test', name: 'M2', emailVerified: true },
      { id: 'u3', email: 'm3@agency.test', name: 'M3', emailVerified: true },
    ]);
    await dbHandle.db.insert(schema.member).values([
      { id: 'mm1', organizationId: biz.organization.id, userId: 'u1', role: 'member' },
      { id: 'mm2', organizationId: biz.organization.id, userId: 'u2', role: 'member' },
      { id: 'mm3', organizationId: biz.organization.id, userId: 'u3', role: 'viewer' },
    ]);

    vi.spyOn(sessionMod, 'getAuthenticatedIdentity').mockResolvedValue({
      user: {
        id: 'usr_super',
        email: SUPER_ADMIN_EMAIL,
        emailVerified: true,
        name: 'Nikhil',
        image: null,
        trialClaimedAt: null,
        activeOrganizationId: null,
      },
      sessionId: null,
      provider: 'clerk',
    });

    // 1. SQL search by owner email returns Needle Agency cleanly
    const searchRes = await ADMIN_WORKSPACES_GET(
      new Request('http://localhost:3000/api/admin/workspaces?q=needle-founder@agency.test&filter=business')
    );
    expect(searchRes.status).toBe(200);
    const searchBody = (await searchRes.json()) as { workspaces: Array<{ id: string }> };
    expect(searchBody.workspaces.map((w) => w.id)).toEqual([biz.organization.id]);

    // 2. Lowering Business seats below activeMembers (4 -> 3) is rejected with 400
    const badSeatsRes = await ADMIN_WORKSPACE_PATCH(
      new Request(`http://localhost:3000/api/admin/workspaces/${biz.organization.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ action: 'set_plan', plan: 'business', seatsPurchased: 3 }),
      }),
      { params: Promise.resolve({ id: biz.organization.id }) }
    );
    expect(badSeatsRes.status).toBe(400);

    // 3. Pausing email without custom reason defaults to Free Invoice Support & support@freeinvoice.live
    const pauseRes = await ADMIN_WORKSPACE_PATCH(
      new Request(`http://localhost:3000/api/admin/workspaces/${biz.organization.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ action: 'set_email_pause', paused: true }),
      }),
      { params: Promise.resolve({ id: biz.organization.id }) }
    );
    expect(pauseRes.status).toBe(200);
    const [pausedOrg] = await dbHandle.db
      .select({ emailPauseReason: schema.organization.emailPauseReason })
      .from(schema.organization)
      .where(eq(schema.organization.id, biz.organization.id));
    expect(pausedOrg.emailPauseReason).toContain('Free Invoice Support');
    expect(pausedOrg.emailPauseReason).toContain('support@freeinvoice.live');

    // 4. Downgrading to free with clearBillingSubscription: true detaches Dodo Payments subscription & sets status canceled
    const downgradeRes = await ADMIN_WORKSPACE_PATCH(
      new Request(`http://localhost:3000/api/admin/workspaces/${biz.organization.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({
          action: 'set_plan',
          plan: 'free',
          clearBillingSubscription: true,
        }),
      }),
      { params: Promise.resolve({ id: biz.organization.id }) }
    );
    expect(downgradeRes.status).toBe(200);
    const downgradeBody = (await downgradeRes.json()) as {
      workspace: { plan: string; subscriptionStatus: string; billingSubscriptionId: string | null };
    };
    expect(downgradeBody.workspace.plan).toBe('free');
    expect(downgradeBody.workspace.subscriptionStatus).toBe('canceled');
    expect(downgradeBody.workspace.billingSubscriptionId).toBeNull();
  });
});
