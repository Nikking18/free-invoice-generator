import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  COMPARISON_GUIDES,
  COMPARISONS_LAST_MODIFIED_ISO,
  MARKET_ALTERNATIVES_TABLE,
  getComparisonGuideBySlug,
} from '../comparisons';
import sitemap from '../../app/sitemap';
import { generateMetadata, generateStaticParams } from '../../app/compare/[slug]/page';

const REPO_ROOT = path.resolve(__dirname, '../..');

function serialize(value: unknown): string {
  return JSON.stringify(value);
}

describe('T-R1b-06: /compare/bill-com-alternative & /compare/invoice2go-alternative', () => {
  const billSlug = 'bill-com-alternative';
  const invoice2goSlug = 'invoice2go-alternative';

  it('registers both guides in COMPARISON_GUIDES, lookup helper, and MARKET_ALTERNATIVES_TABLE', () => {
    const bill = getComparisonGuideBySlug(billSlug);
    const invoice2go = getComparisonGuideBySlug(invoice2goSlug);

    expect(bill).toBeDefined();
    expect(invoice2go).toBeDefined();
    expect(COMPARISON_GUIDES.map((g) => g.slug)).toContain(billSlug);
    expect(COMPARISON_GUIDES.map((g) => g.slug)).toContain(invoice2goSlug);

    const billRow = MARKET_ALTERNATIVES_TABLE.find((row) => row.id === 'bill');
    const invoice2goRow = MARKET_ALTERNATIVES_TABLE.find((row) => row.id === 'invoice2go');
    expect(billRow?.slug).toBe(billSlug);
    expect(invoice2goRow?.slug).toBe(invoice2goSlug);
  });

  it('exposes both routes and updated /alternatives lastmod in sitemap and static params', async () => {
    expect(COMPARISONS_LAST_MODIFIED_ISO).toBe('2026-12-23');

    const staticParams = await generateStaticParams();
    expect(staticParams).toContainEqual({ slug: billSlug });
    expect(staticParams).toContainEqual({ slug: invoice2goSlug });

    const entries = sitemap();
    const byUrl = new Map(entries.map((entry) => [entry.url, entry]));

    expect(byUrl.get(`https://www.freeinvoice.live/compare/${billSlug}`)?.lastModified).toEqual(
      new Date('2026-12-23T00:00:00.000Z'),
    );
    expect(
      byUrl.get(`https://www.freeinvoice.live/compare/${invoice2goSlug}`)?.lastModified,
    ).toEqual(new Date('2026-12-23T00:00:00.000Z'));
    expect(byUrl.get('https://www.freeinvoice.live/alternatives')?.lastModified).toEqual(
      new Date('2026-12-23T00:00:00.000Z'),
    );

    const billMeta = await generateMetadata({ params: Promise.resolve({ slug: billSlug }) });
    const invMeta = await generateMetadata({ params: Promise.resolve({ slug: invoice2goSlug }) });
    expect(billMeta.alternates?.canonical).toBe(
      `https://www.freeinvoice.live/compare/${billSlug}`,
    );
    expect(invMeta.alternates?.canonical).toBe(
      `https://www.freeinvoice.live/compare/${invoice2goSlug}`,
    );
    expect((billMeta.openGraph as { modifiedTime?: string } | undefined)?.modifiedTime).toBe(
      '2026-12-23T00:00:00.000Z',
    );
    expect((invMeta.openGraph as { modifiedTime?: string } | undefined)?.modifiedTime).toBe(
      '2026-12-23T00:00:00.000Z',
    );
  });

  it('includes explicit plain-text non-affiliation disclaimers and zero Trustpilot claims', () => {
    for (const slug of [billSlug, invoice2goSlug]) {
      const guide = getComparisonGuideBySlug(slug)!;
      const text = serialize(guide);

      expect(guide.nonAffiliationNote).toMatch(/not affiliated with, endorsed by, or sponsored by/i);
      expect(guide.nonAffiliationNote).toContain('BILL Operations, LLC');
      expect(guide.nonAffiliationNote).toContain('Invoice2go, LLC');
      expect(guide.nonAffiliationNote).toMatch(/trademarks belong to their respective owners/i);

      expect(text).not.toMatch(/trustpilot/i);
      expect(text).not.toMatch(/<img|bill[-_]?logo|invoice2go[-_]?logo|\.svg|\.png/i);
    }

    for (const id of ['bill', 'invoice2go']) {
      const row = MARKET_ALTERNATIVES_TABLE.find((r) => r.id === id)!;
      expect(serialize(row)).not.toMatch(/trustpilot/i);
    }
  });

  it('uses clean dated, sourced BILL pricing and transaction fee facts without draft-checker footers', () => {
    const bill = getComparisonGuideBySlug(billSlug)!;
    const text = serialize(bill);

    expect(bill.lastUpdated).toBe('December 23, 2026');
    expect(bill.lastUpdatedIso).toBe('2026-12-23');
    expect(bill.priceCheckedDate).toBe('December 2026');
    expect(bill.sources?.map((s) => s.url)).toContain(
      'https://www.bill.com/product/pricing#business',
    );
    expect(text).not.toContain('accessed 2026-12-23');
    expect(text).not.toContain('©2026 BILL Operations, LLC');

    for (const required of [
      'https://www.bill.com/product/pricing#business',
      '$49/user/month',
      '$65/user/month',
      '$89/user/month',
      'Essentials',
      'Team',
      'Corporate',
      'Enterprise',
      'W-9 Agent',
      'Procurement',
      'BILL Spend & Expense',
      '$1,000–$5M',
      '$0.59',
      '$1.99',
      '$19.99 USD',
      '2.9%',
      '1.0%',
      '$9.99',
      '$150',
      'Virtual Card',
      'free trial',
    ]) {
      expect(text).toContain(required);
    }

    expect(text).toMatch(/no free AP\/AR tier/i);
    expect(text).toMatch(/length not specified/i);
  });

  it('uses clean dated, sourced Invoice2go pricing, ownership & expiry facts without draft-checker footers', () => {
    const inv = getComparisonGuideBySlug(invoice2goSlug)!;
    const text = serialize(inv);

    expect(inv.lastUpdated).toBe('December 23, 2026');
    expect(inv.lastUpdatedIso).toBe('2026-12-23');
    expect(inv.priceCheckedDate).toBe('December 2026');
    const sourceUrls = inv.sources?.map((s) => s.url) ?? [];
    expect(sourceUrls).toContain('https://invoice.2go.com/pricing/');
    expect(sourceUrls).toContain('https://invoice.2go.com/about/');
    expect(text).not.toContain('accessed 2026-12-23');
    expect(text).not.toContain('Copyright © 2023');
    expect(text).not.toContain('308-redirects');
    expect(text).not.toContain('returns 404');

    for (const required of [
      'https://invoice.2go.com/pricing/',
      'https://invoice.2go.com/about/',
      'from BILL',
      '$79.99/yr',
      '30 invoices/yr',
      '$7.99/mo',
      '2 invoices/mo',
      '3.5%',
      '$119.99/yr',
      '100 invoices/yr',
      '$11.99/mo',
      '5 invoices/mo',
      '3.0%',
      '$449.99/yr',
      '$44.99/mo',
      '2.9%',
      '30-day free trial',
      'credit card required up front',
      '30-day money-back guarantee',
      'read-only list view',
    ]) {
      expect(text).toContain(required);
    }

    expect(text).toMatch(/no permanent free plan/i);
    expect(text).toMatch(/individual documents cannot be viewed or edited until renewed/i);
  });

  it('keeps Free Invoice R1b claims honest and includes strong competitor-wins & limits sections', () => {
    for (const slug of [billSlug, invoice2goSlug]) {
      const guide = getComparisonGuideBySlug(slug)!;
      const text = serialize(guide);

      expect(guide.chooseCompetitorWhen.length).toBeGreaterThanOrEqual(3);
      expect(guide.honestLimitsOfFreeInvoice.length).toBeGreaterThanOrEqual(4);
      expect(guide.faqs.length).toBeGreaterThanOrEqual(3);

      expect(text).toContain('Guest Mode');
      expect(text).toMatch(/2 watermarked PDFs\/day/i);
      expect(text).toMatch(/10 (?:clean|watermark-free) PDFs\/mo/i);
      expect(text).toContain('$10/mo');
      expect(text).toContain('$96/yr');
      expect(text).toContain('$19.99/mo');
      expect(text).toMatch(/3 paid seats/i);
      expect(text).toMatch(/Accountant/i);
      expect(text).toMatch(/Approver/i);
      expect(text).toContain('0%');

      const limitsText = guide.honestLimitsOfFreeInvoice.join(' ');
      expect(limitsText).toMatch(/AP|accounts payable|vendor bills/i);
      expect(limitsText).toMatch(/OCR/i);
      expect(limitsText).toMatch(/card processing/i);
      expect(limitsText).toMatch(/double-entry/i);
      expect(limitsText).toMatch(/payroll/i);
      expect(limitsText).toMatch(/native.*mobile app|iOS\/Android/i);
    }
  });

  it('renders non-affiliation note and clickable external sources safely without competitor logos', () => {
    const pageSource = readFileSync(path.join(REPO_ROOT, 'app/compare/[slug]/page.tsx'), 'utf8');
    expect(pageSource).toContain('guide.nonAffiliationNote');
    expect(pageSource).toContain('guide.sources');
    expect(pageSource).toContain('rel="noopener noreferrer"');
    expect(pageSource).not.toMatch(/<img|bill[-_]?logo|invoice2go[-_]?logo/i);
  });
});
