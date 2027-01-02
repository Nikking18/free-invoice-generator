import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockNotFound, mockUseAuthBridge } = vi.hoisted(() => ({
  mockNotFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
  mockUseAuthBridge: vi.fn(() => ({
    data: null as { user: { id: string; email: string; name: string; image?: string | null } } | null,
    isPending: false,
    authProvider: 'better-auth' as const,
    signOut: async () => {},
  })),
}));

vi.mock('next/navigation', () => ({
  notFound: mockNotFound,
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

import AdminUnauthorizedPage from '../../app/admin/unauthorized';
import InvoiceNotFoundPage from '../../app/i/[token]/not-found';
import PublicInvoicePage from '../../app/i/[token]/page';
import StatementNotFoundPage from '../../app/s/[token]/not-found';
import PublicStatementPage from '../../app/s/[token]/page';
import { ArDashboardPanel } from '../../components/ArDashboardPanel';
import { PaymentFeeCalculator } from '../../components/PaymentFeeCalculator';
import { PrivacyModal } from '../../components/PrivacyBanner';
import { VoltAppNav } from '../../components/VoltAppNav';
import { LanguageProvider } from '../i18n/LanguageContext';
import * as deliveryMod from '../server/delivery';
import * as statementsMod from '../server/statements';

const REPO_ROOT = path.resolve(__dirname, '../..');

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...collectSourceFiles(full));
    } else if (entry.endsWith('.ts') || entry.endsWith('.tsx')) {
      out.push(full);
    }
  }
  return out;
}

describe('Milestone M3: App UX, Auth-Gating, Portals & Confirmation Dialogs', () => {
  beforeEach(() => {
    mockNotFound.mockClear();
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

  it('ArDashboardPanel gates initial fetches on useAuthBridge, updates auth CTAs to /login?next=/dashboard + /sign-up, and includes Free Pro nudge', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    // Unauthenticated (isPending: false, data: null) -> immediate Sign-in CTA, zero 401 fetches
    const unauthHtml = renderToStaticMarkup(React.createElement(ArDashboardPanel));
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(unauthHtml).toContain('href="/login?next=/dashboard"');
    expect(unauthHtml).toContain('href="/sign-up?next=/dashboard"');
    expect(unauthHtml).toContain('href="/builder"');

    // Pending auth -> loading state, zero premature fetches
    mockUseAuthBridge.mockReturnValue({
      data: null,
      isPending: true,
      authProvider: 'better-auth',
      signOut: async () => {},
    });
    const pendingHtml = renderToStaticMarkup(React.createElement(ArDashboardPanel));
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(pendingHtml).toContain('Loading your overview...');

    // Verify source gates fetches on authPending & !authUserId and shows concise Pro nudge on Free
    const arSrc = readFileSync(path.join(REPO_ROOT, 'components/ArDashboardPanel.tsx'), 'utf8');
    expect(arSrc).toContain('useAuthBridge');
    expect(arSrc).toContain('if (authPending) return;');
    expect(arSrc).toContain('if (!authUserId)');
    expect(arSrc).toContain("effectivePlan === 'free'");
    expect(arSrc).toContain('href="/pricing?plan=pro"');
    expect(arSrc).toContain('Upgrade to Pro');
  });

  it('PaymentFeeCalculator aligns #fee-calc-revenue-slider (min=0, max=500000, step=1000) with #fee-calc-revenue', () => {
    const html = renderToStaticMarkup(React.createElement(PaymentFeeCalculator));
    const sliderMatch = html.match(/<input[^>]*id="fee-calc-revenue-slider"[^>]*>/);
    expect(sliderMatch).toBeTruthy();
    const sliderTag = sliderMatch![0];
    expect(sliderTag).toContain('min="0"');
    expect(sliderTag).toContain('max="500000"');
    expect(sliderTag).toContain('step="1000"');

    const numMatch = html.match(/<input[^>]*id="fee-calc-revenue"[^>]*>/);
    expect(numMatch).toBeTruthy();
    expect(numMatch![0]).toContain('step="1000"');
  });

  it('AdminUnauthorizedPage wraps 401 content in <main id="main-content">', () => {
    const html = renderToStaticMarkup(React.createElement(AdminUnauthorizedPage));
    expect(html).toContain('<main id="main-content"');
    expect(html).toContain('href="/login?next=/admin"');
    expect(html).toContain('HTTP 401');
  });

  it('Public /i/[token] and /s/[token] invoke notFound() for invalid tokens and expose branded not-found pages', async () => {
    vi.spyOn(deliveryMod, 'loadPublicInvoiceByToken').mockResolvedValueOnce(null);
    await expect(
      PublicInvoicePage({ params: Promise.resolve({ token: 'invalid-token-123' }) })
    ).rejects.toThrow('NEXT_NOT_FOUND');
    expect(mockNotFound).toHaveBeenCalledTimes(1);

    mockNotFound.mockClear();
    vi.spyOn(statementsMod, 'loadPublicStatementByToken').mockResolvedValueOnce(null);
    await expect(
      PublicStatementPage({ params: Promise.resolve({ token: 'invalid-token-456' }) })
    ).rejects.toThrow('NEXT_NOT_FOUND');
    expect(mockNotFound).toHaveBeenCalledTimes(1);

    const invNotFoundHtml = renderToStaticMarkup(React.createElement(InvoiceNotFoundPage));
    expect(invNotFoundHtml).toContain('<main id="main-content"');
    expect(invNotFoundHtml).toContain('Invoice Link Not Found');
    expect(invNotFoundHtml).toContain('href="/"');

    const stmtNotFoundHtml = renderToStaticMarkup(React.createElement(StatementNotFoundPage));
    expect(stmtNotFoundHtml).toContain('<main id="main-content"');
    expect(stmtNotFoundHtml).toContain('Statement Link Not Found');
    expect(stmtNotFoundHtml).toContain('href="/"');
  });

  it('contains zero window.confirm calls across app/ and components/ and uses accessible confirmation dialogs', () => {
    const dirs = [path.join(REPO_ROOT, 'app'), path.join(REPO_ROOT, 'components')];
    for (const dir of dirs) {
      for (const file of collectSourceFiles(dir)) {
        const src = readFileSync(file, 'utf8');
        expect(src, `${path.relative(REPO_ROOT, file)} must not call window.confirm`).not.toMatch(
          /\bwindow\.confirm\s*\(/
        );
      }
    }

    const privacyHtml = renderToStaticMarkup(
      React.createElement(
        LanguageProvider,
        null,
        React.createElement(PrivacyModal, { isOpen: true, onClose: vi.fn(), mode: 'guest' })
      )
    );
    expect(privacyHtml).toContain('role="dialog"');
    expect(privacyHtml).toContain('aria-modal="true"');

    const dialogHookSrc = readFileSync(path.join(REPO_ROOT, 'hooks/useDialogA11y.ts'), 'utf8');
    expect(dialogHookSrc).toContain("e.key === 'Escape'");

    const privacySrc = readFileSync(path.join(REPO_ROOT, 'components/PrivacyBanner.tsx'), 'utf8');
    expect(privacySrc).toContain('confirm-clear-local-title');
    expect(privacySrc).toContain('useDialogA11y(');
    expect(privacySrc).toContain('cancelClearBtnRef.current?.focus()');

    const teamSrc = readFileSync(path.join(REPO_ROOT, 'app/settings/team/page.tsx'), 'utf8');
    expect(teamSrc).toContain('role="dialog"');
    expect(teamSrc).toContain('aria-modal="true"');
    expect(teamSrc).toContain('confirm-remove-member-title');
    expect(teamSrc).toContain('useDialogA11y(');
    expect(teamSrc).toContain('cancelRemoveBtnRef.current?.focus()');
  });

  it('VoltAppNav exposes the 4 everyday links, + New Invoice, and collapsible More section', () => {
    const html = renderToStaticMarkup(
      React.createElement(VoltAppNav, { active: 'dashboard', newInvoiceHref: '/builder' })
    );
    expect(html).toContain('New Invoice');
    expect(html).toContain('Overview');
    expect(html).toContain('Invoices');
    expect(html).toContain('Clients');
    expect(html).toContain('Autopilot');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('>More<');
    expect(html).not.toContain('All Client Workspaces');

    // Auto-expands More when active route lives inside More
    const expandedHtml = renderToStaticMarkup(
      React.createElement(VoltAppNav, { active: 'tax-prep', workspaceCount: 2 })
    );
    expect(expandedHtml).toContain('aria-expanded="true"');
    expect(expandedHtml).toContain('Tax Prep');
    expect(expandedHtml).toContain('Business Settings');
    expect(expandedHtml).toContain('Billing &amp; Plan');
    expect(expandedHtml).toContain('Team &amp; Approvals');
    expect(expandedHtml).toContain('All Client Workspaces');
  });
});
