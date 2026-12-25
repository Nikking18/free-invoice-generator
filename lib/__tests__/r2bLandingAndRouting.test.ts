import { readFileSync } from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { REDIRECT_ERROR_CODE, redirectMock } = vi.hoisted(() => {
  const code = 'NEXT_REDIRECT';
  class MockRedirectError extends Error {
    readonly digest: string;
    readonly destination: string;

    constructor(destination: string) {
      super(`Redirect to ${destination}`);
      this.digest = `${code};${destination}`;
      this.destination = destination;
    }
  }
  return {
    REDIRECT_ERROR_CODE: code,
    redirectMock: vi.fn((url: string): never => {
      throw new MockRedirectError(url);
    }),
  };
});

void REDIRECT_ERROR_CODE;

vi.mock('next/navigation', () => ({
  redirect: redirectMock,
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
  usePathname: () => '/',
}));

import BuilderPage, { metadata as builderMetadata } from '../../app/builder/page';
import HomePage from '../../app/page';
import { GET as LLMS_FULL_GET } from '../../app/llms-full.txt/route';
import { GET as LLMS_TXT_GET } from '../../app/llms.txt/route';
import { GET as VERIFY_EMAIL_GET } from '../../app/api/v1/profile/verify-email/route';
import robots from '../../app/robots';
import sitemap from '../../app/sitemap';
import { LandingPage } from '../../components/LandingPage';
import { APP_TRANSLATIONS } from '../i18n/translations';
import * as rateLimitMod from '../server/rateLimit';
import * as dbMod from '../server/db';
import { CURRENCIES } from '../types';

const REPO_ROOT = path.resolve(__dirname, '../..');

function readRepoFile(relPath: string): string {
  return readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

const COMPETITOR_PATTERN =
  /invoice2go|bill\.com|bill operations|trustpilot|freshbooks|quickbooks online|waveapps|zoho invoice|logo\.svg|logo\.png/i;

describe('R2b Milestone 4: R2 Landing Page, /builder Routing & Public Zero-Stripe Guard', () => {
  beforeEach(() => {
    redirectMock.mockClear();
    rateLimitMod.resetRateLimitStoreForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rateLimitMod.resetRateLimitStoreForTests();
  });

  it('renders dedicated FreeInvoice marketing landing page with Invoice2go-style sections, /builder CTAs, 0% fee, 18 currencies, English-only UI, Dodo Payments, zero competitor copy, and zero /stripe/i', () => {
    expect(Object.keys(APP_TRANSLATIONS)).toEqual(['en']);
    expect(CURRENCIES).toHaveLength(18);

    const html = renderToStaticMarkup(React.createElement(LandingPage));

    // Prominent CTAs to /builder and /builder?tour=1
    expect(html).toContain('href="/builder"');
    expect(html).toContain('href="/builder?tour=1"');
    expect(html).toContain('href="/pricing"');
    expect(html).toContain('href="/tools"');
    expect(html).toContain('href="/alternatives"');

    // Invoice2go-inspired marketing sections (original copy)
    expect(html).toContain('0% Platform Fee');
    expect(html).toContain('0% FreeInvoice Fee');
    expect(html).toContain('18 ISO Currencies');
    expect(html).toContain('Dodo Payments');
    expect(html).toContain('How It Works');
    expect(html).toContain('Frequently Asked Questions');
    expect(html).toContain('Start Invoicing Free Today');
    expect(html).toContain('Add Your Payment Link (0% Fee)');
    expect(html).toContain('Payable Client Statements &amp; Auto-Receipts');
    expect(html).toContain('Estimates, Deposits &amp; E-Signatures');

    // All 6 industry tool links
    expect(html).toContain('/tools/invoice-generator-construction');
    expect(html).toContain('/tools/invoice-generator-freelancer');
    expect(html).toContain('/tools/invoice-generator-consultant');
    expect(html).toContain('/tools/invoice-generator-auto-repair');
    expect(html).toContain('/tools/receipt-generator');
    expect(html).toContain('/tools/purchase-order-generator');

    // Zero Invoice2go logos/trademarks/verbatim copy & zero /stripe/i (SiteFooter contains ProductHunt badge img, LandingPage itself has zero <img>)
    expect(html).not.toMatch(/invoice2go|trustpilot|bill\.com|bill operations|logo\.svg|logo\.png/i);
    expect(html).not.toMatch(/stripe/i);

    const landingSource = readRepoFile('components/LandingPage.tsx');
    expect(landingSource).not.toMatch(COMPETITOR_PATTERN);
    expect(landingSource).not.toMatch(/stripe/i);
  });

  it('forwards workspace query params from / to /builder while preserving promo/utm, and keeps /?promo=EARLY25 on landing page', async () => {
    // ?tour=1&promo=EARLY25&utm_source=sellbird_email -> /builder?tour=1&promo=EARLY25&utm_source=sellbird_email
    await expect(
      HomePage({
        searchParams: Promise.resolve({
          tour: '1',
          promo: 'EARLY25',
          utm_source: 'sellbird_email',
        }),
      })
    ).rejects.toMatchObject({
      destination: '/builder?tour=1&promo=EARLY25&utm_source=sellbird_email',
    });

    // ?edit=... / ?tab=... / ?email_verify=... / ?invoice=... -> /builder?...
    for (const [key, val] of [
      ['edit', 'inv_123'],
      ['tab', 'settings'],
      ['email_verify', 'verified'],
      ['invoice', 'INV-0099'],
    ] as const) {
      redirectMock.mockClear();
      await expect(
        HomePage({
          searchParams: Promise.resolve({ [key]: val }),
        })
      ).rejects.toMatchObject({
        destination: `/builder?${key}=${val}`,
      });
    }

    // /?promo=EARLY25 alone renders landing page + FAQPage JSON-LD WITHOUT redirecting
    redirectMock.mockClear();
    const element = await HomePage({
      searchParams: Promise.resolve({ promo: 'EARLY25', utm_source: 'newsletter' }),
    });
    expect(redirectMock).not.toHaveBeenCalled();

    const html = renderToStaticMarkup(element);
    expect(html).toContain('application/ld+json');
    expect(html).toContain('FAQPage');
    expect(html).toContain('Create Free Invoice (No Signup)');
    expect(html).not.toMatch(/stripe/i);
  });

  it('configures /builder metadata (OG & Twitter images, canonical, indexable), includes /builder in sitemap, and emits zero /stripe/i in initial SSR HTML', async () => {
    expect(builderMetadata.alternates?.canonical).toBe('https://www.freeinvoice.live/builder');
    expect(builderMetadata.robots).toBeUndefined();

    const ogImages = builderMetadata.openGraph?.images;
    expect(ogImages).toBeTruthy();
    expect(JSON.stringify(ogImages)).toContain('https://www.freeinvoice.live/opengraph-image');

    const twImages = builderMetadata.twitter?.images;
    expect(twImages).toBeTruthy();
    expect(JSON.stringify(twImages)).toContain('https://www.freeinvoice.live/twitter-image');

    const entries = sitemap();
    const byUrl = new Map(entries.map((e) => [e.url, e]));
    expect(byUrl.get('https://www.freeinvoice.live')?.priority).toBe(1.0);
    expect(byUrl.get('https://www.freeinvoice.live/builder')?.priority).toBe(0.95);

    const { LanguageProvider } = await import('../i18n/LanguageContext');
    const builderElement = BuilderPage();
    const builderHtml = renderToStaticMarkup(
      React.createElement(LanguageProvider, null, builderElement)
    );
    expect(builderHtml.length).toBeGreaterThan(500);
    expect(builderHtml).toContain('18 currencies');
    expect(builderHtml).not.toMatch(/stripe/i);
  });

  it('includes /s/ and /i/ in app/robots.ts disallowed private paths', () => {
    const robotsConfig = robots();
    const rules = Array.isArray(robotsConfig.rules) ? robotsConfig.rules : [robotsConfig.rules];
    expect(rules.length).toBeGreaterThanOrEqual(1);
    for (const rule of rules) {
      expect(rule.disallow).toEqual(expect.arrayContaining(['/i/', '/s/', '/api/', '/settings/']));
    }
  });

  it('updates login, sign-up, invite, llms.txt, llms-full.txt, and verify-email redirects to /builder with zero /stripe/i in llms feeds', async () => {
    // llms.txt & llms-full.txt
    const llmsTxt = await (await LLMS_TXT_GET()).text();
    const llmsFull = await (await LLMS_FULL_GET()).text();

    for (const [name, content] of [
      ['llms.txt', llmsTxt],
      ['llms-full.txt', llmsFull],
    ] as const) {
      expect(content, name).toContain('https://www.freeinvoice.live/builder');
      expect(content, name).toContain('https://www.freeinvoice.live/builder?tour=1');
      expect(content, name).toContain('Dodo Payments');
      expect(content, name).not.toMatch(/stripe/i);
    }

    // verify-email GET redirects to /builder?email_verify=...
    const origAppUrl = process.env.NEXT_PUBLIC_APP_URL;
    process.env.NEXT_PUBLIC_APP_URL = 'https://www.freeinvoice.live';
    try {
      const invalidRes = await VERIFY_EMAIL_GET(
        new Request('https://www.freeinvoice.live/api/v1/profile/verify-email?token=short')
      );
      expect(invalidRes.status).toBe(307);
      expect(invalidRes.headers.get('location')).toBe(
        'https://www.freeinvoice.live/builder?email_verify=invalid'
      );

      // Expired/missing DB token
      const fakeDb = {
        select: () => ({
          from: () => ({
            where: () => ({
              limit: async () => [],
            }),
          }),
        }),
      };
      vi.spyOn(dbMod, 'ensureDbReady').mockResolvedValueOnce(fakeDb as never);
      const expiredRes = await VERIFY_EMAIL_GET(
        new Request(
          'https://www.freeinvoice.live/api/v1/profile/verify-email?token=valid_length_token_123456'
        )
      );
      expect(expiredRes.status).toBe(307);
      expect(expiredRes.headers.get('location')).toBe(
        'https://www.freeinvoice.live/builder?email_verify=expired'
      );
    } finally {
      if (origAppUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
      else process.env.NEXT_PUBLIC_APP_URL = origAppUrl;
    }

    // login, sign-up, invite default routes & CTAs point to /builder
    const loginSrc = readRepoFile('app/login/[[...login]]/page.tsx');
    expect(loginSrc).toContain("return '/builder'");
    expect(loginSrc).toContain('href="/builder"');

    const signUpSrc = readRepoFile('app/sign-up/[[...sign-up]]/page.tsx');
    expect(signUpSrc).toContain("return '/builder'");
    expect(signUpSrc).toContain('href="/builder"');

    const inviteSrc = readRepoFile('app/invite/[id]/page.tsx');
    expect(inviteSrc).toContain("router.push('/builder')");
    expect(inviteSrc).toContain('href="/builder"');

    // Other internal builder CTAs & zero /stripe/i across public SEO files
    const publicFilesWithBuilderCta = [
      'components/BlogHeader.tsx',
      'components/SiteFooter.tsx',
      'components/PricingPageClient.tsx',
      'components/ToolPresetGenerator.tsx',
      'app/tools/page.tsx',
      'app/tools/[slug]/page.tsx',
      'app/alternatives/page.tsx',
      'app/compare/[slug]/page.tsx',
      'app/dashboard/page.tsx',
      'components/ArDashboardPanel.tsx',
    ];
    for (const rel of publicFilesWithBuilderCta) {
      const src = readRepoFile(rel);
      expect(src, `${rel} should link to /builder`).toContain('/builder');
    }

    for (const publicRel of [
      'components/PricingPageClient.tsx',
      'app/alternatives/page.tsx',
      'app/compare/[slug]/page.tsx',
      'app/tools/page.tsx',
      'app/tools/[slug]/page.tsx',
      'app/answers/page.tsx',
      'app/answers/[slug]/page.tsx',
      'lib/comparisons.ts',
      'lib/buyerGuides.ts',
    ]) {
      const src = readRepoFile(publicRel);
      expect(src, `${publicRel} must not leak /stripe/i`).not.toMatch(/stripe/i);
    }
  });
});
