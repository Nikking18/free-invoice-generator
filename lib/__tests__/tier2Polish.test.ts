import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBlankInvoice } from '../invoiceDefaults';
import { SUPER_ADMIN_EMAIL } from '../server/admin';
import * as schema from '../server/db/schema';
import { withOrgScope } from '../server/db/orgScope';
import {
  MemoryRateLimitStore,
  resetRateLimitStoreForTests,
  setRateLimitStoreForTests,
} from '../server/rateLimit';
import { generatePublicToken } from '../server/serializers';
import * as sessionMod from '../server/session';
import * as pdfRenderMod from '../pdf/render';
import { DEFAULT_BUSINESS_PROFILE } from '../storage';
import nextConfig from '../../next.config';
import { GET as ADMIN_ACTIVITY_GET } from '../../app/api/admin/activity/route';
import { PATCH as ADMIN_WORKSPACE_PATCH } from '../../app/api/admin/workspaces/[id]/route';
import { POST as PDF_POST } from '../../app/api/pdf/route';
import { POST as SHARE_EVENT_POST } from '../../app/api/v1/invoices/[id]/share-event/route';
import { POST as MIGRATION_IMPORT_POST } from '../../app/api/v1/migration/import/route';
import { createTestDb, seedWorkspace, type TestDbHandle } from './helpers/testDb';

function buildRenderBody() {
  const invoice = {
    ...createBlankInvoice(DEFAULT_BUSINESS_PROFILE, 'INV-BURST-1', {
      withSampleItem: true,
    }),
    clientName: 'Burst Test Client',
  };
  return JSON.stringify({
    invoice,
    profile: { ...DEFAULT_BUSINESS_PROFILE, logoBase64: '' },
  });
}

describe('Tier 2 Polish: Burst Rate Limits, Chunked Migration, Admin Console & CSP', () => {
  let dbHandle: TestDbHandle | null = null;
  const savedEnv = { ...process.env };

  beforeEach(() => {
    resetRateLimitStoreForTests();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    resetRateLimitStoreForTests();
    setRateLimitStoreForTests(null);
    for (const k of Object.keys(process.env)) {
      if (!(k in savedEnv)) delete process.env[k];
    }
    Object.assign(process.env, savedEnv);
    if (dbHandle) {
      await dbHandle.close();
      dbHandle = null;
    }
  });

  it('enforces 60/min burst rate limit per org on authenticated POST /api/pdf (61st returns 429)', async () => {
    dbHandle = await createTestDb();
    let nowMs = 1_750_000_000_000;
    setRateLimitStoreForTests(new MemoryRateLimitStore(() => nowMs));

    const orgA = await seedWorkspace(dbHandle.db, {
      email: 'pro-a@studio.test',
      name: 'Pro Studio A',
      plan: 'pro',
    });
    const orgB = await seedWorkspace(dbHandle.db, {
      email: 'pro-b@studio.test',
      name: 'Pro Studio B',
      plan: 'business',
    });

    const renderSpy = vi
      .spyOn(pdfRenderMod, 'renderInvoicePdf')
      .mockResolvedValue(Buffer.from('%PDF-1.4\n%mock\n'));

    const ctxSpy = vi
      .spyOn(sessionMod, 'getOptionalOrgContext')
      .mockResolvedValue(orgA);

    const payload = buildRenderBody();

    for (let i = 0; i < 60; i += 1) {
      const res = await PDF_POST(
        new Request('http://localhost:3000/api/pdf', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: 'http://localhost:3000',
          },
          body: payload,
        })
      );
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/pdf');
    }
    expect(renderSpy).toHaveBeenCalledTimes(60);

    // 61st request within 60s for Org A -> 429 with Retry-After, renderer NOT called
    const blockedRes = await PDF_POST(
      new Request('http://localhost:3000/api/pdf', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3000',
        },
        body: payload,
      })
    );
    expect(blockedRes.status).toBe(429);
    expect(Number(blockedRes.headers.get('retry-after'))).toBeGreaterThanOrEqual(1);
    const blockedJson = (await blockedRes.json()) as { error: string; limit?: number };
    expect(blockedJson.error).toBe('quota');
    expect(blockedJson.limit).toBe(60);
    expect(renderSpy).toHaveBeenCalledTimes(60);

    // Independent org B is NOT blocked by org A's burst limit
    ctxSpy.mockResolvedValueOnce(orgB);
    const orgBRes = await PDF_POST(
      new Request('http://localhost:3000/api/pdf', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3000',
        },
        body: payload,
      })
    );
    expect(orgBRes.status).toBe(200);

    // Advance clock past 60s window -> Org A allowed again
    nowMs += 61_000;
    const recoveredRes = await PDF_POST(
      new Request('http://localhost:3000/api/pdf', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3000',
        },
        body: payload,
      })
    );
    expect(recoveredRes.status).toBe(200);
  });

  it('enforces 60/min burst rate limit per org on POST /api/v1/invoices/[id]/share-event (61st returns 429)', async () => {
    dbHandle = await createTestDb();
    let nowMs = 1_750_000_000_000;
    setRateLimitStoreForTests(new MemoryRateLimitStore(() => nowMs));

    const pro = await seedWorkspace(dbHandle.db, {
      email: 'share@studio.test',
      name: 'Share Studio',
      plan: 'pro',
    });

    const [inv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: pro.organization.id,
        invoiceNumber: 'INV-SHARE-1',
        publicToken: generatePublicToken(),
        status: 'Draft',
        issueDate: '2026-12-18',
        dueDate: '2027-01-01',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'WhatsApp Client', address: '' },
        subtotalMu: 15000,
        grandTotalMu: 15000,
        balanceDueMu: 15000,
      })
      .returning();

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValue(pro);

    for (let i = 0; i < 60; i += 1) {
      const res = await SHARE_EVENT_POST(
        new Request(`http://localhost:3000/api/v1/invoices/${inv.id}/share-event`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: 'http://localhost:3000',
          },
          body: JSON.stringify({
            channel: i % 2 === 0 ? 'whatsapp' : 'link',
            recipient: '+14165550199',
            note: `Share #${i + 1}`,
          }),
        }),
        { params: Promise.resolve({ id: inv.id }) }
      );
      expect(res.status).toBe(200);
    }

    // 61st share-event within 60s -> 429 with Retry-After and NO extra DB write
    const throttledRes = await SHARE_EVENT_POST(
      new Request(`http://localhost:3000/api/v1/invoices/${inv.id}/share-event`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3000',
        },
        body: JSON.stringify({
          channel: 'whatsapp',
          recipient: '+14165550199',
          note: 'Should be blocked',
        }),
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(throttledRes.status).toBe(429);
    expect(Number(throttledRes.headers.get('retry-after'))).toBeGreaterThanOrEqual(1);

    const rows = await dbHandle.db
      .select({ id: schema.invoiceDeliveries.id })
      .from(schema.invoiceDeliveries)
      .where(eq(schema.invoiceDeliveries.invoiceId, inv.id));
    expect(rows).toHaveLength(60);

    // Advance past 60s window -> succeeds again
    nowMs += 61_000;
    const afterWindowRes = await SHARE_EVENT_POST(
      new Request(`http://localhost:3000/api/v1/invoices/${inv.id}/share-event`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3000',
        },
        body: JSON.stringify({
          channel: 'link',
          recipient: 'Client Portal',
        }),
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(afterWindowRes.status).toBe(200);
  });

  it('supports sequential >200-row client/item migration chunks, batchOnly/skipProfile flags, idempotency, and graceful malformed-row skipping', async () => {
    dbHandle = await createTestDb();
    const pro = await seedWorkspace(dbHandle.db, {
      email: 'migrate@studio.test',
      name: 'Migrate Studio',
      plan: 'pro',
    });

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValue(pro);

    const allClients = Array.from({ length: 250 }, (_, idx) => ({
      id: `local-cli-${idx + 1}`,
      name: `Client ${idx + 1}`,
      company: `Company ${idx + 1}`,
      email: `client${idx + 1}@example.test`,
    }));

    const allItems = Array.from({ length: 230 }, (_, idx) => ({
      id: `local-itm-${idx + 1}`,
      name: `Service Item ${idx + 1}`,
      description: `Deliverable ${idx + 1}`,
      unitType: 'hour',
      defaultUnitPrice: 100 + idx,
      taxable: idx % 2 === 0,
    }));

    // Batch 0: 200 valid clients + 3 malformed clients, 200 valid items + 2 malformed items, custom profile
    const batch0Res = await MIGRATION_IMPORT_POST(
      new Request('http://localhost:3000/api/v1/migration/import', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3000',
        },
        body: JSON.stringify({
          source: 'json_backup',
          chunkIndex: 0,
          claimTrial: false,
          businessProfile: {
            ...DEFAULT_BUSINESS_PROFILE,
            name: 'Original Studio LLC',
            defaultCurrency: 'EUR',
            defaultCurrencySymbol: '€',
          },
          clients: [
            ...allClients.slice(0, 200),
            null,
            { id: 'bad-empty', name: '   ' },
            { id: 'bad-type', name: 99999 },
          ],
          items: [
            ...allItems.slice(0, 200),
            { id: 'bad-neg', name: 'Negative Price', defaultUnitPrice: -25 },
            { id: 'bad-noname', name: '' },
          ],
          invoices: [],
        }),
      })
    );
    expect(batch0Res.status).toBe(200);
    const batch0Body = (await batch0Res.json()) as {
      imported: { profile: boolean; clients: number; items: number; invoices: number };
      skippedMalformed: { profile: boolean; clients: number; items: number; invoices: number };
      warnings: string[];
    };
    expect(batch0Body.imported).toEqual({
      profile: true,
      clients: 200,
      items: 200,
      invoices: 0,
    });
    expect(batch0Body.skippedMalformed).toEqual({
      profile: false,
      clients: 3,
      items: 2,
      invoices: 0,
    });
    expect(batch0Body.warnings.length).toBeGreaterThanOrEqual(5);

    // Batch 1 (batchOnly: true even with omitted chunkIndex):
    // - 50 new clients + 10 overlapping clients from Batch 0
    // - 30 new items + 5 overlapping items from Batch 0
    // - 2 valid invoices referencing clients from Batch 0 & Batch 1 + 1 malformed javascript: invoice
    // - Attempts to overwrite businessProfile & claimTrial -> MUST be ignored!
    const batch1Res = await MIGRATION_IMPORT_POST(
      new Request('http://localhost:3000/api/v1/migration/import', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3000',
        },
        body: JSON.stringify({
          source: 'json_backup',
          batchOnly: true,
          claimTrial: true,
          businessProfile: {
            ...DEFAULT_BUSINESS_PROFILE,
            name: 'SHOULD NEVER OVERWRITE',
          },
          clients: [...allClients.slice(190, 250)],
          items: [...allItems.slice(195, 230)],
          invoices: [
            {
              id: 'inv-batch-1',
              invoiceNumber: 'INV-2001',
              date: '2026-12-10',
              clientId: 'local-cli-5',
              clientName: 'Client 5',
              lineItems: [
                { description: 'Phase 1', quantity: 2, unitType: 'hour', unitPrice: 150 },
              ],
            },
            {
              id: 'inv-batch-2',
              invoiceNumber: 'INV-2002',
              date: '2026-12-12',
              clientId: 'local-cli-245',
              clientName: 'Client 245',
              lineItems: [
                { description: 'Phase 2', quantity: 1, unitType: 'flat', unitPrice: 800 },
              ],
            },
            {
              id: 'inv-bad-xss',
              invoiceNumber: 'INV-BAD',
              date: '2026-12-12',
              paymentLink: 'javascript:alert(1)',
              lineItems: [],
            },
          ],
        }),
      })
    );
    expect(batch1Res.status).toBe(200);
    const batch1Body = (await batch1Res.json()) as {
      imported: { profile: boolean; clients: number; items: number; invoices: number };
      skippedDuplicates: { clients: number; items: number; invoices: number };
      skippedMalformed: { profile: boolean; clients: number; items: number; invoices: number };
      trial: { activated: boolean };
    };
    expect(batch1Body.imported).toEqual({
      profile: false,
      clients: 50,
      items: 30,
      invoices: 2,
    });
    expect(batch1Body.skippedDuplicates).toEqual({
      clients: 10,
      items: 5,
      invoices: 0,
    });
    expect(batch1Body.skippedMalformed).toEqual({
      profile: false,
      clients: 0,
      items: 0,
      invoices: 1,
    });
    expect(batch1Body.trial.activated).toBe(false);

    // Verify DB integrity: 250 clients, 230 items, 2 invoices with remapped UUIDs, profile preserved
    const scoped = withOrgScope(pro.organization.id, dbHandle.db);
    const storedProfile = await scoped.getDefaultProfile();
    expect(storedProfile?.name).toBe('Original Studio LLC');
    const storedClients = await scoped.listClients();
    expect(storedClients).toHaveLength(250);
    const storedItems = await scoped.listItems();
    expect(storedItems).toHaveLength(230);
    const storedInvoices = await scoped.listInvoicesWithItems();
    expect(storedInvoices).toHaveLength(2);
    for (const entry of storedInvoices) {
      expect(entry.invoice.clientId).toBeTruthy();
      expect(storedClients.some((c) => c.id === entry.invoice.clientId)).toBe(true);
    }

    // Replaying Batch 1 again is 100% idempotent (0 new rows, all counted as duplicates)
    const replayRes = await MIGRATION_IMPORT_POST(
      new Request('http://localhost:3000/api/v1/migration/import', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3000',
        },
        body: JSON.stringify({
          source: 'json_backup',
          skipProfile: true,
          businessProfile: { ...DEFAULT_BUSINESS_PROFILE, name: 'STILL BLOCKED' },
          clients: allClients.slice(200, 250),
          items: allItems.slice(200, 230),
        }),
      })
    );
    expect(replayRes.status).toBe(200);
    const replayBody = (await replayRes.json()) as {
      imported: { profile: boolean; clients: number; items: number; invoices: number };
      skippedDuplicates: { clients: number; items: number; invoices: number };
    };
    expect(replayBody.imported).toEqual({
      profile: false,
      clients: 0,
      items: 0,
      invoices: 0,
    });
    expect(replayBody.skippedDuplicates.clients).toBe(50);
    expect(replayBody.skippedDuplicates.items).toBe(30);
    expect((await scoped.getDefaultProfile())?.name).toBe('Original Studio LLC');

    // Oversized single chunk (>500 clients) cleanly returns 400 validation_error
    const oversizedRes = await MIGRATION_IMPORT_POST(
      new Request('http://localhost:3000/api/v1/migration/import', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3000',
        },
        body: JSON.stringify({
          source: 'json_backup',
          clients: Array.from({ length: 501 }, (_, i) => ({ name: `Bulk ${i}` })),
        }),
      })
    );
    expect(oversizedRes.status).toBe(400);
  });

  it('returns structured recentActivity (signups, upgrades, deliveries, pauses) and auditEvent metadata for Founder Admin', async () => {
    dbHandle = await createTestDb();
    process.env.ADMIN_EMAILS = SUPER_ADMIN_EMAIL;

    const ws = await seedWorkspace(dbHandle.db, {
      email: 'agency-owner@example.test',
      name: 'Alpha Agency',
      plan: 'free',
    });

    const [inv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: ws.organization.id,
        invoiceNumber: 'INV-ACT-1',
        publicToken: generatePublicToken(),
        status: 'Sent',
        issueDate: '2026-12-18',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Act Client', address: '' },
        grandTotalMu: 40000,
        balanceDueMu: 40000,
      })
      .returning();

    await dbHandle.db.insert(schema.invoiceDeliveries).values({
      organizationId: ws.organization.id,
      invoiceId: inv.id,
      channel: 'email',
      recipient: 'buyer@example.test',
      status: 'delivered',
    });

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

    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});

    // Upgrade to Pro and pause email via PATCH /api/admin/workspaces/[id]
    const planPatchRes = await ADMIN_WORKSPACE_PATCH(
      new Request(`http://localhost:3000/api/admin/workspaces/${ws.organization.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ action: 'set_plan', plan: 'pro' }),
      }),
      { params: Promise.resolve({ id: ws.organization.id }) }
    );
    expect(planPatchRes.status).toBe(200);
    const planPatchBody = (await planPatchRes.json()) as {
      auditEvent: { action: string; orgName: string; persistedTo: string };
    };
    expect(planPatchBody.auditEvent.action).toBe('set_plan');
    expect(planPatchBody.auditEvent.orgName).toBe(ws.organization.name);
    expect(planPatchBody.auditEvent.persistedTo).toBe('vercel_server_logs');
    expect(infoSpy).toHaveBeenCalledWith('[admin-audit]', expect.stringContaining('"set_plan"'));

    const pausePatchRes = await ADMIN_WORKSPACE_PATCH(
      new Request(`http://localhost:3000/api/admin/workspaces/${ws.organization.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({
          action: 'set_email_pause',
          paused: true,
          reason: 'Bounce spike investigation',
        }),
      }),
      { params: Promise.resolve({ id: ws.organization.id }) }
    );
    expect(pausePatchRes.status).toBe(200);
    const pausePatchBody = (await pausePatchRes.json()) as {
      auditEvent: { action: string; persistedTo: string };
    };
    expect(pausePatchBody.auditEvent.action).toBe('set_email_pause');
    expect(pausePatchBody.auditEvent.persistedTo).toBe('vercel_server_logs');

    // Fetch /api/admin/activity and verify all 4 structured activity categories + auditLogInfo
    const actRes = await ADMIN_ACTIVITY_GET(
      new Request('http://localhost:3000/api/admin/activity')
    );
    expect(actRes.status).toBe(200);
    const actBody = (await actRes.json()) as {
      recentActivity: Array<{ kind: string; organizationName: string }>;
      pausedWorkspaces: Array<{ id: string; reason: string }>;
      recentUpgrades: Array<{ id: string; plan: string }>;
      auditLogInfo: { storage: string; logPrefix: string };
      billingEvents: unknown[];
      deliveries: unknown[];
      recentUsers: unknown[];
      recentInvoices: unknown[];
    };

    const kinds = new Set(actBody.recentActivity.map((e) => e.kind));
    expect(kinds.has('signup')).toBe(true);
    expect(kinds.has('upgrade')).toBe(true);
    expect(kinds.has('delivery')).toBe(true);
    expect(kinds.has('pause')).toBe(true);
    expect(actBody.pausedWorkspaces).toHaveLength(1);
    expect(actBody.pausedWorkspaces[0].reason).toBe('Bounce spike investigation');
    expect(actBody.recentUpgrades).toHaveLength(1);
    expect(actBody.auditLogInfo.storage).toBe('vercel_server_logs');
    expect(actBody.auditLogInfo.logPrefix).toBe('[admin-audit]');
  });

  it('permits Google OAuth, Clerk Production, Turnstile, Dodo Payments, and Product Hunt in next.config.ts CSP & headers', async () => {
    const headerRules = await nextConfig.headers!();
    const globalRule = headerRules.find((r) => r.source === '/:path*');
    expect(globalRule).toBeDefined();

    const cspHeader = globalRule!.headers.find((h) => h.key === 'Content-Security-Policy');
    expect(cspHeader).toBeDefined();
    const csp = cspHeader!.value;

    const directive = (name: string) =>
      csp
        .split(';')
        .map((s) => s.trim())
        .find((s) => s.startsWith(`${name} `)) || '';

    // Google OAuth
    expect(directive('script-src')).toContain('https://accounts.google.com');
    expect(directive('style-src')).toContain('https://accounts.google.com');
    expect(directive('connect-src')).toContain('https://accounts.google.com');
    expect(directive('frame-src')).toContain('https://accounts.google.com');
    expect(directive('form-action')).toContain('https://accounts.google.com');

    // Clerk Production
    for (const dir of ['script-src', 'connect-src', 'frame-src', 'form-action', 'img-src']) {
      expect(directive(dir)).toContain('https://clerk.freeinvoice.live');
      expect(directive(dir)).toContain('https://accounts.freeinvoice.live');
    }

    // Turnstile
    expect(directive('script-src')).toContain('https://challenges.cloudflare.com');
    expect(directive('connect-src')).toContain('https://challenges.cloudflare.com');
    expect(directive('frame-src')).toContain('https://challenges.cloudflare.com');

    // Dodo Payments
    expect(directive('connect-src')).toContain('https://live.dodopayments.com');
    expect(directive('connect-src')).toContain('https://test.dodopayments.com');
    expect(directive('frame-src')).toContain('https://checkout.dodopayments.com');
    expect(directive('form-action')).toContain('https://checkout.dodopayments.com');
    expect(directive('form-action')).toContain('https://customer.dodopayments.com');

    // Product Hunt
    expect(directive('img-src')).toContain('https://api.producthunt.com');

    // COOP allows Google OAuth popups + API routes marked noindex
    const coop = globalRule!.headers.find((h) => h.key === 'Cross-Origin-Opener-Policy');
    expect(coop?.value).toBe('same-origin-allow-popups');

    const apiRule = headerRules.find((r) => r.source === '/api/:path*');
    expect(
      apiRule?.headers.find((h) => h.key === 'X-Robots-Tag')?.value
    ).toBe('noindex, nofollow');
  });

  it('allows >20 sequential migration chunks within 5 minutes (60 / 300s limit) without false 429s', async () => {
    dbHandle = await createTestDb();
    const pro = await seedWorkspace(dbHandle.db, {
      email: 'large-backup@studio.test',
      name: 'Large Backup Studio',
      plan: 'pro',
    });
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValue(pro);

    // 25 sequential batchOnly chunks should all succeed (old 20/300s limit would fail at chunk #21)
    for (let i = 0; i < 25; i += 1) {
      const res = await MIGRATION_IMPORT_POST(
        new Request('http://localhost:3000/api/v1/migration/import', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: 'http://localhost:3000',
          },
          body: JSON.stringify({
            source: 'json_backup',
            chunkIndex: i,
            batchOnly: true,
            clients: [{ id: `bulk-c-${i}`, name: `Bulk Client ${i}` }],
          }),
        })
      );
      expect(res.status).toBe(200);
    }
  });

  it('preserves invoice paymentLink and profile defaultPaymentLink, brandAccentColor, and invoiceNumberPrefix during migration while rejecting unsafe URLs', async () => {
    dbHandle = await createTestDb();
    const pro = await seedWorkspace(dbHandle.db, {
      email: 'branding-migrate@studio.test',
      name: 'Brand Migrate Studio',
      plan: 'pro',
    });
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValue(pro);

    const res = await MIGRATION_IMPORT_POST(
      new Request('http://localhost:3000/api/v1/migration/import', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3000',
        },
        body: JSON.stringify({
          source: 'json_backup',
          chunkIndex: 0,
          businessProfile: {
            ...DEFAULT_BUSINESS_PROFILE,
            name: 'Emerald Brand Studio',
            defaultPaymentLink: 'https://pay.example.com/live_default_pay',
            brandAccentColor: '#047857',
            invoiceNumberPrefix: 'EBS-',
          },
          invoices: [
            {
              id: 'inv-paylink-1',
              invoiceNumber: 'EBS-0001',
              date: '2026-12-18',
              clientName: 'Paylink Client',
              paymentLink: 'https://pay.example.com/live_inv_0001',
              lineItems: [
                { description: 'Brand Kit', quantity: 1, unitType: 'flat', unitPrice: 1200 },
              ],
            },
          ],
        }),
      })
    );
    expect(res.status).toBe(200);

    const scoped = withOrgScope(pro.organization.id, dbHandle.db);
    const savedProfile = await scoped.getDefaultProfile();
    expect(savedProfile?.defaultPaymentLink).toBe('https://pay.example.com/live_default_pay');
    expect(savedProfile?.brandAccentColor).toBe('#047857');
    expect(savedProfile?.invoiceNumberPrefix).toBe('EBS-');

    const savedInvoices = await scoped.listInvoicesWithItems();
    expect(savedInvoices).toHaveLength(1);
    expect(savedInvoices[0].invoice.paymentLink).toBe('https://pay.example.com/live_inv_0001');

    // Attempt to overwrite profile defaultPaymentLink with unsafe javascript: URL -> stripped safely
    const badProfileRes = await MIGRATION_IMPORT_POST(
      new Request('http://localhost:3000/api/v1/migration/import', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3000',
        },
        body: JSON.stringify({
          source: 'json_backup',
          chunkIndex: 0,
          businessProfile: {
            ...DEFAULT_BUSINESS_PROFILE,
            name: 'Emerald Brand Studio',
            defaultPaymentLink: 'javascript:alert(1)',
          },
        }),
      })
    );
    expect(badProfileRes.status).toBe(200);
    const badProfileBody = (await badProfileRes.json()) as { warnings: string[] };
    expect(badProfileBody.warnings.some((w) => w.includes('defaultPaymentLink'))).toBe(true);
    const afterBadProfile = await scoped.getDefaultProfile();
    expect(afterBadProfile?.defaultPaymentLink).toBe('https://pay.example.com/live_default_pay');
  });
});
