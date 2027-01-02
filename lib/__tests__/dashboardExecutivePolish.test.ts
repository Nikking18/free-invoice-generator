import { readFileSync } from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockUseAuthBridge } = vi.hoisted(() => ({
  mockUseAuthBridge: vi.fn(() => ({
    data: null as { user: { id: string; email: string; name: string } } | null,
    isPending: false,
    authProvider: 'better-auth' as const,
    signOut: async () => {},
  })),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('../../components/AuthBridgeProvider', async () => {
  const actual = await vi.importActual<typeof import('../../components/AuthBridgeProvider')>(
    '../../components/AuthBridgeProvider'
  );
  return {
    ...actual,
    useAuthBridge: mockUseAuthBridge,
  };
});

import { ArDashboardPanel } from '../../components/ArDashboardPanel';
import { PricingPageClient } from '../../components/PricingPageClient';
import { VoltAppShell, WorkspaceMiniFooter } from '../../components/VoltAppNav';

const REPO_ROOT = path.resolve(__dirname, '../..');

function readRepoFile(relPath: string): string {
  return readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

describe('Executive Dashboard & Logged-In App Shell Overhaul', () => {
  beforeEach(() => {
    mockUseAuthBridge.mockReset();
    mockUseAuthBridge.mockReturnValue({
      data: null,
      isPending: false,
      authProvider: 'better-auth',
      signOut: async () => {},
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('VoltAppShell renders WorkspaceMiniFooter by default, enables collapsible sidebar, and caches plan in sessionStorage', () => {
    const html = renderToStaticMarkup(
      React.createElement(
        VoltAppShell,
        { active: 'dashboard', initialPlan: 'pro' },
        React.createElement('main', { id: 'main-content' }, 'Body')
      )
    );
    expect(html).toContain(`© ${new Date().getUTCFullYear()} EgretBill · 0% platform fee`);
    expect(html).toContain('mailto:support@egretbill.com');
    expect(html).not.toContain('Compare Alternatives');
    expect(html).not.toContain('Create Free Account');
    expect(html).toContain('Collapse sidebar');

    const miniFooterHtml = renderToStaticMarkup(React.createElement(WorkspaceMiniFooter));
    expect(miniFooterHtml).toContain('Security');
    expect(miniFooterHtml).toContain('Privacy');
    expect(miniFooterHtml).toContain('Terms');

    const navSrc = readRepoFile('components/VoltAppNav.tsx');
    expect(navSrc).toContain('egretbill_sidebar_collapsed');
    expect(navSrc).toContain('egretbill_ws_meta_');
    expect(navSrc).toContain('sessionStorage');
    expect(navSrc).toContain('collapsible={true}');
    expect(navSrc).not.toContain('moreOpen || isInMore');
  });

  it('removes marketing SiteFooter from all 6 authenticated workspace pages', () => {
    for (const rel of [
      'app/dashboard/page.tsx',
      'app/autopilot/page.tsx',
      'app/tax-prep/page.tsx',
      'app/settings/billing/page.tsx',
      'app/settings/team/page.tsx',
      'app/workspaces/page.tsx',
    ]) {
      const src = readRepoFile(rel);
      expect(src, rel).not.toContain('SiteFooter');
    }
  });

  it('HomeWorkspaceClient hides seoOverview and SiteFooter in cloud mode and passes compactCloudDesktop', () => {
    const src = readRepoFile('components/HomeWorkspaceClient.tsx');
    expect(src).toContain('{!isCloud && seoOverview}');
    expect(src).toContain('<WorkspaceMiniFooter />');
    expect(src).toContain('compactCloudDesktop={isCloud}');
    expect(src).toContain("params.get('edit')");
    expect(src).toContain('ws.showInBuilder(target, { resetEditor: true })');

    const headerSrc = readRepoFile('components/Header.tsx');
    expect(headerSrc).toContain('compactCloudDesktop');
    expect(headerSrc).toContain('Cloud synced');
  });

  it('ArDashboardPanel omits $0 fee savings pill, guards empty 6M velocity, removes track AR jargon, and preserves contracts', () => {
    const unauthHtml = renderToStaticMarkup(React.createElement(ArDashboardPanel));
    expect(unauthHtml).toContain('href="/login?next=/dashboard"');
    expect(unauthHtml).toContain('href="/sign-up?next=/dashboard"');
    expect(unauthHtml).toContain('href="/builder"');

    const arSrc = readRepoFile('components/ArDashboardPanel.tsx');
    expect(arSrc).not.toContain('$0 fee savings');
    expect(arSrc).not.toContain('track AR');
    expect(arSrc).toContain('feeSavings > 0 &&');
    expect(arSrc).toContain('const hasVelocityData = monthlySeries.some((pt) => pt.amount > 0);');
    expect(arSrc).toContain('No payments recorded in the last 6 months yet.');
    expect(arSrc).toContain('bg-[#DC2626]');
    expect(arSrc).not.toContain('aging-hatch-overdue');
    expect(arSrc).toContain('useAuthBridge');
    expect(arSrc).toContain('if (authPending) return;');
    expect(arSrc).toContain('if (!authUserId)');
    expect(arSrc).toContain("effectivePlan === 'free'");
    expect(arSrc).toContain('href="/pricing?plan=pro"');
    expect(arSrc).toContain('Upgrade to Pro');
  });

  it('includes cosmetic fixes in TaxPrepClient, billing page, and PricingPageClient without breaking logged-out SSR', () => {
    const taxSrc = readRepoFile('components/TaxPrepClient.tsx');
    expect(taxSrc).toContain('h-9 py-1.5 leading-5');
    expect(taxSrc).not.toContain('h-10 leading-normal py-0');

    const billingSrc = readRepoFile('app/settings/billing/page.tsx');
    expect(billingSrc).toContain(
      'Upgrade to Business for 3 paid seats, 5 free Accountant & Approver seats, and Dual Approval.'
    );

    const pricingSrc = readRepoFile('components/PricingPageClient.tsx');
    expect(pricingSrc).toContain('Checking plan...');

    const pricingHtml = renderToStaticMarkup(React.createElement(PricingPageClient));
    expect(pricingHtml).toContain('Upgrade to Pro');
  });
});
