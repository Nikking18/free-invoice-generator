import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route';
import { GET as GET_QUOTA } from './quota/route';
import * as renderMod from '../../../lib/pdf/render';
import { MemoryQuotaStore, setQuotaStore } from '../../../lib/server/quota';
import { createBlankInvoice } from '../../../lib/invoiceDefaults';
import { DEFAULT_BUSINESS_PROFILE } from '../../../lib/storage';
import { getEffectivePlan, getTrialInfo } from '../../../lib/entitlements';
import type { OrgContext } from '../../../lib/server/session';
import {
  setObjectStorageForTests,
  type ObjectStorage,
  type StoredObject,
} from '../../../lib/server/storage';
import {
  createTestDb,
  seedWorkspace,
  type TestDbHandle,
} from '../../../lib/__tests__/helpers/testDb';

let mockOrgCtx: OrgContext | null = null;

vi.mock('../../../lib/server/session', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/server/session')>(
    '../../../lib/server/session'
  );
  return {
    ...actual,
    getOptionalOrgContext: vi.fn(async (req: Request) => {
      if (mockOrgCtx !== null) return mockOrgCtx;
      return actual.getOptionalOrgContext(req);
    }),
  };
});

function request(
  ip: string,
  invoiceNumber: string,
  userAgent: string,
  extra: Record<string, unknown> = {},
  overrides: {
    templateStyle?: string;
    logoBase64?: string;
  } = {}
) {
  const baseInvoice = createBlankInvoice(DEFAULT_BUSINESS_PROFILE, invoiceNumber, {
    withSampleItem: true,
  });
  const invoice = {
    ...baseInvoice,
    clientName: 'Acme',
    ...(overrides.templateStyle ? { templateStyle: overrides.templateStyle } : {}),
  };
  const profile = {
    ...DEFAULT_BUSINESS_PROFILE,
    ...(overrides.logoBase64 !== undefined ? { logoBase64: overrides.logoBase64 } : {}),
  };
  const body = JSON.stringify({ invoice, profile, ...extra });
  return new Request('http://localhost/api/pdf', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'content-length': String(Buffer.byteLength(body)),
      origin: 'http://localhost',
      'x-vercel-forwarded-for': ip,
      'user-agent': userAgent,
    },
    body,
  });
}

describe('POST /api/pdf (guest)', () => {
  beforeEach(() => {
    mockOrgCtx = null;
    delete process.env.TURNSTILE_SECRET_KEY;
    setQuotaStore(new MemoryQuotaStore());
  });
  afterEach(() => {
    mockOrgCtx = null;
    setQuotaStore(null);
  });

  it('returns a PDF with quota headers', async () => {
    const res = await POST(request('198.51.100.1', 'INV-1', 'Chrome'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-disposition')).toContain('Invoice_INV-1.pdf');
    expect(res.headers.get('x-quota-remaining')).toBe('1');
    const bytes = Buffer.from(await res.arrayBuffer());
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('blocks the 3rd PDF even from a different browser on the same network', async () => {
    expect((await POST(request('198.51.100.2', 'INV-1', 'Chrome'))).status).toBe(200);
    expect((await POST(request('198.51.100.2', 'INV-2', 'Firefox'))).status).toBe(200);

    const third = await POST(request('198.51.100.2', 'INV-3', 'Edge (incognito)'));
    expect(third.status).toBe(429);
    const body = await third.json();
    expect(body.error).toBe('quota');
    expect(body.plan).toBe('guest');
    expect(body.quota.remaining).toBe(0);
    expect(body.quota.period).toBe('day');

    // A different network is unaffected
    expect((await POST(request('203.0.113.50', 'INV-3', 'Edge'))).status).toBe(200);
  });

  it('treats IPv6 devices on the same /64 network as one network', async () => {
    expect((await POST(request('2001:db8:aa:1::1', 'INV-1', 'Phone'))).status).toBe(200);
    expect((await POST(request('2001:db8:aa:1::beef', 'INV-2', 'Laptop'))).status).toBe(200);
    expect((await POST(request('2001:db8:aa:1:1234:5678:9abc:def0', 'INV-3', 'Tablet'))).status).toBe(429);
  });

  it('reports remaining credits without using one', async () => {
    await POST(request('198.51.100.3', 'INV-1', 'Chrome'));
    const res = await GET_QUOTA(
      new Request('http://localhost/api/pdf/quota', {
        headers: { 'x-vercel-forwarded-for': '198.51.100.3' },
      })
    );
    const data = await res.json();
    expect(data.authenticated).toBe(false);
    expect(data.plan).toBe('guest');
    expect(data.quota.remaining).toBe(1);
    expect(data.quota.limit).toBe(2);
    expect(data.quota.period).toBe('day');
  });

  it('rejects invalid invoices without using a credit', async () => {
    const bad = new Request('http://localhost/api/pdf', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost',
        'x-vercel-forwarded-for': '198.51.100.4',
      },
      body: JSON.stringify({ invoice: { invoiceNumber: '' }, profile: {} }),
    });
    expect((await POST(bad)).status).toBe(400);
    const res = await GET_QUOTA(
      new Request('http://localhost/api/pdf/quota', {
        headers: { 'x-vercel-forwarded-for': '198.51.100.4' },
      })
    );
    expect((await res.json()).quota.remaining).toBe(2);
  });

  it('requires a bot-check token once Turnstile is configured', async () => {
    process.env.TURNSTILE_SECRET_KEY = 'configured-secret';
    const res = await POST(request('198.51.100.5', 'INV-1', 'Bot'));
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('bot_check');
  });
});

describe('POST /api/pdf & GET /api/pdf/quota (signed-in plans)', () => {
  let handle: TestDbHandle;

  beforeEach(async () => {
    handle = await createTestDb();
    setQuotaStore(new MemoryQuotaStore());
    mockOrgCtx = null;
  });

  afterEach(async () => {
    mockOrgCtx = null;
    setQuotaStore(null);
    setObjectStorageForTests(null);
    vi.restoreAllMocks();
    await handle.close();
  });

  it('Free workspace: 10 PDFs/month, watermark-free, strips logo, falls back Modern/Bold to Classic, blocks 11th', async () => {
    mockOrgCtx = await seedWorkspace(handle.db, { plan: 'free' });
    const renderSpy = vi.spyOn(renderMod, 'renderInvoicePdf');

    // First export: watermark-free, strips injected logoBase64
    const first = await POST(
      request(
        '198.51.100.9',
        'INV-F1',
        'Chrome',
        {},
        { templateStyle: 'bold', logoBase64: 'data:image/png;base64,FAKECLIENTLOGO' }
      )
    );
    expect(first.status).toBe(200);
    expect(first.headers.get('x-plan')).toBe('free');
    expect(first.headers.get('x-quota-limit')).toBe('10');
    expect(first.headers.get('x-quota-remaining')).toBe('9');
    expect(first.headers.get('x-quota-period')).toBe('month');

    expect(renderSpy).toHaveBeenCalledTimes(1);
    const [, passedProfile, passedPolicy] = renderSpy.mock.calls[0];
    expect(passedProfile.logoBase64).toBe('');
    expect(passedPolicy).toEqual({ plan: 'free', watermark: false, logoOnExport: false });

    // Consume remaining 9 exports cleanly (fast stub for loop speed)
    renderSpy.mockResolvedValue(Buffer.from('%PDF-1.4\n'));
    for (let i = 2; i <= 10; i++) {
      const res = await POST(request('198.51.100.9', `INV-F${i}`, 'Chrome'));
      expect(res.status).toBe(200);
      expect(res.headers.get('x-quota-remaining')).toBe(String(10 - i));
    }

    // 11th blocked with 429
    const eleventh = await POST(request('198.51.100.9', 'INV-F11', 'Chrome'));
    expect(eleventh.status).toBe(429);
    const body = await eleventh.json();
    expect(body.error).toBe('quota');
    expect(body.plan).toBe('free');
    expect(body.quota).toMatchObject({ limit: 10, used: 10, remaining: 0, period: 'month' });

    // GET /api/pdf/quota reflects Free monthly state
    const qRes = await GET_QUOTA(new Request('http://localhost/api/pdf/quota'));
    const qBody = await qRes.json();
    expect(qBody).toMatchObject({
      authenticated: true,
      plan: 'free',
      quota: { limit: 10, used: 10, remaining: 0, period: 'month' },
    });
  });

  it('Pro Trial workspace: unlimited, loads sanitized cloud logo from ObjectStorage, unlocks Modern/Bold', async () => {
    const pngBuf = await sharp({
      create: { width: 80, height: 40, channels: 4, background: { r: 0, g: 120, b: 255, alpha: 1 } },
    })
      .png()
      .toBuffer();

    const logoKey = 'logos/org_trial/cloud.png';
    const memStorage: ObjectStorage = {
      provider: 'local-dev',
      put: async () => {},
      get: async (k): Promise<StoredObject | null> =>
        k === logoKey ? { body: pngBuf, contentType: 'image/png' } : null,
      delete: async () => {},
    };
    setObjectStorageForTests(memStorage);

    mockOrgCtx = await seedWorkspace(handle.db, {
      plan: 'pro',
      subscriptionStatus: 'trialing',
      trialEndsAt: new Date(Date.now() + 15 * 86_400_000),
      logoStorageKey: logoKey,
    });

    const renderSpy = vi.spyOn(renderMod, 'renderInvoicePdf');
    const res = await POST(
      request(
        '198.51.100.10',
        'INV-PRO-1',
        'Chrome',
        {},
        { templateStyle: 'modern', logoBase64: 'data:image/png;base64,UNTRUSTED' }
      )
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('x-plan')).toBe('pro');
    expect(res.headers.get('x-quota-limit')).toBeNull();

    const [, passedProfile, passedPolicy] = renderSpy.mock.calls[0];
    expect(passedProfile.logoBase64).toBe(
      `data:image/png;base64,${pngBuf.toString('base64')}`
    );
    expect(passedPolicy).toEqual({ plan: 'pro', watermark: false, logoOnExport: true });

    const qRes = await GET_QUOTA(new Request('http://localhost/api/pdf/quota'));
    const qBody = await qRes.json();
    expect(qBody.authenticated).toBe(true);
    expect(qBody.plan).toBe('pro');
    expect(qBody.trial.active).toBe(true);
    expect(qBody.quota).toBeNull();
  });

  it('Expired Pro Trial reverts to Free 10/mo, strips logo, and downgrades Modern/Bold', async () => {
    const expiredOrgCtx = await seedWorkspace(handle.db, {
      plan: 'pro',
      subscriptionStatus: 'trialing',
      trialEndsAt: new Date(Date.now() - 60_000),
      logoStorageKey: 'logos/org_expired/logo.png',
    });
    expect(getEffectivePlan(expiredOrgCtx.organization)).toBe('free');
    expect(getTrialInfo(expiredOrgCtx.organization).expired).toBe(true);
    mockOrgCtx = expiredOrgCtx;

    const renderSpy = vi
      .spyOn(renderMod, 'renderInvoicePdf')
      .mockResolvedValue(Buffer.from('%PDF-1.4\n'));

    const res = await POST(
      request(
        '198.51.100.11',
        'INV-EXP-1',
        'Chrome',
        {},
        { templateStyle: 'bold', logoBase64: 'data:image/png;base64,CLIENTLOGO' }
      )
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('x-plan')).toBe('free');
    expect(res.headers.get('x-quota-limit')).toBe('10');

    const [, passedProfile, passedPolicy] = renderSpy.mock.calls[0];
    expect(passedProfile.logoBase64).toBe('');
    expect(passedPolicy).toEqual({ plan: 'free', watermark: false, logoOnExport: false });
  });
});
