import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BusinessSettings } from '../../components/BusinessSettings';
import { Header } from '../../components/Header';
import { InvoiceBuilder } from '../../components/InvoiceBuilder';
import { PaymentsAndCreditsDrawer } from '../../components/PaymentsAndCreditsDrawer';
import { SavedInvoices } from '../../components/SavedInvoices';
import { createBlankInvoice } from '../invoiceDefaults';
import { LanguageProvider } from '../i18n/LanguageContext';
import type { WorkspacePlanInfo } from '../repo/types';
import { DEFAULT_BUSINESS_PROFILE } from '../storage';
import type { Client, Invoice } from '../types';

const ROOT = resolve(__dirname, '../..');

function readRepoFile(relPath: string): string {
  return readFileSync(resolve(ROOT, relPath), 'utf8');
}

const PRO_PLAN_INFO: WorkspacePlanInfo = {
  mode: 'cloud',
  effectivePlan: 'pro',
  subscriptionStatus: 'active',
  isTrial: false,
  trialExpired: false,
  trialEndsAt: null,
  trialDaysLeft: 0,
  hasUsedTrial: true,
  orgId: 'org_1',
  orgName: 'Acme Studio',
  role: 'owner',
  isAdmin: true,
  seatsPurchased: 1,
  hasActiveSubscription: true,
  hasBillingCustomer: true,
  cancelAtPeriodEnd: false,
  currentPeriodEnd: null,
  workspaces: [
    {
      id: 'org_1',
      name: 'Acme Studio',
      type: 'personal',
      plan: 'pro',
      effectivePlan: 'pro',
      role: 'owner',
      seatsPurchased: 1,
    },
  ],
  cloudLimits: null,
  user: {
    id: 'usr_1',
    email: 'owner@acme.test',
    name: 'Alex Rivera',
    image: null,
  },
};

function sampleInvoice(over: Partial<Invoice> = {}): Invoice {
  const base = createBlankInvoice(DEFAULT_BUSINESS_PROFILE, 'INV-1001', {
    withSampleItem: true,
    now: new Date(2026, 11, 23),
  });
  return {
    ...base,
    id: '550e8400-e29b-41d4-a716-446655440000',
    clientName: 'Northwind Traders',
    clientEmail: 'ap@northwind.test',
    status: 'Sent',
    ...over,
  };
}

describe('R2a UI Cleanup — Milestone C Component & Portal Contracts', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('PublicEstimateApproveCard renders approver input + Approve button or Approved badge', async () => {
    const mod = await import('../../components/PublicEstimateApproveCard');
    const PublicEstimateApproveCard = mod.PublicEstimateApproveCard;

    const unapprovedHtml = renderToStaticMarkup(
      React.createElement(PublicEstimateApproveCard, {
        token: 'tok_estimate_1234567890',
        documentType: 'estimate',
        estimateApprovedAt: null,
        estimateApprovedBy: null,
      })
    );
    expect(unapprovedHtml).toContain('Approve Estimate');
    expect(unapprovedHtml).toMatch(/input[^>]+placeholder=/i);

    const approvedHtml = renderToStaticMarkup(
      React.createElement(PublicEstimateApproveCard, {
        token: 'tok_estimate_1234567890',
        documentType: 'estimate',
        estimateApprovedAt: '2026-12-23T12:00:00.000Z',
        estimateApprovedBy: 'Jordan Client',
      })
    );
    expect(approvedHtml).toContain('Approved');
    expect(approvedHtml).toContain('Jordan Client');
  });

  it('Public client portal (/i/[token]/page.tsx) wires deposit banner, remaining balance, 0%-fee clarity, and post-Paid reviewLinkUrl', () => {
    const portalSrc = readRepoFile('app/i/[token]/page.tsx');
    expect(portalSrc).toContain('PublicEstimateApproveCard');
    expect(portalSrc).toContain('depositRequired');
    expect(portalSrc).toContain('0% platform fee');
    expect(portalSrc).toContain('reviewLinkUrl');
    expect(portalSrc).toContain('Leave a Review');
  });

  it('PaymentsAndCreditsDrawer renders settlement summary, Record Payment, Issue Credit Note, and Convert Estimate to Invoice when open', () => {
    const html = renderToStaticMarkup(
      React.createElement(PaymentsAndCreditsDrawer, {
        open: true,
        onClose: vi.fn(),
        canManagePayments: true,
        canConvert: true,
        invoice: {
          id: '550e8400-e29b-41d4-a716-446655440000',
          invoiceNumber: 'EST-2026-01',
          status: 'Sent',
          currencyCode: 'USD',
          currencySymbol: '$',
          grandTotal: 500,
          amountPaid: 100,
          balanceDue: 400,
          documentType: 'estimate',
        },
      })
    );

    expect(html).toContain('Record Payment');
    expect(html).toContain('Issue Credit Note');
    expect(html).toContain('Convert Estimate to Invoice');
    expect(html).toContain('400.00');
  });

  it('InvoiceBuilder collapses Advanced / EU Compliance by default, auto-opens when active, and renders AR controls', () => {
    const collapsedHtml = renderToStaticMarkup(
      React.createElement(
        LanguageProvider,
        null,
        React.createElement(InvoiceBuilder, {
          initialInvoice: sampleInvoice({ reverseCharge: false, smallBusinessExempt: false }),
          businessProfile: DEFAULT_BUSINESS_PROFILE,
          clients: [],
          items: [],
          mode: 'cloud',
          planInfo: PRO_PLAN_INFO,
          onSaveInvoice: vi.fn(async (inv: Invoice) => inv),
          onSaveClient: vi.fn(async (c: Client) => c),
          onNewInvoice: vi.fn(),
        })
      )
    );

    expect(collapsedHtml).toContain('Advanced / EU Compliance');
    expect(collapsedHtml).not.toContain('§19 UStG');
    expect(collapsedHtml).not.toContain('XRechnung XML');
    // English-only UI: no invoice language picker, full multi-currency options retained
    expect(collapsedHtml).not.toContain('builder-invoice-language');
    expect(collapsedHtml).not.toContain('Deutsch (DE)');
    expect(collapsedHtml).toContain('builder-currency');
    expect(collapsedHtml).toContain('USD');
    expect(collapsedHtml).toContain('CAD');
    expect(collapsedHtml).toContain('GBP');
    expect(collapsedHtml).toContain('AUD');
    expect(collapsedHtml).toContain('EUR');

    // AR controls: inclusive/exclusive taxMode, withholding rate, deposit required, automated reminders
    expect(collapsedHtml).toMatch(/Tax Mode|Tax Inclusive|Inclusive/i);
    expect(collapsedHtml).toMatch(/Withholding/i);
    expect(collapsedHtml).toMatch(/Deposit Required/i);
    expect(collapsedHtml).toMatch(/Automated Reminders|Reminders/i);

    const expandedHtml = renderToStaticMarkup(
      React.createElement(
        LanguageProvider,
        null,
        React.createElement(InvoiceBuilder, {
          initialInvoice: sampleInvoice({ reverseCharge: true }),
          businessProfile: DEFAULT_BUSINESS_PROFILE,
          clients: [],
          items: [],
          mode: 'cloud',
          planInfo: PRO_PLAN_INFO,
          onSaveInvoice: vi.fn(async (inv: Invoice) => inv),
          onSaveClient: vi.fn(async (c: Client) => c),
          onNewInvoice: vi.fn(),
        })
      )
    );

    expect(expandedHtml).toContain('Advanced / EU Compliance');
    expect(expandedHtml).toContain('§19 UStG');
    expect(expandedHtml).toContain('XRechnung XML');
  });

  it('SavedInvoices renders Payments & Credits, Convert to Invoice, and Make Recurring for cloud invoices while keeping search/CSV', () => {
    const invoices = [
      sampleInvoice({
        id: '550e8400-e29b-41d4-a716-446655440001',
        invoiceNumber: 'INV-1001',
        documentType: 'invoice',
        status: 'Sent',
      }),
      sampleInvoice({
        id: '550e8400-e29b-41d4-a716-446655440002',
        invoiceNumber: 'EST-1002',
        documentType: 'estimate',
        status: 'Sent',
      }),
    ];

    const html = renderToStaticMarkup(
      React.createElement(
        LanguageProvider,
        null,
        React.createElement(SavedInvoices, {
          invoices,
          businessProfile: DEFAULT_BUSINESS_PROFILE,
          mode: 'cloud',
          planInfo: PRO_PLAN_INFO,
          onOpenInvoice: vi.fn(),
          onDuplicateInvoice: vi.fn(async () => ({})),
          onMarkAsPaid: vi.fn(async () => {}),
          onDeleteInvoice: vi.fn(async () => {}),
          onCreateNewClick: vi.fn(),
        })
      )
    );

    expect(html).toContain('Payments &amp; Credits');
    expect(html).toContain('Convert to Invoice');
    expect(html).toContain('Make Recurring');
    expect(html).toContain('INV-1001');
    expect(html).toContain('EST-1002');
    expect(html).toMatch(/Export CSV|CSV/i);
  });

  it('Header and AccountMenu render /dashboard link in cloud mode and Header has zero language <select>', () => {
    const headerHtml = renderToStaticMarkup(
      React.createElement(
        LanguageProvider,
        null,
        React.createElement(Header, {
          activeTab: 'builder',
          setActiveTab: vi.fn(),
          savedCount: 2,
          mode: 'cloud',
          planInfo: PRO_PLAN_INFO,
        })
      )
    );

    expect(headerHtml).toContain('href="/dashboard"');
    expect(headerHtml).toContain('Dashboard');
    expect(headerHtml).not.toMatch(/<select\b/);

    const accountMenuSrc = readRepoFile('components/AccountMenu.tsx');
    expect(accountMenuSrc).toContain('href="/dashboard"');
  });

  it('BusinessSettings renders optional HTTPS reviewLinkUrl field in cloud mode', () => {
    const html = renderToStaticMarkup(
      React.createElement(
        LanguageProvider,
        null,
        React.createElement(BusinessSettings, {
          profile: DEFAULT_BUSINESS_PROFILE,
          mode: 'cloud',
          planInfo: PRO_PLAN_INFO,
          onSaveProfile: vi.fn(async () => ({})),
          onClearProfile: vi.fn(async () => ({})),
        })
      )
    );

    expect(html).toMatch(/Review Link|reviewLinkUrl|https:\/\//i);
    expect(html).toMatch(/Leave a Review|Client Review Link/i);
    // English-only UI: no PDF language dropdown in settings, multi-currency selector retained
    expect(html).not.toContain('settings-default-language');
    expect(html).not.toContain('Deutsch (DE)');
    expect(html).toContain('USD');
    expect(html).toContain('CAD');
    expect(html).toContain('GBP');
    expect(html).toContain('AUD');
    expect(html).toContain('EUR');
  });
});
