import { readFileSync } from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
  usePathname: () => '/pricing',
}));

import PricingPage from '../../app/pricing/page';
import CompareIndexPage from '../../app/compare/page';
import ComparisonDetailPage from '../../app/compare/[slug]/page';
import { GET as LLMS_TXT_GET } from '../../app/llms.txt/route';
import { GET as LLMS_FULL_GET } from '../../app/llms-full.txt/route';
import { GET as PRICING_MD_GET } from '../../app/pricing.md/route';
import { LandingPage } from '../../components/LandingPage';
import { HomeSeoOverview } from '../../components/HomeSeoOverview';
import { BusinessSettings } from '../../components/BusinessSettings';
import { LanguageProvider } from '../i18n/LanguageContext';
import { DEFAULT_BUSINESS_PROFILE } from '../storage';
import type { WorkspacePlanInfo } from '../repo/types';
import { BLOG_POSTS, getBlogPostBySlug } from '../blogs';
import { BUYER_GUIDES, getBuyerGuideBySlug } from '../buyerGuides';
import { COMPARISON_GUIDES } from '../comparisons';
import { PRICING_FAQS } from '../pricingFaqs';

const REPO_ROOT = path.resolve(__dirname, '../..');

function readRepoFile(relPath: string): string {
  return readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

const PUBLIC_COPY_FILES = [
  'components/LandingPage.tsx',
  'components/PricingPageClient.tsx',
  'components/HomeSeoOverview.tsx',
  'components/UpgradeModal.tsx',
  'app/layout.tsx',
  'app/pricing/page.tsx',
  'app/llms.txt/route.ts',
  'app/llms-full.txt/route.ts',
  'app/pricing.md/route.ts',
  'app/compare/page.tsx',
  'app/compare/[slug]/page.tsx',
  'app/alternatives/page.tsx',
  'app/answers/page.tsx',
  'app/answers/[slug]/page.tsx',
  'lib/pricingFaqs.ts',
  'lib/comparisons.ts',
  'lib/buyerGuides.ts',
  'lib/blogs.ts',
] as const;

describe('Wave 1A: OpenAEO / Copy Truth Sync & Plain-English Payment Link UX', () => {
  it('eliminates "Zero tracking cookies", "3-decimal KWD", draft-checker footers, and stale 10-alternatives links', () => {
    const landingSrc = readRepoFile('components/LandingPage.tsx');
    expect(landingSrc).not.toMatch(/zero\s+tracking\s+cookies/i);
    expect(landingSrc).toContain('opt-in in EEA, UK, and Switzerland');
    expect(landingSrc).toContain('US, Canada, UK,');
    expect(landingSrc).toContain('Worked math:');

    for (const authPage of [
      'app/login/[[...login]]/page.tsx',
      'app/sign-up/[[...sign-up]]/page.tsx',
    ]) {
      const authSrc = readRepoFile(authPage);
      expect(authSrc, `${authPage} must not claim Zero tracking cookies`).not.toMatch(
        /zero\s+tracking\s+cookies/i
      );
      expect(authSrc, `${authPage} must show honest ad-cookie disclosure`).toContain(
        'No third-party ad cookies · TLS encrypted'
      );
      expect(authSrc, `${authPage} must not contain stale Accountant Viewer role`).not.toContain(
        'Accountant Viewer'
      );
    }

    const landingHtml = renderToStaticMarkup(React.createElement(LandingPage));
    expect(landingHtml).not.toMatch(/zero\s+tracking\s+cookies/i);
    expect(landingHtml).not.toMatch(/stripe/i);

    const buyerGuidesSrc = readRepoFile('lib/buyerGuides.ts');
    expect(buyerGuidesSrc).not.toContain('3-decimal KWD');
    expect(buyerGuidesSrc).not.toMatch(/Compare [Aa]ll 10 [Ii]nvoicing [Aa]lternatives/);
    expect(buyerGuidesSrc).toContain('Compare all 12 invoicing alternatives');
    expect(buyerGuidesSrc).toContain('Compare All 12 Invoicing Alternatives (2026)');

    for (const rel of ['lib/comparisons.ts', 'app/compare/page.tsx', 'app/compare/[slug]/page.tsx']) {
      const src = readRepoFile(rel);
      expect(src, `${rel} must not contain accessed 2026-`).not.toContain('accessed 2026-');
      expect(src, `${rel} must not contain 308-redirect`).not.toMatch(/308-redirect/i);
      expect(src, `${rel} must not contain returns 404`).not.toContain('returns 404');
      expect(src, `${rel} must not contain Copyright © 2023`).not.toContain('Copyright © 2023');
      expect(src, `${rel} must not contain ©2026 BILL Operations, LLC`).not.toContain(
        '©2026 BILL Operations, LLC'
      );
    }
  });

  it('replaces confusing BYO jargon with plain-English Payment Link UX and holds all public Stripe claims', async () => {
    const builderSrc = readRepoFile('components/InvoiceBuilder.tsx');
    expect(builderSrc).toContain('Payment Link (Optional)');
    expect(builderSrc).toContain('FreeInvoice charges 0%');
    expect(builderSrc).not.toMatch(/\bBYO\b|Bring your own|bring-your-own/i);

    const settingsSrc = readRepoFile('components/BusinessSettings.tsx');
    expect(settingsSrc).toContain('Default Payment Link (Optional)');
    expect(settingsSrc).not.toMatch(/\bBYO\b|Bring your own|bring-your-own/i);
    expect(settingsSrc).toContain('(connectStatus.configured || connectStatus.connected)');

    // When Stripe Connect is unconfigured, BusinessSettings must not render a misleading Stripe Connect upsell
    const freePlanInfo: WorkspacePlanInfo = {
      mode: 'cloud',
      effectivePlan: 'free',
      subscriptionStatus: 'active',
      isTrial: false,
      trialExpired: false,
      trialEndsAt: null,
      trialDaysLeft: 0,
      hasUsedTrial: false,
      orgId: 'org_free_1',
      orgName: 'Free Studio',
      role: 'owner',
      isAdmin: true,
      seatsPurchased: 1,
      hasActiveSubscription: false,
      hasBillingCustomer: false,
      cancelAtPeriodEnd: false,
      currentPeriodEnd: null,
      workspaces: [],
      cloudLimits: null,
      user: { id: 'u1', email: 'owner@free.test', name: 'Owner', image: null },
    };
    const settingsHtml = renderToStaticMarkup(
      React.createElement(
        LanguageProvider,
        null,
        React.createElement(BusinessSettings, {
          profile: DEFAULT_BUSINESS_PROFILE,
          mode: 'cloud',
          planInfo: freePlanInfo,
          onSaveProfile: vi.fn(async () => ({})),
          onClearProfile: vi.fn(async () => ({})),
        })
      )
    );
    expect(settingsHtml).toContain('Default Payment Link (Optional)');
    expect(settingsHtml).not.toContain('stripe-connect-heading');
    expect(settingsHtml).not.toMatch(/stripe/i);

    for (const rel of PUBLIC_COPY_FILES) {
      const src = readRepoFile(rel);
      expect(src, `${rel} must not leak BYO jargon`).not.toMatch(
        /\bBYO\b|bring your own|bring-your-own/i
      );
      expect(src, `${rel} must not mention Stripe publicly`).not.toMatch(/stripe/i);
    }

    const llmsTxt = await (await LLMS_TXT_GET()).text();
    const llmsFull = await (await LLMS_FULL_GET()).text();
    const pricingMd = await PRICING_MD_GET().text();

    for (const [label, body] of [
      ['llms.txt', llmsTxt],
      ['llms-full.txt', llmsFull],
      ['pricing.md', pricingMd],
    ] as const) {
      expect(body, label).not.toMatch(/\bBYO\b|bring your own|bring-your-own/i);
      expect(body, label).not.toMatch(/stripe/i);
      expect(body, label).toContain('Payment Link');
    }
  });

  it('enforces exact 1-to-1 PRICING_FAQS JSON-LD parity on /pricing and links BILL & Invoice2go in Pricing & HomeSeoOverview', () => {
    const pricingHtml = renderToStaticMarkup(React.createElement(PricingPage));

    // Extract FAQPage JSON-LD script block from /pricing SSR HTML
    const scriptMatches = Array.from(
      pricingHtml.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)
    );
    const faqScript = scriptMatches
      .map((m) => JSON.parse(m[1]) as { '@type'?: string; mainEntity?: { name: string; acceptedAnswer: { text: string } }[] })
      .find((doc) => doc['@type'] === 'FAQPage');

    expect(faqScript).toBeDefined();
    expect(faqScript?.mainEntity).toHaveLength(PRICING_FAQS.length);

    PRICING_FAQS.forEach((faq, idx) => {
      expect(faqScript?.mainEntity?.[idx]?.name).toBe(faq.q);
      expect(faqScript?.mainEntity?.[idx]?.acceptedAnswer?.text).toBe(faq.a);
      expect(pricingHtml).toContain(faq.q);
    });

    // Live shipped Pro features & Payment Link copy on /pricing
    expect(pricingHtml).toContain('0% (Payment Link field)');
    expect(pricingHtml).toContain('E-signed estimates');
    expect(pricingHtml).toContain('payable statements');
    expect(pricingHtml).toContain('auto-receipts');
    expect(pricingHtml).toContain('/compare/bill-com-alternative');
    expect(pricingHtml).toContain('/compare/invoice2go-alternative');
    expect(pricingHtml).not.toContain('window.print()');

    const seoHtml = renderToStaticMarkup(React.createElement(HomeSeoOverview));
    expect(seoHtml).toContain('/compare/bill-com-alternative');
    expect(seoHtml).toContain('/compare/invoice2go-alternative');
    expect(seoHtml).toContain('e-signed');
    expect(seoHtml).toContain('auto-receipts');
  });

  it('syncs 6 roles + up to 5 free Accountant & Approver seats across layout, feeds, guides, and comparisons', async () => {
    const layoutSrc = readRepoFile('app/layout.tsx');
    expect(layoutSrc).not.toContain('Owner/Admin/Member/Viewer');
    expect(layoutSrc).toContain('6 roles');
    expect(layoutSrc).toContain('up to 5 free Accountant & Approver seats');
    expect(layoutSrc).toContain('https://www.freeinvoice.live/builder?tour=1');
    expect(layoutSrc).not.toContain('https://www.freeinvoice.live/?tour=1');

    const acctGuide = getBuyerGuideBySlug('give-accountant-read-only-invoice-access')!;
    const acctText = JSON.stringify(acctGuide);
    expect(acctText).toContain('6 role levels');
    expect(acctText).toContain('up to 5 FREE Accountant & Approver seats');
    expect(acctText).toContain('$29.97/month');
    expect(acctText).toContain('$288/year');
    expect(acctText).not.toContain('4 role levels');
    expect(acctText).not.toContain('$34.96/month');

    for (const rel of [
      'app/layout.tsx',
      'app/answers/page.tsx',
      'lib/comparisons.ts',
      'lib/buyerGuides.ts',
      'components/HomeSeoOverview.tsx',
      'components/PricingPageClient.tsx',
    ]) {
      const src = readRepoFile(rel);
      expect(src, `${rel} must not contain stale 4-role Owner/Admin/Member/Viewer`).not.toContain(
        'Owner/Admin/Member/Viewer'
      );
      expect(src, `${rel} must not contain RFC-4180`).not.toContain('RFC-4180');
      expect(src, `${rel} must not contain UTF-8 BOM`).not.toContain('UTF-8 BOM');
      expect(src, `${rel} must not contain Driver.js`).not.toContain('Driver.js');
      expect(src, `${rel} must not contain /?tour=1`).not.toContain('/?tour=1');
    }

    expect(readRepoFile('lib/buyerGuides.ts')).not.toContain('lastViewedAt');
    expect(readRepoFile('lib/buyerGuides.ts')).not.toContain('localStorage');
    expect(readRepoFile('lib/comparisons.ts')).not.toContain('Direct Resend email');

    const llmsTxt = await (await LLMS_TXT_GET()).text();
    const llmsFull = await (await LLMS_FULL_GET()).text();
    for (const [label, body] of [
      ['llms.txt', llmsTxt],
      ['llms-full.txt', llmsFull],
    ] as const) {
      expect(body, label).not.toContain('Driver.js');
      expect(body, label).not.toContain('window.print()');
      expect(body, label).not.toContain('RFC-4180');
      expect(body, label).not.toContain('UTF-8 BOM');
      expect(body, label).toContain('e-signatures');
      expect(body, label).toContain('payable client statements');
      expect(body, label).toContain('up to 5 free Accountant & Approver seats');
    }

    // Rendered compare pages show clean dates with zero draft-checker footers
    const compareIndexHtml = renderToStaticMarkup(React.createElement(CompareIndexPage));
    expect(compareIndexHtml).toContain('Prices current as of December 2026');
    expect(compareIndexHtml).not.toContain('accessed 2026-');

    const inv2goHtml = renderToStaticMarkup(
      await ComparisonDetailPage({ params: Promise.resolve({ slug: 'invoice2go-alternative' }) })
    );
    expect(inv2goHtml).toContain('Prices current as of December 2026');
    expect(inv2goHtml).not.toContain('accessed 2026-');
    expect(inv2goHtml).not.toContain('Copyright © 2023');
    expect(inv2goHtml).not.toContain('308-redirects');
    expect(inv2goHtml).not.toContain('returns 404');
  });

  it('scrubs unsourced blog statistics and upgrades post-11, post-17, and post-4 editorial accuracy', () => {
    const allBlogsText = JSON.stringify(BLOG_POSTS);
    expect(allBlogsText).not.toContain('over 28%');
    expect(allBlogsText).not.toContain('by 35%');
    expect(allBlogsText).not.toContain('Approved 35% Faster');
    expect(allBlogsText).not.toContain('by 50%');
    expect(allBlogsText).not.toContain('Over 68%');
    expect(allBlogsText).not.toContain('over 43%');
    expect(allBlogsText).not.toContain('Over 80%');
    expect(allBlogsText).not.toContain('up to 30% faster');
    expect(allBlogsText).not.toMatch(/stripe/i);
    expect(allBlogsText).not.toContain('HMAC-SHA256');
    expect(allBlogsText).not.toContain('__client_uat=0');
    expect(allBlogsText).not.toContain('Accountant Viewer');
    expect(readRepoFile('components/BlogSection.tsx')).not.toContain('Accountant Viewer');

    const post11 = getBlogPostBySlug('top-10-free-invoice-generators-freelancers-2026')!;
    expect(post11.content.intro).toContain('Disclosure:');
    expect(post11.content.sections.some((s) => Boolean(s.table && s.table.rows.length >= 10))).toBe(
      true
    );
    const post11Text = JSON.stringify(post11);
    expect(post11Text).not.toContain('editorial-grade');
    expect(post11Text).toContain('e-signed estimates');
    expect(post11Text).toContain('up to 5 free Accountant & Approver seats');
    expect(post11Text).toContain('Payment Link');
    expect(post11Text).not.toMatch(/stripe/i);

    const post17 = getBlogPostBySlug('best-recurring-invoicing-practices-retainer-clients')!;
    const post17Text = JSON.stringify(post17);
    expect(post17Text).toContain('Automated Recurring Invoice Schedules');
    expect(post17Text).toContain('Automated Payment Reminders');
    expect(post17Text).toContain('$2,500/month');
    expect(post17Text).toContain('$7,125');

    // Every buyer guide and comparison guide stays free of Stripe & BYO jargon
    expect(JSON.stringify(BUYER_GUIDES)).not.toMatch(/\bBYO\b|stripe/i);
    expect(JSON.stringify(COMPARISON_GUIDES)).not.toMatch(/\bBYO\b|stripe/i);
  });
});
