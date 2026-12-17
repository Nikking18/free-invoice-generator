import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { POST } from './route';
import { GET as GET_QUOTA } from './quota/route';
import { MemoryQuotaStore, setQuotaStore } from '../../../lib/server/quota';
import { createBlankInvoice } from '../../../lib/invoiceDefaults';
import { DEFAULT_BUSINESS_PROFILE } from '../../../lib/storage';

function request(ip: string, invoiceNumber: string, userAgent: string, extra: Record<string, unknown> = {}) {
  const invoice = { ...createBlankInvoice(DEFAULT_BUSINESS_PROFILE, invoiceNumber, { withSampleItem: true }), clientName: 'Acme' };
  const body = JSON.stringify({ invoice, profile: DEFAULT_BUSINESS_PROFILE, ...extra });
  return new Request('http://localhost/api/pdf', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'content-length': String(Buffer.byteLength(body)),
      'x-vercel-forwarded-for': ip,
      'user-agent': userAgent,
    },
    body,
  });
}

describe('POST /api/pdf (guest)', () => {
  beforeEach(() => {
    delete process.env.TURNSTILE_SECRET_KEY;
    setQuotaStore(new MemoryQuotaStore());
  });
  afterEach(() => setQuotaStore(null));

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
    expect(body.quota.remaining).toBe(0);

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
    const res = await GET_QUOTA(new Request('http://localhost/api/pdf/quota', { headers: { 'x-vercel-forwarded-for': '198.51.100.3' } }));
    const data = await res.json();
    expect(data.quota.remaining).toBe(1);
    expect(data.quota.limit).toBe(2);
  });

  it('rejects invalid invoices without using a credit', async () => {
    const bad = new Request('http://localhost/api/pdf', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-vercel-forwarded-for': '198.51.100.4' },
      body: JSON.stringify({ invoice: { invoiceNumber: '' }, profile: {} }),
    });
    expect((await POST(bad)).status).toBe(400);
    const res = await GET_QUOTA(new Request('http://localhost/api/pdf/quota', { headers: { 'x-vercel-forwarded-for': '198.51.100.4' } }));
    expect((await res.json()).quota.remaining).toBe(2);
  });

  it('requires a bot-check token once Turnstile is configured', async () => {
    process.env.TURNSTILE_SECRET_KEY = 'configured-secret';
    const res = await POST(request('198.51.100.5', 'INV-1', 'Bot'));
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('bot_check');
  });
});
