import { describe, expect, it } from 'vitest';
import { inflateSync } from 'node:zlib';
import { renderInvoicePdf, policyFor } from '../pdf/render';
import { createBlankInvoice } from '../invoiceDefaults';
import { DEFAULT_BUSINESS_PROFILE } from '../storage';
import { ALL_TEMPLATE_STYLES, type Invoice } from '../types';
import { RenderRequestSchema, safeFileName } from '../server/renderRequest';

// 1x1 transparent PNG
const PNG_DATA_URI =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

function sampleInvoice(over: Partial<Invoice> = {}): Invoice {
  const base = createBlankInvoice(
    { ...DEFAULT_BUSINESS_PROFILE, defaultCurrency: 'INR', defaultCurrencySymbol: '₹' },
    'INV-0042',
    { withSampleItem: true, now: new Date(2026, 11, 17) }
  );
  return {
    ...base,
    clientName: 'Sarah Jenkins',
    projectTitle: 'Website Redesign Q3',
    lineItems: [
      { id: 'a', description: 'Design work', quantity: 3, unitType: 'hour', unitPrice: 1500, discount: 500, taxable: true },
      { id: 'b', description: 'Hosting', quantity: 1, unitType: 'flat', unitPrice: 999, discount: 0, taxable: false },
    ],
    ...over,
  };
}

/** Decompress all FlateDecode content streams so we can search the page text. */
function pdfText(buf: Buffer): string {
  const raw = buf.toString('latin1');
  let out = raw;
  const re = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    try {
      out += inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1');
    } catch {
      /* not compressed */
    }
  }
  return out;
}

const profileWithLogo = { ...DEFAULT_BUSINESS_PROFILE, logoBase64: PNG_DATA_URI };

describe('server PDF rendering', () => {
  it.each(ALL_TEMPLATE_STYLES)('renders a valid PDF with the %s template', async (style) => {
    const pdf = await renderInvoicePdf(sampleInvoice({ templateStyle: style }), DEFAULT_BUSINESS_PROFILE, policyFor('pro'));
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(2_000);
    expect(pdf.length).toBeLessThan(400_000); // vector output, far smaller than the old raster PDFs
  });

  it('guest PDFs carry the watermark and never include the logo', async () => {
    const pdf = await renderInvoicePdf(sampleInvoice(), profileWithLogo, policyFor('guest'));
    const text = pdfText(pdf);
    expect(text).toMatch(/\/Subtype\s*\/Link/); // clickable watermark footer link
    expect(text).toContain('freeinvoice.live');
    expect(text).not.toMatch(/\/Subtype\s*\/Image/);
  });

  it('Pro PDFs include the logo and no watermark link', async () => {
    const pdf = await renderInvoicePdf(sampleInvoice(), profileWithLogo, policyFor('pro'));
    const text = pdfText(pdf);
    expect(text).toMatch(/\/Subtype\s*\/Image/);
    expect(text).not.toMatch(/\/Subtype\s*\/Link/);
  });

  it('free-account PDFs have no watermark and no logo', async () => {
    const pdf = await renderInvoicePdf(sampleInvoice(), profileWithLogo, policyFor('free'));
    const text = pdfText(pdf);
    expect(text).not.toMatch(/\/Subtype\s*\/Image/);
    expect(text).not.toMatch(/\/Subtype\s*\/Link/);
  });

  it('embeds the Noto font so ₹ can be drawn', async () => {
    const pdf = await renderInvoicePdf(sampleInvoice(), DEFAULT_BUSINESS_PROFILE, policyFor('guest'));
    expect(pdf.toString('latin1')).toMatch(/NotoSans/);
  });

  it.each(['SEK', 'DKK', 'NOK'] as const)('renders a valid PDF in %s using kr', async (currencyCode) => {
    const pdf = await renderInvoicePdf(
      sampleInvoice({ currencyCode, currencySymbol: 'kr' }),
      { ...DEFAULT_BUSINESS_PROFILE, defaultCurrency: currencyCode, defaultCurrencySymbol: 'kr' },
      policyFor('free')
    );
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(2_000);
    expect(pdf.toString('latin1')).toMatch(/NotoSans/);
  });
});

describe('render request validation', () => {
  it('accepts a normal invoice', () => {
    const r = RenderRequestSchema.safeParse({ invoice: sampleInvoice(), profile: DEFAULT_BUSINESS_PROFILE });
    expect(r.success).toBe(true);
  });

  it('rejects more than 100 line items', () => {
    const many = Array.from({ length: 101 }, (_, i) => ({ ...sampleInvoice().lineItems[0], id: String(i) }));
    const r = RenderRequestSchema.safeParse({ invoice: sampleInvoice({ lineItems: many }), profile: DEFAULT_BUSINESS_PROFILE });
    expect(r.success).toBe(false);
  });

  it('rejects negative amounts and unknown templates', () => {
    const bad = sampleInvoice();
    bad.lineItems[0].unitPrice = -5;
    expect(RenderRequestSchema.safeParse({ invoice: bad, profile: DEFAULT_BUSINESS_PROFILE }).success).toBe(false);
    const badStyle = { ...sampleInvoice(), templateStyle: 'hacker' };
    expect(RenderRequestSchema.safeParse({ invoice: badStyle, profile: DEFAULT_BUSINESS_PROFILE }).success).toBe(false);
  });

  it('builds safe download filenames', () => {
    expect(safeFileName('INV-0001')).toBe('Invoice_INV-0001.pdf');
    expect(safeFileName('../../etc/"passwd"')).toBe('Invoice_.._.._etc_passwd.pdf');
    expect(safeFileName('')).toBe('Invoice_Draft.pdf');
  });
});
