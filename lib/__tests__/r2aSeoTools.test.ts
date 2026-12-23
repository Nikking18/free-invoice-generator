import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import nextConfig from '../../next.config';
import { COMPARISON_GUIDES } from '../comparisons';
import {
  TOOL_PRESETS,
  TOOL_PRESETS_LAST_MODIFIED_ISO,
  getToolPresetBySlug,
} from '../toolPresets';
import { safeJsonLd } from '../safeJsonLd';
import sitemap from '../../app/sitemap';
import { generateMetadata, generateStaticParams } from '../../app/tools/[slug]/page';

const REPO_ROOT = path.resolve(__dirname, '../..');

const EXPECTED_SLUGS = [
  'invoice-generator-construction',
  'invoice-generator-freelancer',
  'invoice-generator-consultant',
  'invoice-generator-auto-repair',
  'receipt-generator',
  'purchase-order-generator',
] as const;

const COMPETITOR_PATTERN =
  /trustpilot|invoice2go|bill\.com|bill operations|invoice simple|freshbooks|quickbooks|waveapps|zoho invoice|xero|<img|logo\.svg|logo\.png/i;

describe('R2a Track 4: /tools & /tools/[slug] free interactive SEO generators', () => {
  it('defines all 6 required original presets with complete metadata and sample lines', () => {
    expect(TOOL_PRESETS).toHaveLength(6);
    expect(TOOL_PRESETS_LAST_MODIFIED_ISO).toBe('2026-12-23');
    expect(TOOL_PRESETS.map((p) => p.slug)).toEqual([...EXPECTED_SLUGS]);

    for (const slug of EXPECTED_SLUGS) {
      const preset = getToolPresetBySlug(slug);
      expect(preset).toBeDefined();
      expect(preset?.lastUpdatedIso).toBe('2026-12-23');
      expect(preset?.title.length).toBeGreaterThan(8);
      expect(preset?.metaTitle.length).toBeGreaterThan(15);
      expect(preset?.metaDescription.length).toBeGreaterThan(60);
      expect(preset?.h1.length).toBeGreaterThan(10);
      expect(preset?.directAnswer.length).toBeGreaterThan(40);
      expect(preset?.documentLabel.length).toBeGreaterThan(3);
      expect(preset?.numberPrefix.length).toBeGreaterThan(1);
      expect(preset?.defaultCurrency).toBe('USD');
      expect(preset?.defaultNotes.length).toBeGreaterThan(10);
      expect(preset?.defaultTerms.length).toBeGreaterThan(10);
      expect(preset?.sampleLines.length).toBeGreaterThanOrEqual(2);
      for (const line of preset?.sampleLines ?? []) {
        expect(line.description.length).toBeGreaterThan(3);
        expect(line.quantity).toBeGreaterThan(0);
        expect(line.rate).toBeGreaterThan(0);
      }
      expect(preset?.tips.length).toBeGreaterThanOrEqual(3);
      expect(preset?.faqs.length).toBeGreaterThanOrEqual(3);
    }

    expect(getToolPresetBySlug('non-existent-tool')).toBeUndefined();
  });

  it('exposes all 6 static params and accurate canonical/OG metadata', async () => {
    const params = await generateStaticParams();
    expect(params).toEqual(EXPECTED_SLUGS.map((slug) => ({ slug })));

    for (const slug of EXPECTED_SLUGS) {
      const preset = getToolPresetBySlug(slug)!;
      const meta = await generateMetadata({ params: Promise.resolve({ slug }) });
      expect(meta.title).toBe(preset.metaTitle);
      expect(meta.description).toBe(preset.metaDescription);
      expect(meta.alternates?.canonical).toBe(`https://www.freeinvoice.live/tools/${slug}`);
      expect(meta.openGraph?.url).toBe(`https://www.freeinvoice.live/tools/${slug}`);
    }

    const missingMeta = await generateMetadata({
      params: Promise.resolve({ slug: 'missing-preset' }),
    });
    expect(String(missingMeta.title)).toMatch(/not found/i);
  });

  it('includes /tools and all 6 /tools/[slug] URLs in sitemap with priority 0.85', () => {
    const entries = sitemap();
    const byUrl = new Map(entries.map((entry) => [entry.url, entry]));

    const hub = byUrl.get('https://www.freeinvoice.live/tools');
    expect(hub).toBeDefined();
    expect(hub?.priority).toBe(0.85);
    expect(hub?.lastModified).toEqual(new Date('2026-12-23T00:00:00.000Z'));

    for (const slug of EXPECTED_SLUGS) {
      const entry = byUrl.get(`https://www.freeinvoice.live/tools/${slug}`);
      expect(entry).toBeDefined();
      expect(entry?.priority).toBe(0.85);
      expect(entry?.lastModified).toEqual(new Date('2026-12-23T00:00:00.000Z'));
    }
  });

  it('contains zero competitor names, logos, or Trustpilot references across all Track 4 files', () => {
    expect(JSON.stringify(TOOL_PRESETS)).not.toMatch(COMPETITOR_PATTERN);

    const files = [
      'lib/toolPresets.ts',
      'components/ToolPresetGenerator.tsx',
      'app/tools/page.tsx',
      'app/tools/[slug]/page.tsx',
    ];
    for (const relPath of files) {
      const source = readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
      expect(source, relPath).not.toMatch(COMPETITOR_PATTERN);
    }
  });

  it('implements pure client-side zero-signup generator with WCAG labels, aria-live total, print PDF & safeJsonLd', () => {
    const generatorSrc = readFileSync(
      path.join(REPO_ROOT, 'components/ToolPresetGenerator.tsx'),
      'utf8',
    );
    expect(generatorSrc).toContain("'use client'");
    expect(generatorSrc).toContain('window.print()');
    expect(generatorSrc).toContain('aria-live="polite"');
    expect(generatorSrc).toMatch(/Open Full Invoice Builder \(Save, Email (?:&|&amp;) WhatsApp\)/);
    expect(generatorSrc).toContain('htmlFor=');
    expect(generatorSrc).toContain('id="printable-invoice"');
    expect(generatorSrc).not.toMatch(/\bfetch\s*\(|localStorage|sessionStorage|watermark/i);

    const hubSrc = readFileSync(path.join(REPO_ROOT, 'app/tools/page.tsx'), 'utf8');
    expect(hubSrc).toContain('SiteFooter');
    expect(hubSrc).toContain('safeJsonLd');
    expect(hubSrc).toContain('BreadcrumbList');
    expect(hubSrc).not.toContain('dangerouslySetInnerHTML={{ __html: JSON.stringify');

    const detailSrc = readFileSync(path.join(REPO_ROOT, 'app/tools/[slug]/page.tsx'), 'utf8');
    expect(detailSrc).toContain('SiteFooter');
    expect(detailSrc).toContain('ToolPresetGenerator');
    expect(detailSrc).toContain('safeJsonLd');
    expect(detailSrc).toContain('BreadcrumbList');
    expect(detailSrc).toContain('FAQPage');
    expect(detailSrc).toContain('SoftwareApplication');
    expect(detailSrc).not.toContain('dangerouslySetInnerHTML={{ __html: JSON.stringify');

    // Sanity check safeJsonLd escapes breakout sequences in preset strings
    const escaped = safeJsonLd({ name: '</script><script>alert(1)</script>' });
    expect(escaped).not.toContain('</script>');
  });

  it('redirects /tools/freelance-invoice-generator -> /tools/invoice-generator-freelancer and removes outdated recurring disclaimers in invoice2go-alternative', async () => {
    const redirects = (await nextConfig.redirects?.()) ?? [];
    expect(redirects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: '/tools/freelance-invoice-generator',
          destination: '/tools/invoice-generator-freelancer',
          permanent: true,
        }),
      ]),
    );

    const invoice2goGuide = COMPARISON_GUIDES.find((g) => g.slug === 'invoice2go-alternative');
    expect(invoice2goGuide).toBeDefined();
    const serialized = JSON.stringify(invoice2goGuide).toLowerCase();
    expect(serialized).not.toContain('no automated recurring schedule');
    expect(serialized).not.toContain('does not include automated recurring invoice schedules');
  });
});
