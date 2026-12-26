import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CALCULATOR_CURRENCIES,
  FEE_PRESETS,
  calculateFeeSavings,
  formatCalcCurrency,
} from '../feeCalculator';
import { metadata as calcMetadata } from '../../app/tools/payment-fee-calculator/page';
import { metadata as homeMetadata } from '../../app/page';
import { metadata as builderMetadata } from '../../app/builder/page';
import { metadata as pricingMetadata } from '../../app/pricing/page';
import { metadata as compareMetadata } from '../../app/compare/page';
import sitemap from '../../app/sitemap';
import { GET as LLMS_TXT_GET } from '../../app/llms.txt/route';
import { GET as LLMS_FULL_GET } from '../../app/llms-full.txt/route';

const REPO_ROOT = path.resolve(__dirname, '../..');
const FORBIDDEN_PATTERN =
  /trustpilot|invoice2go|bill\.com|bill operations|invoice simple|freshbooks|quickbooks|waveapps|zoho invoice|xero|stripe|\bBYO\b/i;

describe('PR #18: Fee-Leak Calculator, Viral PLG Footers & CTR Metadata', () => {
  it('computes accurate annual and 5-year fee leaks and safely clamps malformed inputs', () => {
    const res = calculateFeeSavings({
      annualRevenue: 60000,
      avgInvoiceAmount: 1500,
      percentRate: 3.5,
      flatFee: 0,
    });
    expect(res.invoicesPerYear).toBe(40);
    expect(res.feePerInvoice).toBe(52.5);
    expect(res.annualFeeLeak).toBe(2100);
    expect(res.fiveYearFeeLeak).toBe(10500);
    expect(res.freeInvoicePlatformFee).toBe(0);
    expect(res.proYearsCovered).toBe(21.9);
    expect(res.netAnnualSavingsVsPro).toBe(2004);

    const withFlat = calculateFeeSavings({
      annualRevenue: 100000,
      avgInvoiceAmount: 1000,
      percentRate: 2.9,
      flatFee: 0.3,
    });
    expect(withFlat.invoicesPerYear).toBe(100);
    expect(withFlat.annualFeeLeak).toBe(2930);

    const zero = calculateFeeSavings({
      annualRevenue: 0,
      avgInvoiceAmount: 0,
      percentRate: -5,
      flatFee: -1,
    });
    expect(zero.invoicesPerYear).toBe(0);
    expect(zero.annualFeeLeak).toBe(0);
    expect(zero.proYearsCovered).toBe(0);

    const usd = CALCULATOR_CURRENCIES.find((c) => c.code === 'USD')!;
    expect(formatCalcCurrency(2100, usd)).toBe('$2,100');
    expect(formatCalcCurrency(52.5, usd)).toBe('$52.50');
    expect(FEE_PRESETS).toHaveLength(4);
  });

  it('publishes SEO metadata within CTR limits across core pages', () => {
    const metaChecks = [
      { label: 'home', meta: homeMetadata },
      { label: 'builder', meta: builderMetadata },
      { label: 'pricing', meta: pricingMetadata },
      { label: 'compare', meta: compareMetadata },
      { label: 'fee-calc', meta: calcMetadata },
    ];
    for (const item of metaChecks) {
      const title = String(item.meta.title ?? '');
      const desc = String(item.meta.description ?? '');
      expect(title.length, `${item.label} title: ${title}`).toBeLessThanOrEqual(60);
      expect(desc.length, `${item.label} desc: ${desc}`).toBeLessThanOrEqual(160);
      expect(title.length, `${item.label} title non-empty`).toBeGreaterThan(20);
      expect(desc.length, `${item.label} desc non-empty`).toBeGreaterThan(80);
    }
    expect(calcMetadata.alternates?.canonical).toBe(
      'https://www.freeinvoice.live/tools/payment-fee-calculator'
    );
  });

  it('lists /tools/payment-fee-calculator in sitemap, llms.txt, and llms-full.txt', async () => {
    const urls = sitemap().map((e) => e.url);
    expect(urls).toContain('https://www.freeinvoice.live/tools/payment-fee-calculator');

    const llmsTxt = await LLMS_TXT_GET().text();
    expect(llmsTxt).toContain('/tools/payment-fee-calculator');

    const llmsFull = await LLMS_FULL_GET().text();
    expect(llmsFull).toContain('/tools/payment-fee-calculator');
  });

  it('contains zero competitor names, Stripe mentions, or BYO jargon in calculator files', () => {
    const files = [
      'lib/feeCalculator.ts',
      'components/PaymentFeeCalculator.tsx',
      'app/tools/payment-fee-calculator/page.tsx',
    ];
    for (const rel of files) {
      const src = readFileSync(path.join(REPO_ROOT, rel), 'utf8');
      expect(src, rel).not.toMatch(FORBIDDEN_PATTERN);
    }
  });

  it('includes subtle PLG viral footer attribution links on hosted invoice and client hub pages', () => {
    const pubInv = readFileSync(path.join(REPO_ROOT, 'app/i/[token]/page.tsx'), 'utf8');
    expect(pubInv).toContain('href="/builder?utm_source=public_invoice&utm_medium=plg"');
    expect(pubInv).toContain('Sent with Free Invoice — create clean 0%-fee invoices free →');

    const hub = readFileSync(path.join(REPO_ROOT, 'app/s/[token]/page.tsx'), 'utf8');
    expect(hub).toContain('href="/builder?utm_source=client_hub&utm_medium=plg"');
    expect(hub).toContain('Sent with Free Invoice — create clean 0%-fee invoices free →');
  });
});
