import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as ADMIN_ACTIVITY_GET } from '../../app/api/admin/activity/route';
import { GET as ADMIN_AUDIT_LOGS_GET } from '../../app/api/admin/audit-logs/route';
import { GET as ADMIN_OVERVIEW_GET } from '../../app/api/admin/overview/route';
import { GET as ADMIN_WORKSPACES_GET } from '../../app/api/admin/workspaces/route';
import { PATCH as ADMIN_WORKSPACE_PATCH } from '../../app/api/admin/workspaces/[id]/route';
import * as pdfRouteMod from '../../app/api/pdf/route';
import * as savedPdfRouteMod from '../../app/api/v1/invoices/[id]/pdf/route';
import * as publicInvoicePdfMod from '../../app/i/[token]/pdf/route';
import * as publicStatementPdfMod from '../../app/s/[token]/pdf/route';
import { createBlankInvoice } from '../invoiceDefaults';
import { SUPER_ADMIN_EMAIL } from '../server/admin';
import { writeAuditLog } from '../server/audit';
import * as schema from '../server/db/schema';
import * as sessionMod from '../server/session';
import { DEFAULT_BUSINESS_PROFILE } from '../storage';
import { createTestDb, seedWorkspace, type TestDbHandle } from './helpers/testDb';

vi.mock('@vercel/functions', async () => {
  const actual = await vi.importActual<typeof import('@vercel/functions')>('@vercel/functions');
  return {
    ...actual,
    waitUntil: vi.fn((promise: Promise<unknown>) => actual.waitUntil(promise)),
  };
});

describe('Admin Hardening: Webhooks, Postgres Audit Logs, SQL Aggregates, Pagination & PDF Reliability', () => {
  let dbHandle: TestDbHandle | null = null;
  const savedEnv = { ...process.env };

  function mockSuperAdminIdentity() {
    vi.spyOn(sessionMod, 'getAuthenticatedIdentity').mockResolvedValue({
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
  }

  beforeEach(async () => {
    process.env.ADMIN_EMAILS = SUPER_ADMIN_EMAIL;
    dbHandle = await createTestDb();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    if (dbHandle) {
      await dbHandle.close();
      dbHandle = null;
    }
    for (const key of Object.keys(process.env)) {
      if (!(key in savedEnv)) {
        delete process.env[key];
      }
    }
    Object.assign(process.env, savedEnv);
  });

  it('surfaces Dodo, Resend, and Stripe Connect webhook_events & failures in GET /api/admin/activity', async () => {
    const ws = await seedWorkspace(dbHandle!.db, {
      email: 'webhook-org@example.com',
      plan: 'pro',
    });
    const now = new Date();

    // Insert canonical webhook_events across all 3 providers including failures, bounces, and disputes
    await dbHandle!.db.insert(schema.webhookEvents).values([
      {
        provider: 'dodo',
        providerEventId: 'wh_dodo_failed_1',
        eventType: 'subscription.renewed',
        organizationId: ws.organization.id,
        status: 'failed',
        signatureValid: true,
        attempts: 3,
        lastError: 'Postgres connection reset',
        receivedAt: new Date(now.getTime() - 10_000),
      },
      {
        provider: 'resend',
        providerEventId: 'wh_resend_bounce_1',
        eventType: 'email.bounced',
        organizationId: ws.organization.id,
        status: 'processed',
        signatureValid: true,
        attempts: 1,
        receivedAt: new Date(now.getTime() - 20_000),
        processedAt: new Date(now.getTime() - 19_000),
      },
      {
        provider: 'stripe_connect',
        providerEventId: 'evt_stripe_dispute_1',
        eventType: 'charge.dispute.created',
        organizationId: ws.organization.id,
        status: 'processed',
        signatureValid: true,
        attempts: 1,
        receivedAt: new Date(now.getTime() - 30_000),
        processedAt: new Date(now.getTime() - 29_000),
      },
      {
        provider: 'dodo',
        providerEventId: 'evt_dual_written_ok',
        eventType: 'subscription.active',
        organizationId: ws.organization.id,
        status: 'processed',
        signatureValid: true,
        attempts: 1,
        receivedAt: new Date(now.getTime() - 40_000),
        processedAt: new Date(now.getTime() - 39_000),
      },
    ]);

    // Legacy billing_events row matching evt_dual_written_ok
    await dbHandle!.db.insert(schema.billingEvents).values({
      id: 'evt_dual_written_ok',
      provider: 'dodo',
      type: 'subscription.active',
      organizationId: ws.organization.id,
      processedAt: new Date(now.getTime() - 39_000),
    });

    mockSuperAdminIdentity();
    const res = await ADMIN_ACTIVITY_GET(
      new Request('http://localhost:3000/api/admin/activity')
    );
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      webhookEvents: Array<{
        provider: string;
        providerEventId: string;
        eventType: string;
        status: string;
        attempts: number;
        lastError: string | null;
        organizationName: string;
      }>;
      webhookSummary: {
        total: number;
        failed: number;
        byProvider: { dodo: number; resend: number; stripe_connect: number };
      };
      billingEvents: Array<{ id: string }>;
      recentActivity: Array<{
        id: string;
        kind: string;
        title: string;
        detail: string;
        status: string;
      }>;
    };

    expect(body.webhookEvents).toHaveLength(4);
    expect(body.webhookSummary).toEqual({
      total: 4,
      failed: 1,
      byProvider: { dodo: 2, resend: 1, stripe_connect: 1 },
    });

    const dodoFailed = body.webhookEvents.find((e) => e.providerEventId === 'wh_dodo_failed_1');
    expect(dodoFailed).toMatchObject({
      provider: 'dodo',
      status: 'failed',
      attempts: 3,
      lastError: 'Postgres connection reset',
      organizationName: ws.organization.name,
    });

    const resendBounce = body.webhookEvents.find(
      (e) => e.providerEventId === 'wh_resend_bounce_1'
    );
    expect(resendBounce).toMatchObject({
      provider: 'resend',
      eventType: 'email.bounced',
    });

    const stripeDispute = body.webhookEvents.find(
      (e) => e.providerEventId === 'evt_stripe_dispute_1'
    );
    expect(stripeDispute).toMatchObject({
      provider: 'stripe_connect',
      eventType: 'charge.dispute.created',
    });

    // Legacy billing_events still present
    expect(body.billingEvents.map((e) => e.id)).toContain('evt_dual_written_ok');

    // Unified activity feed surfaces failed Dodo, Resend bounce, and Stripe dispute as error,
    // without duplicating the dual-written succeeded Dodo webhook.
    const webhookFeedItems = body.recentActivity.filter((ev) => ev.kind === 'webhook');
    expect(webhookFeedItems).toHaveLength(3);
    expect(webhookFeedItems.every((ev) => ev.status === 'error')).toBe(true);
    expect(
      webhookFeedItems.some((ev) => ev.detail.includes('Postgres connection reset'))
    ).toBe(true);
    expect(webhookFeedItems.some((ev) => ev.title.includes('email.bounced'))).toBe(true);
    expect(webhookFeedItems.some((ev) => ev.title.includes('charge.dispute.created'))).toBe(true);
  });

  it('protects GET /api/admin/audit-logs with requireSuperAdmin() and serves real paginated Postgres audit_logs', async () => {
    // 1. Unauthenticated -> 401
    vi.spyOn(sessionMod, 'getAuthenticatedIdentity').mockResolvedValueOnce(null);
    const unauthRes = await ADMIN_AUDIT_LOGS_GET(
      new Request('http://localhost:3000/api/admin/audit-logs')
    );
    expect(unauthRes.status).toBe(401);

    // 2. Non-super-admin -> 403
    vi.spyOn(sessionMod, 'getAuthenticatedIdentity').mockResolvedValueOnce({
      user: {
        id: 'usr_non_admin',
        email: 'member@example.com',
        emailVerified: true,
        name: 'Member',
        image: null,
        trialClaimedAt: null,
        activeOrganizationId: null,
      },
      sessionId: null,
      provider: 'clerk',
    });
    const forbiddenRes = await ADMIN_AUDIT_LOGS_GET(
      new Request('http://localhost:3000/api/admin/audit-logs')
    );
    expect(forbiddenRes.status).toBe(403);

    // Seed workspace and super admin user record so actor email joins cleanly
    const ws = await seedWorkspace(dbHandle!.db, {
      email: 'audit-target@example.com',
      plan: 'free',
    });
    await dbHandle!.db.insert(schema.user).values({
      id: 'usr_super_admin',
      name: 'Founder',
      email: SUPER_ADMIN_EMAIL,
      emailVerified: true,
    });

    mockSuperAdminIdentity();
    vi.spyOn(console, 'info').mockImplementation(() => {});

    // Run 3 real admin console mutations that persist to Postgres audit_logs
    await ADMIN_WORKSPACE_PATCH(
      new Request(`http://localhost:3000/api/admin/workspaces/${ws.organization.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ action: 'set_plan', plan: 'pro' }),
      }),
      { params: Promise.resolve({ id: ws.organization.id }) }
    );
    await ADMIN_WORKSPACE_PATCH(
      new Request(`http://localhost:3000/api/admin/workspaces/${ws.organization.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ action: 'set_email_pause', paused: true, reason: 'Abuse check' }),
      }),
      { params: Promise.resolve({ id: ws.organization.id }) }
    );
    await ADMIN_WORKSPACE_PATCH(
      new Request(`http://localhost:3000/api/admin/workspaces/${ws.organization.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ action: 'reset_monthly_quota' }),
      }),
      { params: Promise.resolve({ id: ws.organization.id }) }
    );

    // Also insert a tenant user audit log to test actorType filtering
    await writeAuditLog(
      {
        organizationId: ws.organization.id,
        actorUserId: ws.user.id,
        actorType: 'user',
        actorRole: 'owner',
        action: 'invoice.created',
        entityType: 'invoice',
        entityId: 'inv_123',
        diff: { invoiceNumber: 'INV-0001' },
      },
      dbHandle!.db
    );

    // Invalid actorType -> 400
    const invalidFilterRes = await ADMIN_AUDIT_LOGS_GET(
      new Request('http://localhost:3000/api/admin/audit-logs?actorType=hacker')
    );
    expect(invalidFilterRes.status).toBe(400);

    // Paginated admin audit logs (page 1 of 2, limit 2)
    const page1Res = await ADMIN_AUDIT_LOGS_GET(
      new Request('http://localhost:3000/api/admin/audit-logs?actorType=admin&page=1&limit=2')
    );
    expect(page1Res.status).toBe(200);
    const page1Body = (await page1Res.json()) as {
      auditLogs: Array<{
        id: string;
        action: string;
        actorType: string;
        actorEmail: string | null;
        organizationName: string;
      }>;
      total: number;
      pagination: {
        page: number;
        limit: number;
        total: number;
        totalPages: number;
        hasNextPage: boolean;
        hasPrevPage: boolean;
      };
    };
    expect(page1Body.total).toBe(3);
    expect(page1Body.auditLogs).toHaveLength(2);
    expect(page1Body.pagination).toEqual({
      page: 1,
      limit: 2,
      total: 3,
      totalPages: 2,
      hasNextPage: true,
      hasPrevPage: false,
    });
    expect(page1Body.auditLogs[0].actorEmail).toBe(SUPER_ADMIN_EMAIL);
    expect(page1Body.auditLogs[0].organizationName).toBe(ws.organization.name);

    // Page 2 of 2
    const page2Res = await ADMIN_AUDIT_LOGS_GET(
      new Request('http://localhost:3000/api/admin/audit-logs?actorType=admin&page=2&limit=2')
    );
    expect(page2Res.status).toBe(200);
    const page2Body = (await page2Res.json()) as typeof page1Body;
    expect(page2Body.auditLogs).toHaveLength(1);
    expect(page2Body.pagination.hasNextPage).toBe(false);
    expect(page2Body.pagination.hasPrevPage).toBe(true);

    // Combined across pages yields all 3 unique admin actions
    const allAdminIds = new Set([
      ...page1Body.auditLogs.map((r) => r.id),
      ...page2Body.auditLogs.map((r) => r.id),
    ]);
    expect(allAdminIds.size).toBe(3);

    // Unfiltered returns all 4 (3 admin + 1 user)
    const allRes = await ADMIN_AUDIT_LOGS_GET(
      new Request('http://localhost:3000/api/admin/audit-logs?actorType=all')
    );
    expect(allRes.status).toBe(200);
    const allBody = (await allRes.json()) as typeof page1Body;
    expect(allBody.total).toBe(4);

    // Search filter
    const searchRes = await ADMIN_AUDIT_LOGS_GET(
      new Request('http://localhost:3000/api/admin/audit-logs?q=reset_monthly_quota')
    );
    expect(searchRes.status).toBe(200);
    const searchBody = (await searchRes.json()) as typeof page1Body;
    expect(searchBody.total).toBe(1);
    expect(searchBody.auditLogs[0].action).toBe('admin.reset_monthly_quota');
  });

  it('computes SQL aggregate KPIs accurately in GET /api/admin/overview and exposes zero-secret health flags', async () => {
    const future = new Date(Date.now() + 5 * 86_400_000);
    const past = new Date(Date.now() - 5 * 86_400_000);

    await dbHandle!.db.insert(schema.organization).values([
      // 1. Free org -> $0
      {
        id: 'org_free',
        name: 'Free Org',
        slug: 'free-org',
        plan: 'free',
        subscriptionStatus: 'active',
        seatsPurchased: 1,
      },
      // 2. Paid Pro monthly -> 1000 cents, 1 paid seat
      {
        id: 'org_pro_m',
        name: 'Pro Monthly',
        slug: 'pro-monthly',
        plan: 'pro',
        subscriptionStatus: 'active',
        billingInterval: 'month',
        billingSubscriptionId: 'sub_pro_m',
        seatsPurchased: 1,
      },
      // 3. Paid Pro yearly -> 800 cents, 1 paid seat
      {
        id: 'org_pro_y',
        name: 'Pro Yearly',
        slug: 'pro-yearly',
        plan: 'pro',
        subscriptionStatus: 'active',
        billingInterval: 'year',
        billingSubscriptionId: 'sub_pro_y',
        seatsPurchased: 1,
      },
      // 4. Comped Pro (no billingSubscriptionId) -> 0 cents, 1 paid seat
      {
        id: 'org_pro_comp',
        name: 'Pro Comp',
        slug: 'pro-comp',
        plan: 'pro',
        subscriptionStatus: 'active',
        seatsPurchased: 1,
      },
      // 5. Active Pro Trial -> 0 cents, trialing bucket
      {
        id: 'org_trial_active',
        name: 'Active Trial',
        slug: 'trial-active',
        plan: 'pro',
        subscriptionStatus: 'trialing',
        trialEndsAt: future,
        seatsPurchased: 1,
      },
      // 6. Expired Pro Trial -> 0 cents, free bucket
      {
        id: 'org_trial_expired',
        name: 'Expired Trial',
        slug: 'trial-expired',
        plan: 'pro',
        subscriptionStatus: 'trialing',
        trialEndsAt: past,
        seatsPurchased: 1,
      },
      // 7. Paid Business monthly (5 seats = 1999 + 2*499 = 2997 cents), email paused
      {
        id: 'org_biz_m',
        name: 'Biz Monthly',
        slug: 'biz-monthly',
        type: 'team',
        plan: 'business',
        subscriptionStatus: 'active',
        billingInterval: 'month',
        billingSubscriptionId: 'sub_biz_m',
        seatsPurchased: 5,
        emailSendingPaused: true,
      },
      // 8. Past-due Business yearly inside grace (4 seats = 1600 + 1*400 = 2000 cents)
      {
        id: 'org_biz_grace',
        name: 'Biz Grace',
        slug: 'biz-grace',
        type: 'team',
        plan: 'business',
        subscriptionStatus: 'past_due',
        gracePeriodEndsAt: future,
        billingInterval: 'year',
        billingSubscriptionId: 'sub_biz_grace',
        seatsPurchased: 4,
      },
      // 9. Past-due Pro expired grace -> 0 cents, free bucket + pastDue count
      {
        id: 'org_pro_past_expired',
        name: 'Pro Past Expired',
        slug: 'pro-past-expired',
        plan: 'pro',
        subscriptionStatus: 'past_due',
        gracePeriodEndsAt: past,
        billingInterval: 'month',
        billingSubscriptionId: 'sub_pro_expired',
        seatsPurchased: 1,
      },
      // 10. Canceled Business -> 0 cents, free bucket
      {
        id: 'org_biz_canceled',
        name: 'Biz Canceled',
        slug: 'biz-canceled',
        type: 'team',
        plan: 'business',
        subscriptionStatus: 'canceled',
        billingInterval: 'month',
        billingSubscriptionId: 'sub_biz_canceled',
        seatsPurchased: 5,
      },
    ]);

    // Set distinctive secret values to prove ZERO secrets leak in overview response
    const secretTurnstile = 'SUPER_SECRET_TURNSTILE_999';
    const secretStripe = 'sk_test_SUPER_SECRET_STRIPE_888';
    const secretStripeWh = 'whsec_SUPER_SECRET_STRIPE_WH_777';
    const secretCron = 'SUPER_SECRET_CRON_666';

    process.env.TURNSTILE_SECRET_KEY = secretTurnstile;
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = '0x4AAAAAA_sitekey';
    process.env.TURNSTILE_HOSTNAMES = 'www.egretbill.com';
    process.env.STRIPE_SECRET_KEY = secretStripe;
    process.env.STRIPE_WEBHOOK_SECRET = secretStripeWh;
    process.env.CRON_SECRET = secretCron;

    mockSuperAdminIdentity();
    const res = await ADMIN_OVERVIEW_GET(
      new Request('http://localhost:3000/api/admin/overview')
    );
    expect(res.status).toBe(200);

    const rawText = await res.text();
    expect(rawText).not.toContain(secretTurnstile);
    expect(rawText).not.toContain(secretStripe);
    expect(rawText).not.toContain(secretStripeWh);
    expect(rawText).not.toContain(secretCron);

    const body = JSON.parse(rawText) as {
      kpis: {
        totalWorkspaces: number;
        estimatedMrrCents: number;
        totalPaidSeats: number;
        planBreakdown: {
          free: number;
          trialing: number;
          pro: number;
          business: number;
          pastDue: number;
          emailPaused: number;
        };
      };
      systemHealth: {
        turnstile: {
          configured: boolean;
          siteKeyConfigured: boolean;
          hostnamesConfigured: boolean;
        };
        stripeConnect: {
          configured: boolean;
          secretKeyConfigured: boolean;
          webhookConfigured: boolean;
          mode: string;
        };
        arCron: {
          configured: boolean;
          schedule: string;
        };
      };
    };

    expect(body.kpis.totalWorkspaces).toBe(10);
    expect(body.kpis.planBreakdown).toEqual({
      free: 4, // org_free, org_trial_expired, org_pro_past_expired, org_biz_canceled
      trialing: 1, // org_trial_active
      pro: 3, // org_pro_m, org_pro_y, org_pro_comp
      business: 2, // org_biz_m, org_biz_grace
      pastDue: 2, // org_biz_grace, org_pro_past_expired
      emailPaused: 1, // org_biz_m
    });
    // Paid seats: 3 Pro (3) + Biz Monthly (5) + Biz Grace (4) = 12
    expect(body.kpis.totalPaidSeats).toBe(12);
    // MRR: 1500 + 1200 + 4900 + 3300 = 10900 cents
    expect(body.kpis.estimatedMrrCents).toBe(10900);

    expect(body.systemHealth.turnstile).toEqual({
      configured: true,
      siteKeyConfigured: true,
      hostnamesConfigured: true,
    });
    expect(body.systemHealth.stripeConnect).toEqual({
      configured: true,
      secretKeyConfigured: true,
      webhookConfigured: true,
      mode: 'test',
    });
    expect(body.systemHealth.arCron).toEqual({
      configured: true,
      schedule: '0 13 * * *',
    });

    // When unset, booleans cleanly report false
    delete process.env.TURNSTILE_SECRET_KEY;
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_WEBHOOK_SECRET;
    delete process.env.CRON_SECRET;

    const unsetRes = await ADMIN_OVERVIEW_GET(
      new Request('http://localhost:3000/api/admin/overview')
    );
    const unsetBody = (await unsetRes.json()) as typeof body;
    expect(unsetBody.systemHealth.turnstile.configured).toBe(false);
    expect(unsetBody.systemHealth.stripeConnect).toEqual({
      configured: false,
      secretKeyConfigured: false,
      webhookConfigured: false,
      mode: 'disabled',
    });
    expect(unsetBody.systemHealth.arCron.configured).toBe(false);
  });

  it('paginates GET /api/admin/workspaces cleanly while preserving backwards-compatible fields', async () => {
    const baseTime = Date.now() - 100_000;
    for (let i = 1; i <= 5; i += 1) {
      await dbHandle!.db.insert(schema.organization).values({
        id: `org_page_${i}`,
        name: `Workspace ${i}`,
        slug: `workspace-${i}`,
        plan: i <= 2 ? 'pro' : 'free',
        subscriptionStatus: 'active',
        seatsPurchased: 1,
        createdAt: new Date(baseTime + i * 1_000),
      });
    }

    mockSuperAdminIdentity();

    const p1Res = await ADMIN_WORKSPACES_GET(
      new Request('http://localhost:3000/api/admin/workspaces?page=1&limit=2')
    );
    expect(p1Res.status).toBe(200);
    const p1 = (await p1Res.json()) as {
      month: string;
      total: number;
      page: number;
      limit: number;
      totalPages: number;
      hasNextPage: boolean;
      hasPrevPage: boolean;
      pagination: {
        page: number;
        limit: number;
        total: number;
        totalPages: number;
        hasNextPage: boolean;
        hasPrevPage: boolean;
      };
      workspaces: Array<{ id: string }>;
    };

    expect(p1.total).toBe(5);
    expect(p1.page).toBe(1);
    expect(p1.limit).toBe(2);
    expect(p1.totalPages).toBe(3);
    expect(p1.hasNextPage).toBe(true);
    expect(p1.hasPrevPage).toBe(false);
    expect(p1.pagination.total).toBe(5);
    expect(p1.workspaces.map((w) => w.id)).toEqual(['org_page_5', 'org_page_4']);

    const p3Res = await ADMIN_WORKSPACES_GET(
      new Request('http://localhost:3000/api/admin/workspaces?page=3&limit=2')
    );
    const p3 = (await p3Res.json()) as typeof p1;
    expect(p3.total).toBe(5);
    expect(p3.workspaces.map((w) => w.id)).toEqual(['org_page_1']);
    expect(p3.hasNextPage).toBe(false);
    expect(p3.hasPrevPage).toBe(true);
  });

  it('exports maxDuration=60 on all 4 PDF routes and uses waitUntil for recordUnlimitedPdfExport in /api/pdf', async () => {
    expect(pdfRouteMod.maxDuration).toBe(60);
    expect(savedPdfRouteMod.maxDuration).toBe(60);
    expect(publicInvoicePdfMod.maxDuration).toBe(60);
    expect(publicStatementPdfMod.maxDuration).toBe(60);

    const proWs = await seedWorkspace(dbHandle!.db, {
      email: 'pro-pdf-waituntil@example.com',
      plan: 'pro',
    });
    vi.spyOn(sessionMod, 'getOptionalOrgContext').mockResolvedValueOnce(proWs);

    const vf = await import('@vercel/functions');
    const waitUntilMock = vi.mocked(vf.waitUntil);
    waitUntilMock.mockClear();

    const invoice = createBlankInvoice(DEFAULT_BUSINESS_PROFILE, 'INV-WAIT-01', {
      withSampleItem: true,
    });
    const res = await pdfRouteMod.POST(
      new Request('http://localhost:3000/api/pdf', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3000',
        },
        body: JSON.stringify({ invoice, profile: DEFAULT_BUSINESS_PROFILE }),
      })
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(waitUntilMock).toHaveBeenCalledTimes(1);
    const passedPromise = waitUntilMock.mock.calls[0]?.[0];
    expect(passedPromise).toBeInstanceOf(Promise);
    await passedPromise;
  });

  it('removes ephemeral sessionStorage from AdminConsoleClient and ships GitHub Actions CI workflow template', () => {
    const adminUiPath = path.resolve(
      process.cwd(),
      'components/admin/AdminConsoleClient.tsx'
    );
    const adminUiSrc = readFileSync(adminUiPath, 'utf8');
    expect(adminUiSrc).not.toContain('sessionStorage');
    expect(adminUiSrc).toContain('/api/admin/audit-logs');

    const ciPath = path.resolve(process.cwd(), 'docs/ci-workflow-template.yml');
    const ciSrc = readFileSync(ciPath, 'utf8');
    expect(ciSrc).toContain('npm ci');
    expect(ciSrc).toContain('npm run typecheck');
    expect(ciSrc).toContain('npm run lint');
    expect(ciSrc).toContain('npx vitest run --maxWorkers=2');
    expect(ciSrc).toContain('npm run build');
  });
});
