import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as GET_PROVIDERS } from '../../app/api/auth/providers/route';
import { GET as GET_DEV_MAGIC_LINK } from '../../app/api/auth/dev-magic-link/route';
import { GET as GET_WORKSPACE } from '../../app/api/v1/workspace/route';
import {
  DELETE as DELETE_PROFILE,
  GET as GET_PROFILE,
  PUT as PUT_PROFILE,
} from '../../app/api/v1/profile/route';
import {
  DELETE as DELETE_LOGO,
  GET as GET_LOGO,
  POST as POST_LOGO,
} from '../../app/api/v1/logo/route';
import {
  GET as LIST_CLIENTS,
  POST as CREATE_CLIENT,
} from '../../app/api/v1/clients/route';
import {
  DELETE as DELETE_CLIENT,
  GET as GET_CLIENT,
  PUT as UPDATE_CLIENT,
} from '../../app/api/v1/clients/[id]/route';
import {
  GET as LIST_ITEMS,
  POST as CREATE_ITEM,
} from '../../app/api/v1/items/route';
import {
  DELETE as DELETE_ITEM,
  GET as GET_ITEM,
  PUT as UPDATE_ITEM,
} from '../../app/api/v1/items/[id]/route';
import {
  GET as LIST_INVOICES,
  POST as CREATE_INVOICE,
} from '../../app/api/v1/invoices/route';
import { GET as NEXT_INVOICE_NUMBER } from '../../app/api/v1/invoices/next-number/route';
import {
  DELETE as DELETE_INVOICE,
  GET as GET_INVOICE,
  PATCH as PATCH_INVOICE,
  PUT as UPDATE_INVOICE,
} from '../../app/api/v1/invoices/[id]/route';
import { ensurePersonalWorkspace, getAuth } from '../auth';
import * as schema from '../server/db/schema';
import { getDevMagicLink, sendMagicLinkEmail } from '../server/email';
import type { OrgContext } from '../server/session';
import {
  LocalDevObjectStorage,
  setObjectStorageForTests,
} from '../server/storage';
import { DEFAULT_BUSINESS_PROFILE } from '../storage';
import { createTestDb, seedWorkspace, type TestDbHandle } from './helpers/testDb';

let activeCtx: OrgContext | null = null;

vi.mock('../server/session', async () => {
  const actual = await vi.importActual<typeof import('../server/session')>(
    '../server/session'
  );
  return {
    ...actual,
    getOptionalOrgContext: vi.fn(async () => activeCtx),
    requireOrgContext: vi.fn(async () => {
      if (!activeCtx) {
        const { ApiError } = await import('../server/http');
        throw new ApiError(401, 'unauthorized', 'Please sign in.');
      }
      return activeCtx;
    }),
  };
});

function jsonReq(url: string, method: string, body?: unknown): Request {
  return new Request(url, {
    method,
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost',
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe('orgScope multi-tenant isolation & REST API routes', () => {
  let handle: TestDbHandle;
  let tempStorageDir: string;

  beforeEach(async () => {
    handle = await createTestDb();
    tempStorageDir = await mkdtemp(path.join(os.tmpdir(), 'fig-orgscope-'));
    setObjectStorageForTests(new LocalDevObjectStorage(tempStorageDir));
    activeCtx = null;
  });

  afterEach(async () => {
    activeCtx = null;
    setObjectStorageForTests(null);
    await rm(tempStorageDir, { recursive: true, force: true });
    await handle.close();
  });

  it('strictly isolates Org A and Org B across profile, logo, clients, items, and invoices', async () => {
    const orgA = await seedWorkspace(handle.db, { email: 'a@example.com', name: 'Org A' });
    const orgB = await seedWorkspace(handle.db, { email: 'b@example.com', name: 'Org B' });

    // --- Org A creates profile, logo, client, item, invoice ---
    activeCtx = orgA;

    const putProfRes = await PUT_PROFILE(
      jsonReq('http://localhost/api/v1/profile', 'PUT', {
        name: 'Alpha Studio',
        ownerName: 'Alice',
        email: 'billing@alpha.test',
        defaultCurrency: 'USD',
        defaultCurrencySymbol: '$',
        defaultTaxRate: 8.25,
      })
    );
    expect(putProfRes.status).toBe(200);
    const putProfBody = await putProfRes.json();
    expect(putProfBody.profile.name).toBe('Alpha Studio');
    expect(putProfBody.profile.defaultTaxRate).toBe(8.25);

    // Upload real PNG logo for Org A
    const pngBytes = await sharp({
      create: { width: 120, height: 60, channels: 4, background: { r: 20, g: 30, b: 40, alpha: 1 } },
    })
      .png()
      .toBuffer();
    const logoUploadRes = await POST_LOGO(
      jsonReq('http://localhost/api/v1/logo', 'POST', {
        dataUrl: `data:image/png;base64,${pngBytes.toString('base64')}`,
      })
    );
    expect(logoUploadRes.status).toBe(200);
    const logoUploadBody = await logoUploadRes.json();
    expect(logoUploadBody.logoUrl).toMatch(/^\/api\/v1\/logo\?v=\d+$/);

    const logoGetRes = await GET_LOGO(new Request('http://localhost/api/v1/logo'));
    expect(logoGetRes.status).toBe(200);
    expect(logoGetRes.headers.get('content-type')).toBe('image/png');
    expect(logoGetRes.headers.get('cache-control')).toBe('private, max-age=3600');

    const createClientRes = await CREATE_CLIENT(
      jsonReq('http://localhost/api/v1/clients', 'POST', {
        name: 'Client Alpha',
        email: 'client@alpha.test',
        phone: '+1 (555) 123-4567',
      })
    );
    expect(createClientRes.status).toBe(201);
    const { client: clientA } = await createClientRes.json();

    const createItemRes = await CREATE_ITEM(
      jsonReq('http://localhost/api/v1/items', 'POST', {
        name: 'Web Dev',
        description: 'Frontend build',
        unitType: 'hour',
        defaultUnitPrice: 120,
        taxable: true,
      })
    );
    expect(createItemRes.status).toBe(201);
    const { item: itemA } = await createItemRes.json();

    const createInvRes = await CREATE_INVOICE(
      jsonReq('http://localhost/api/v1/invoices', 'POST', {
        invoiceNumber: 'INV-0001',
        date: '2026-05-01',
        dueDate: '2026-05-15',
        status: 'Sent',
        clientId: clientA.id,
        clientName: 'Client Alpha',
        clientAddress: '100 Main St',
        lineItems: [
          {
            description: 'Web Dev',
            quantity: 2,
            unitType: 'hour',
            unitPrice: 120,
            discount: 0,
            taxable: true,
          },
        ],
        invoiceDiscountType: 'flat',
        invoiceDiscountValue: 0,
        taxRate: 10,
        shippingFee: 0,
        amountPaid: 0,
      })
    );
    expect(createInvRes.status).toBe(201);
    const { invoice: invoiceA } = await createInvRes.json();
    expect(invoiceA.subtotal).toBe(240);
    expect(invoiceA.taxTotal).toBe(24);
    expect(invoiceA.grandTotal).toBe(264);
    expect(invoiceA.publicToken).toBeTruthy();

    const nextNumA = await (
      await NEXT_INVOICE_NUMBER(new Request('http://localhost/api/v1/invoices/next-number'))
    ).json();
    expect(nextNumA.invoiceNumber).toBe('INV-0002');

    // Workspace summary for Org A
    const wsRes = await GET_WORKSPACE(new Request('http://localhost/api/v1/workspace'));
    expect(wsRes.status).toBe(200);
    const wsBody = await wsRes.json();
    expect(wsBody.counts).toEqual({ invoices: 1, clients: 1, items: 1 });
    expect(wsBody.cloudLimits).toEqual({ maxInvoices: 25, maxClients: 5, maxItems: 10 });
    expect(wsBody.pdfQuota).toMatchObject({ limit: 10, used: 0, remaining: 10, period: 'month' });

    // --- Switch to Org B: verify complete isolation ---
    activeCtx = orgB;

    expect((await (await LIST_CLIENTS(new Request('http://localhost/api/v1/clients'))).json()).clients).toEqual([]);
    expect((await (await LIST_ITEMS(new Request('http://localhost/api/v1/items'))).json()).items).toEqual([]);
    expect((await (await LIST_INVOICES(new Request('http://localhost/api/v1/invoices'))).json()).invoices).toEqual([]);
    expect((await GET_LOGO(new Request('http://localhost/api/v1/logo'))).status).toBe(404);

    // Direct UUID access by Org B to Org A's resources MUST return 404 and modify 0 rows
    const paramsClient = { params: Promise.resolve({ id: clientA.id }) };
    expect((await GET_CLIENT(new Request('http://localhost/api/v1/clients/' + clientA.id), paramsClient)).status).toBe(404);
    expect((await UPDATE_CLIENT(jsonReq('http://localhost/api/v1/clients/' + clientA.id, 'PUT', { name: 'Hacked' }), paramsClient)).status).toBe(404);
    expect((await DELETE_CLIENT(jsonReq('http://localhost/api/v1/clients/' + clientA.id, 'DELETE'), paramsClient)).status).toBe(404);

    const paramsItem = { params: Promise.resolve({ id: itemA.id }) };
    expect((await GET_ITEM(new Request('http://localhost/api/v1/items/' + itemA.id), paramsItem)).status).toBe(404);
    expect((await UPDATE_ITEM(jsonReq('http://localhost/api/v1/items/' + itemA.id, 'PUT', { name: 'Hacked', defaultUnitPrice: 1 }), paramsItem)).status).toBe(404);
    expect((await DELETE_ITEM(jsonReq('http://localhost/api/v1/items/' + itemA.id, 'DELETE'), paramsItem)).status).toBe(404);

    const paramsInv = { params: Promise.resolve({ id: invoiceA.id }) };
    expect((await GET_INVOICE(new Request('http://localhost/api/v1/invoices/' + invoiceA.id), paramsInv)).status).toBe(404);
    expect((await PATCH_INVOICE(jsonReq('http://localhost/api/v1/invoices/' + invoiceA.id, 'PATCH', { status: 'Paid' }), paramsInv)).status).toBe(404);
    expect(
      (
        await UPDATE_INVOICE(
          jsonReq('http://localhost/api/v1/invoices/' + invoiceA.id, 'PUT', {
            invoiceNumber: 'INV-9999',
            date: '2026-05-01',
            lineItems: [],
          }),
          paramsInv
        )
      ).status
    ).toBe(404);
    expect((await DELETE_INVOICE(jsonReq('http://localhost/api/v1/invoices/' + invoiceA.id, 'DELETE'), paramsInv)).status).toBe(404);

    // Cross-tenant FK injection: Org B attempting POST /api/v1/invoices with Org A's clientId -> 400
    const crossFkRes = await CREATE_INVOICE(
      jsonReq('http://localhost/api/v1/invoices', 'POST', {
        invoiceNumber: 'INV-0001',
        date: '2026-05-01',
        clientId: clientA.id,
        clientName: 'Stolen Client',
        lineItems: [],
      })
    );
    expect(crossFkRes.status).toBe(400);
    const crossFkBody = await crossFkRes.json();
    expect(crossFkBody.error).toBe('validation_error');

    // Switch back to Org A: confirm nothing was mutated and DELETE /api/v1/profile resets cleanly
    activeCtx = orgA;
    const stillThere = await (await GET_CLIENT(new Request('http://localhost/api/v1/clients/' + clientA.id), paramsClient)).json();
    expect(stillThere.client.name).toBe('Client Alpha');

    const resetProfRes = await DELETE_PROFILE(jsonReq('http://localhost/api/v1/profile', 'DELETE'));
    expect(resetProfRes.status).toBe(200);
    const resetProfBody = await resetProfRes.json();
    expect(resetProfBody.profile.name).toBe(DEFAULT_BUSINESS_PROFILE.name);
    expect(resetProfBody.profile.logoUrl).toBeNull();
    expect((await GET_LOGO(new Request('http://localhost/api/v1/logo'))).status).toBe(404);

    const delLogoRes = await DELETE_LOGO(jsonReq('http://localhost/api/v1/logo', 'DELETE'));
    expect(delLogoRes.status).toBe(200);
    expect(await delLogoRes.json()).toEqual({ ok: true });
  });

  it('provisions a personal workspace idempotently and enforces auth helper route gates', async () => {
    const [u] = await handle.db
      .insert(schema.user)
      .values({ id: 'usr_fresh', name: 'Sam', email: 'sam@example.com' })
      .returning();

    const firstOrgId = await ensurePersonalWorkspace(u);
    const secondOrgId = await ensurePersonalWorkspace(u);
    expect(secondOrgId).toBe(firstOrgId);

    // Auth provider discovery + dev magic link gating
    const prevResend = process.env.RESEND_API_KEY;
    delete process.env.RESEND_API_KEY;
    try {
      const provRes = await GET_PROVIDERS();
      expect(provRes.status).toBe(200);
      const provBody = await provRes.json();
      expect(provBody.devMagicLink).toBe(true);

      await sendMagicLinkEmail({
        email: 'devuser@example.com',
        url: 'http://localhost:3000/api/auth/magic-link/verify?token=abc',
      });
      const linkRes = await GET_DEV_MAGIC_LINK(
        new Request('http://localhost/api/auth/dev-magic-link?email=devuser@example.com')
      );
      expect(linkRes.status).toBe(200);
      const linkBody = await linkRes.json();
      expect(linkBody.url).toContain('token=abc');

      // When RESEND_API_KEY is configured, dev-magic-link strictly returns 404
      process.env.RESEND_API_KEY = 're_test_key';
      const gatedRes = await GET_DEV_MAGIC_LINK(
        new Request('http://localhost/api/auth/dev-magic-link?email=devuser@example.com')
      );
      expect(gatedRes.status).toBe(404);
    } finally {
      if (prevResend !== undefined) process.env.RESEND_API_KEY = prevResend;
      else delete process.env.RESEND_API_KEY;
    }

    // Unauthenticated GET /api/v1/profile returns 401
    activeCtx = null;
    const unauth = await GET_PROFILE(new Request('http://localhost/api/v1/profile'));
    expect(unauth.status).toBe(401);
    expect((await unauth.json()).error).toBe('unauthorized');
  });

  it('completes real Better Auth magic-link sign-in + auto-workspace provisioning against PGlite', async () => {
    const prevResend = process.env.RESEND_API_KEY;
    const prevTurnstile = process.env.TURNSTILE_SECRET_KEY;
    delete process.env.RESEND_API_KEY;
    delete process.env.TURNSTILE_SECRET_KEY;

    try {
      const auth = getAuth();
      const email = 'magic-e2e@example.com';

      const signInRes = await auth.handler(
        new Request('http://localhost:3000/api/auth/sign-in/magic-link', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: 'http://localhost:3000',
          },
          body: JSON.stringify({ email, callbackURL: '/' }),
        })
      );
      expect(signInRes.status).toBe(200);

      const devLink = getDevMagicLink(email);
      expect(devLink).not.toBeNull();
      expect(devLink!.url).toContain('/api/auth/magic-link/verify');

      const verifyRes = await auth.handler(
        new Request(devLink!.url, {
          method: 'GET',
          headers: { origin: 'http://localhost:3000' },
        })
      );
      // Better Auth redirects (302) and sets fig.session_token cookie
      expect([200, 302]).toContain(verifyRes.status);
      const setCookies = verifyRes.headers.getSetCookie();
      const sessionCookie = setCookies.find((c) => c.includes('fig.session_token='));
      expect(sessionCookie).toBeTruthy();

      const cookieHeader = sessionCookie!.split(';')[0];
      const actualSession = await vi.importActual<typeof import('../server/session')>(
        '../server/session'
      );
      const resolvedCtx = await actualSession.getOptionalOrgContext(
        new Request('http://localhost:3000/api/v1/workspace', {
          headers: { cookie: cookieHeader },
        })
      );

      expect(resolvedCtx).not.toBeNull();
      expect(resolvedCtx!.user.email).toBe(email);
      expect(resolvedCtx!.role).toBe('owner');
      expect(resolvedCtx!.effectivePlan).toBe('free');
      expect(resolvedCtx!.organization.type).toBe('personal');

      const profile = await resolvedCtx!.scoped.getDefaultProfile();
      expect(profile).not.toBeNull();
      expect(profile!.email).toBe(email);
    } finally {
      if (prevResend !== undefined) process.env.RESEND_API_KEY = prevResend;
      else delete process.env.RESEND_API_KEY;
      if (prevTurnstile !== undefined) process.env.TURNSTILE_SECRET_KEY = prevTurnstile;
      else delete process.env.TURNSTILE_SECRET_KEY;
    }
  });
});
