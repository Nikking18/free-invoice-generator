import fs from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CompareIndexPage, { metadata as compareIndexMetadata } from '../../app/compare/page';
import PricingPage from '../../app/pricing/page';
import sitemap from '../../app/sitemap';
import {
  DELETE as CLIENT_STATEMENT_DELETE,
  GET as CLIENT_STATEMENT_GET,
  POST as CLIENT_STATEMENT_POST,
} from '../../app/api/v1/clients/[id]/statement/route';
import { GET as INVOICES_GET } from '../../app/api/v1/invoices/route';
import { GET as INVOICE_GET, PUT as INVOICE_PUT } from '../../app/api/v1/invoices/[id]/route';
import { POST as INVOICE_APPROVE_POST } from '../../app/api/v1/invoices/[id]/approve/route';
import { POST as RECURRING_POST } from '../../app/api/v1/recurring/route';
import {
  DELETE as RECURRING_DELETE,
  PATCH as RECURRING_PATCH,
} from '../../app/api/v1/recurring/[id]/route';
import { BusinessSettings } from '../../components/BusinessSettings';
import { ClientManagement } from '../../components/ClientManagement';
import { RecurringScheduleModal } from '../../components/RecurringScheduleModal';
import { SavedInvoices } from '../../components/SavedInvoices';
import { WorkspaceAuditLogPanel } from '../../components/WorkspaceAuditLogPanel';
import { COMPARISON_GUIDES } from '../comparisons';
import { LanguageProvider } from '../i18n/LanguageContext';
import { createBlankInvoice } from '../invoiceDefaults';
import { GUEST_PLAN_INFO, type WorkspacePlanInfo } from '../repo/types';
import { hasPermission } from '../roles';
import * as schema from '../server/db/schema';
import { resetRateLimitStoreForTests } from '../server/rateLimit';
import * as sessionMod from '../server/session';
import type { OrgContext } from '../server/session';
import { DEFAULT_BUSINESS_PROFILE } from '../storage';
import type { Client, Invoice } from '../types';
import { createTestDb, seedWorkspace, type TestDbHandle } from './helpers/testDb';

vi.mock('../auth-client', () => ({
  useSession: () => ({ data: null, isPending: false }),
}));

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
}));

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function jsonReq(url: string, method: string, body?: unknown, includeOrigin = true) {
  return new Request(url, {
    method,
    headers: {
      ...(includeOrigin ? { origin: 'http://localhost:3000' } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

function makePlanInfo(overrides: Partial<WorkspacePlanInfo>): WorkspacePlanInfo {
  return {
    ...GUEST_PLAN_INFO,
    mode: 'cloud',
    effectivePlan: 'business',
    subscriptionStatus: 'active',
    orgId: 'org-test-1',
    orgName: 'Acme Agency',
    role: 'owner',
    seatsPurchased: 3,
    hasActiveSubscription: true,
    ...overrides,
  };
}

function sampleInvoice(overrides: Partial<Invoice> = {}): Invoice {
  const base = createBlankInvoice(DEFAULT_BUSINESS_PROFILE, 'INV-2001');
  return {
    ...base,
    id: '550e8400-e29b-41d4-a716-446655440010',
    clientName: 'Client Co',
    status: 'Sent',
    grandTotal: 1200,
    balanceDue: 1200,
    ...overrides,
  };
}

describe('Business Governance, Pricing Copy, /compare Route & Free-Tier Gating Fixes', () => {
  let dbHandle: TestDbHandle | null = null;

  beforeEach(() => {
    resetRateLimitStoreForTests();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    resetRateLimitStoreForTests();
    if (dbHandle) {
      await dbHandle.close();
      dbHandle = null;
    }
  });

  // =========================================================================
  // 1. Real Approver Workflow (API + Serialization + UI)
  // =========================================================================
  describe('1. Approver workflow', () => {
    it('enforces RBAC, org isolation, CSRF, voided/empty-draft guards, audit logging, and re-approval after total edits', async () => {
      dbHandle = await createTestDb();
      const orgA = await seedWorkspace(dbHandle.db, {
        email: 'owner-a@approve.test',
        plan: 'business',
      });
      const orgB = await seedWorkspace(dbHandle.db, {
        email: 'owner-b@approve.test',
        plan: 'business',
      });

      const [sentInv, voidInv, emptyDraftInv, draftWithItem] = await dbHandle.db
        .insert(schema.invoices)
        .values([
          {
            organizationId: orgA.organization.id,
            createdByUserId: orgA.user.id,
            invoiceNumber: 'INV-APP-1',
            publicToken: 'tok_app_1_abcdefghij',
            status: 'Sent',
            issueDate: '2026-12-20',
            currencyCode: 'USD',
            currencySymbol: '$',
            clientSnapshot: { name: 'Alpha Corp', address: '1 Main St' },
            subtotalMu: 50000,
            grandTotalMu: 50000,
            balanceDueMu: 50000,
          },
          {
            organizationId: orgA.organization.id,
            createdByUserId: orgA.user.id,
            invoiceNumber: 'INV-APP-VOID',
            publicToken: 'tok_app_void_abcdefg',
            status: 'Cancelled',
            voidedAt: new Date(),
            voidReason: 'Duplicate',
            issueDate: '2026-12-20',
            currencyCode: 'USD',
            currencySymbol: '$',
            clientSnapshot: { name: 'Void Corp', address: '' },
            grandTotalMu: 10000,
            balanceDueMu: 0,
          },
          {
            organizationId: orgA.organization.id,
            createdByUserId: orgA.user.id,
            invoiceNumber: 'INV-APP-EMPTY',
            publicToken: 'tok_app_empty_abcdef',
            status: 'Draft',
            issueDate: '2026-12-20',
            currencyCode: 'USD',
            currencySymbol: '$',
            clientSnapshot: { name: 'Empty Draft', address: '' },
            grandTotalMu: 0,
            balanceDueMu: 0,
          },
          {
            organizationId: orgA.organization.id,
            createdByUserId: orgA.user.id,
            invoiceNumber: 'INV-APP-DRAFT',
            publicToken: 'tok_app_draft_abcdef',
            status: 'Draft',
            issueDate: '2026-12-20',
            currencyCode: 'USD',
            currencySymbol: '$',
            clientSnapshot: { name: 'Ready Draft', address: '' },
            subtotalMu: 25000,
            grandTotalMu: 25000,
            balanceDueMu: 25000,
          },
        ])
        .returning();

      await dbHandle.db.insert(schema.invoiceLineItems).values([
        {
          invoiceId: sentInv.id,
          organizationId: orgA.organization.id,
          position: 0,
          description: 'Consulting',
          quantityMilli: 1000,
          unitType: 'flat',
          unitPriceMu: 50000,
          discountMu: 0,
          taxable: false,
        },
        {
          invoiceId: draftWithItem.id,
          organizationId: orgA.organization.id,
          position: 0,
          description: 'Design Retainer',
          quantityMilli: 1000,
          unitType: 'flat',
          unitPriceMu: 25000,
          discountMu: 0,
          taxable: false,
        },
      ]);

      // Missing Origin -> 403 CSRF
      const csrfRes = await INVOICE_APPROVE_POST(
        jsonReq(`http://localhost:3000/api/v1/invoices/${sentInv.id}/approve`, 'POST', {}, false),
        { params: Promise.resolve({ id: sentInv.id }) }
      );
      expect(csrfRes.status).toBe(403);

      // Member & Viewer -> 403 forbidden
      for (const role of ['member', 'viewer'] as const) {
        const deniedCtx: OrgContext = { ...orgA, role };
        vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(deniedCtx);
        const res = await INVOICE_APPROVE_POST(
          jsonReq(`http://localhost:3000/api/v1/invoices/${sentInv.id}/approve`, 'POST', {}),
          { params: Promise.resolve({ id: sentInv.id }) }
        );
        expect(res.status, role).toBe(403);
      }

      // Cross-org -> 404 not_found
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce({
        ...orgB,
        role: 'approver',
      });
      const crossOrgRes = await INVOICE_APPROVE_POST(
        jsonReq(`http://localhost:3000/api/v1/invoices/${sentInv.id}/approve`, 'POST', {}),
        { params: Promise.resolve({ id: sentInv.id }) }
      );
      expect(crossOrgRes.status).toBe(404);

      // Voided/Cancelled -> 409 already_voided
      const approverA: OrgContext = {
        ...orgA,
        role: 'approver',
        user: { ...orgA.user, name: 'Morgan Approver' },
      };
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(approverA);
      const voidRes = await INVOICE_APPROVE_POST(
        jsonReq(`http://localhost:3000/api/v1/invoices/${voidInv.id}/approve`, 'POST', {}),
        { params: Promise.resolve({ id: voidInv.id }) }
      );
      expect(voidRes.status).toBe(409);

      // Empty draft with zero line items -> 400 validation_error
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(approverA);
      const emptyDraftRes = await INVOICE_APPROVE_POST(
        jsonReq(`http://localhost:3000/api/v1/invoices/${emptyDraftInv.id}/approve`, 'POST', {}),
        { params: Promise.resolve({ id: emptyDraftInv.id }) }
      );
      expect(emptyDraftRes.status).toBe(400);

      // Approver approves Sent invoice with note -> 200 & writes invoice.approved to audit_logs
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(approverA);
      const approveRes = await INVOICE_APPROVE_POST(
        jsonReq(`http://localhost:3000/api/v1/invoices/${sentInv.id}/approve`, 'POST', {
          note: 'Checked against PO #42',
        }),
        { params: Promise.resolve({ id: sentInv.id }) }
      );
      expect(approveRes.status).toBe(200);
      const approveBody = await approveRes.json();
      expect(approveBody.ok).toBe(true);
      expect(approveBody.approval).toMatchObject({
        invoiceId: sentInv.id,
        invoiceNumber: 'INV-APP-1',
        approvedByName: 'Morgan Approver',
        approvedByRole: 'approver',
        note: 'Checked against PO #42',
      });
      expect(approveBody.invoice.internalApprovedAt).toBeTruthy();
      expect(approveBody.invoice.internalApprovedBy).toBe('Morgan Approver');

      // Duplicate approval on unchanged invoice -> 409 conflict
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(approverA);
      const dupRes = await INVOICE_APPROVE_POST(
        jsonReq(`http://localhost:3000/api/v1/invoices/${sentInv.id}/approve`, 'POST', {}),
        { params: Promise.resolve({ id: sentInv.id }) }
      );
      expect(dupRes.status).toBe(409);

      // Accountant (invoice:privileged_state) can approve ready Draft invoice -> 200
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce({
        ...orgA,
        role: 'accountant',
      });
      const draftApproveRes = await INVOICE_APPROVE_POST(
        jsonReq(`http://localhost:3000/api/v1/invoices/${draftWithItem.id}/approve`, 'POST', {}),
        { params: Promise.resolve({ id: draftWithItem.id }) }
      );
      expect(draftApproveRes.status).toBe(200);

      // GET /api/v1/invoices and GET /api/v1/invoices/[id] expose approval status cleanly
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
      const listRes = await INVOICES_GET(new Request('http://localhost:3000/api/v1/invoices'));
      expect(listRes.status).toBe(200);
      const listJson = await listRes.json();
      const listedSent = listJson.invoices.find((i: Invoice) => i.id === sentInv.id);
      expect(listedSent.internalApprovedAt).toBeTruthy();
      expect(listedSent.internalApprovedBy).toBe('Morgan Approver');

      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
      const detailRes = await INVOICE_GET(
        new Request(`http://localhost:3000/api/v1/invoices/${sentInv.id}`),
        { params: Promise.resolve({ id: sentInv.id }) }
      );
      expect((await detailRes.json()).invoice.internalApprovedBy).toBe('Morgan Approver');

      // Editing Draft total invalidates prior approval so stale approval is never shown
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
      const putRes = await INVOICE_PUT(
        jsonReq(`http://localhost:3000/api/v1/invoices/${draftWithItem.id}`, 'PUT', {
          invoiceNumber: 'INV-APP-DRAFT',
          date: '2026-12-20',
          dueDate: '2027-01-05',
          paymentTerms: 'Net 15 Days',
          status: 'Draft',
          clientName: 'Ready Draft',
          clientAddress: '',
          projectTitle: '',
          poNumber: '',
          templateStyle: 'classic',
          invoiceLanguage: 'en',
          currencyCode: 'USD',
          currencySymbol: '$',
          invoiceDiscountType: 'flat',
          invoiceDiscountValue: 0,
          taxRate: 0,
          shippingFee: 0,
          amountPaid: 0,
          notes: '',
          paymentInstructions: '',
          terms: '',
          lineItems: [
            {
              id: 'li-changed',
              description: 'Expanded Retainer',
              quantity: 1,
              unitType: 'flat',
              unitPrice: 999,
              discount: 0,
              taxable: false,
            },
          ],
        }),
        { params: Promise.resolve({ id: draftWithItem.id }) }
      );
      expect(putRes.status).toBe(200);

      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
      const afterEditDetail = await (
        await INVOICE_GET(
          new Request(`http://localhost:3000/api/v1/invoices/${draftWithItem.id}`),
          { params: Promise.resolve({ id: draftWithItem.id }) }
        )
      ).json();
      expect(afterEditDetail.invoice.internalApprovedAt).toBeUndefined();

      // Re-approving after total change succeeds -> 200
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(approverA);
      const reApproveRes = await INVOICE_APPROVE_POST(
        jsonReq(`http://localhost:3000/api/v1/invoices/${draftWithItem.id}/approve`, 'POST', {}),
        { params: Promise.resolve({ id: draftWithItem.id }) }
      );
      expect(reApproveRes.status).toBe(200);

      // Audit logs recorded exact invoice.approved rows
      const approvalLogs = await dbHandle.db
        .select()
        .from(schema.auditLogs)
        .where(eq(schema.auditLogs.action, 'invoice.approved'));
      expect(approvalLogs).toHaveLength(3);
    });

    it('renders Approve button & Approved badge in SavedInvoices and clean Approver guidance in HomeWorkspaceClient', () => {
      const unapproved = sampleInvoice({
        id: '550e8400-e29b-41d4-a716-446655440021',
        invoiceNumber: 'INV-PENDING',
        status: 'Sent',
      });
      const approved = sampleInvoice({
        id: '550e8400-e29b-41d4-a716-446655440022',
        invoiceNumber: 'INV-SIGNEDOFF',
        status: 'Sent',
        internalApprovedAt: '2026-12-25T10:00:00.000Z',
        internalApprovedBy: 'Morgan Approver',
        internalApprovedByRole: 'approver',
      });

      const approverHtml = renderToStaticMarkup(
        React.createElement(
          LanguageProvider,
          null,
          React.createElement(SavedInvoices, {
            invoices: [unapproved, approved],
            businessProfile: DEFAULT_BUSINESS_PROFILE,
            mode: 'cloud',
            planInfo: makePlanInfo({ role: 'approver' }),
            onOpenInvoice: vi.fn(),
            onDuplicateInvoice: vi.fn(async () => ({})),
            onMarkAsPaid: vi.fn(async () => {}),
            onDeleteInvoice: vi.fn(async () => {}),
            onCreateNewClick: vi.fn(),
          })
        )
      );

      expect(approverHtml).toContain('Approve INV-PENDING');
      expect(approverHtml).not.toContain('Approve INV-SIGNEDOFF');
      expect(approverHtml).toContain('Approved');
      expect(approverHtml).not.toContain('Delete INV-PENDING');

      const viewerHtml = renderToStaticMarkup(
        React.createElement(
          LanguageProvider,
          null,
          React.createElement(SavedInvoices, {
            invoices: [unapproved, approved],
            businessProfile: DEFAULT_BUSINESS_PROFILE,
            mode: 'cloud',
            planInfo: makePlanInfo({ role: 'viewer' }),
            onOpenInvoice: vi.fn(),
            onDuplicateInvoice: vi.fn(async () => ({})),
            onMarkAsPaid: vi.fn(async () => {}),
            onDeleteInvoice: vi.fn(async () => {}),
            onCreateNewClick: vi.fn(),
          })
        )
      );
      expect(viewerHtml).not.toContain('Approve INV-PENDING');
      expect(viewerHtml).toContain('Approved');

      const homeSrc = readRepoFile('components/HomeWorkspaceClient.tsx');
      expect(homeSrc).toContain("ws.planInfo.role === 'approver'");
      expect(homeSrc).toContain('Approver access');
      expect(homeSrc).toContain('Open Saved Invoices');
    });
  });

  // =========================================================================
  // 2. Workspace Audit Log UI
  // =========================================================================
  describe('2. Workspace Audit Log UI', () => {
    it('renders WorkspaceAuditLogPanel cleanly and wires it in /settings/team strictly for audit:read roles', () => {
      const panelHtml = renderToStaticMarkup(
        React.createElement(WorkspaceAuditLogPanel, {
          organizationId: 'org-audit-1',
          organizationName: 'Acme Studio',
          members: [{ userId: 'u1', name: 'Alex Owner', email: 'alex@acme.test' }],
        })
      );

      expect(panelHtml).toContain('Audit Log');
      expect(panelHtml).toContain('Acme Studio');
      expect(panelHtml).toContain('audit-log-entity-filter');
      expect(panelHtml).toContain('Invoices');
      expect(panelHtml).toContain('Recurring schedules');

      const panelSrc = readRepoFile('components/WorkspaceAuditLogPanel.tsx');
      expect(panelSrc).toContain('/api/v1/audit-logs');
      expect(panelSrc).toContain('nextCursor');
      expect(panelSrc).toContain('Load more events');

      const teamPageSrc = readRepoFile('app/settings/team/page.tsx');
      expect(teamPageSrc).toContain('WorkspaceAuditLogPanel');
      expect(teamPageSrc).toContain("hasPermission(team.role, 'audit:read')");

      // Confirm exact RBAC matrix: owner, admin, accountant only
      expect(hasPermission('owner', 'audit:read')).toBe(true);
      expect(hasPermission('admin', 'audit:read')).toBe(true);
      expect(hasPermission('accountant', 'audit:read')).toBe(true);
      expect(hasPermission('approver', 'audit:read')).toBe(false);
      expect(hasPermission('member', 'audit:read')).toBe(false);
      expect(hasPermission('viewer', 'audit:read')).toBe(false);
    });
  });

  // =========================================================================
  // 3. /pricing 6-Role Copy Parity
  // =========================================================================
  describe('3. /pricing 6-role copy parity', () => {
    it('matches / and /llms.txt (6 roles + up to 5 free Accountant & Approver seats) with zero stale 4-role copy or Stripe leaks', () => {
      const pricingHtml = renderToStaticMarkup(React.createElement(PricingPage));
      expect(pricingHtml).toContain('6 roles: Owner, Admin, Member, Viewer, Accountant &amp; Approver');
      expect(pricingHtml).toContain('up to 5 free Accountant &amp; Approver seats');
      expect(pricingHtml).toContain('Invoice approval workflow &amp; workspace Audit Logs');
      expect(pricingHtml).not.toContain('Viewer (Accountant)');
      expect(pricingHtml).not.toContain('Accountant Viewer');
      expect(pricingHtml).not.toMatch(/stripe/i);
    });
  });

  // =========================================================================
  // 4. /compare Route (No More 404)
  // =========================================================================
  describe('4. /compare index route', () => {
    it('renders all COMPARISON_GUIDES with OG/Twitter metadata, sitemap entry, and zero Stripe mentions', () => {
      expect(compareIndexMetadata.alternates?.canonical).toBe(
        'https://www.freeinvoice.live/compare'
      );
      expect(compareIndexMetadata.openGraph?.images).toBeTruthy();
      expect(compareIndexMetadata.twitter?.images).toBeTruthy();

      const html = renderToStaticMarkup(React.createElement(CompareIndexPage));
      for (const guide of COMPARISON_GUIDES) {
        expect(html).toContain(`/compare/${guide.slug}`);
        expect(html).toContain(guide.competitorName);
      }
      expect(html).toContain('/alternatives');
      expect(html).toContain('/builder');
      expect(html).toContain('BreadcrumbList');
      expect(html).toContain('ItemList');
      expect(html).not.toMatch(/stripe/i);

      const entries = sitemap();
      expect(entries.some((e) => e.url === 'https://www.freeinvoice.live/compare')).toBe(true);
    });
  });

  // =========================================================================
  // 5. Guest/Free UX & Pro/Business Gating
  // =========================================================================
  describe('5. Guest/Free UX & Pro/Business gating', () => {
    it('disables and badges Invoice Prefix & Brand Accent Color in BusinessSettings for Guest/Free and unlocks on Pro', () => {
      const customProfile = {
        ...DEFAULT_BUSINESS_PROFILE,
        brandAccentColor: '#123456',
        invoiceNumberPrefix: 'ACME-',
      };

      for (const plan of ['guest', 'free'] as const) {
        const html = renderToStaticMarkup(
          React.createElement(
            LanguageProvider,
            null,
            React.createElement(BusinessSettings, {
              profile: customProfile,
              mode: plan === 'guest' ? 'guest' : 'cloud',
              planInfo:
                plan === 'guest'
                  ? GUEST_PLAN_INFO
                  : makePlanInfo({ effectivePlan: 'free', role: 'owner' }),
              onSaveProfile: vi.fn(async () => ({})),
              onClearProfile: vi.fn(async () => ({})),
            })
          )
        );
        expect(html, `${plan} prefix disabled`).toMatch(
          /<input[^>]*id="settings-invoice-prefix"[^>]*disabled=""/
        );
        expect(html, `${plan} color picker disabled`).toMatch(
          /<input[^>]*id="settings-brand-accent-picker"[^>]*disabled=""/
        );
        expect(html, `${plan} hex input disabled`).toMatch(
          /<input[^>]*id="settings-brand-accent-hex"[^>]*disabled=""/
        );
        // Live mini preview falls back to #111827 instead of custom #123456
        expect(html, `${plan} does not preview custom accent`).not.toContain(
          '#123456'
        );
        expect(html, `${plan} links to Pro pricing`).toContain('/pricing?plan=pro');
      }

      const proHtml = renderToStaticMarkup(
        React.createElement(
          LanguageProvider,
          null,
          React.createElement(BusinessSettings, {
            profile: customProfile,
            mode: 'cloud',
            planInfo: makePlanInfo({ effectivePlan: 'pro', role: 'owner' }),
            onSaveProfile: vi.fn(async () => ({})),
            onClearProfile: vi.fn(async () => ({})),
          })
        )
      );
      expect(proHtml).not.toMatch(/<input[^>]*id="settings-invoice-prefix"[^>]*disabled=""/);
      expect(proHtml).not.toMatch(/<input[^>]*id="settings-brand-accent-hex"[^>]*disabled=""/);
      expect(proHtml).toContain('value="ACME-"');
      expect(proHtml).toContain('background-color:#123456');
    });

    it('gates Client Statements API to Pro/Business (allowing Free DELETE revoke) and badges Statement in ClientManagement', async () => {
      dbHandle = await createTestDb();
      const freeOrg = await seedWorkspace(dbHandle.db, {
        email: 'stmt-free@test.local',
        plan: 'free',
      });
      const proOrg = await seedWorkspace(dbHandle.db, {
        email: 'stmt-pro@test.local',
        plan: 'pro',
      });

      const [freeClient] = await dbHandle.db
        .insert(schema.clients)
        .values({
          organizationId: freeOrg.organization.id,
          name: 'Free Client',
          statementToken: 'tok_legacy_downgraded_stmt_1234',
        })
        .returning();

      const [proClient] = await dbHandle.db
        .insert(schema.clients)
        .values({
          organizationId: proOrg.organization.id,
          name: 'Pro Client',
        })
        .returning();

      // Free GET -> 403 plan_required
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(freeOrg);
      const freeGet = await CLIENT_STATEMENT_GET(
        new Request(`http://localhost:3000/api/v1/clients/${freeClient.id}/statement`),
        { params: Promise.resolve({ id: freeClient.id }) }
      );
      expect(freeGet.status).toBe(403);
      expect((await freeGet.json()).error).toBe('plan_required');

      // Free POST -> 403 plan_required
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(freeOrg);
      const freePost = await CLIENT_STATEMENT_POST(
        jsonReq(`http://localhost:3000/api/v1/clients/${freeClient.id}/statement`, 'POST', {}),
        { params: Promise.resolve({ id: freeClient.id }) }
      );
      expect(freePost.status).toBe(403);
      expect((await freePost.json()).error).toBe('plan_required');

      // Downgraded Free org can still DELETE to revoke an old public statement link -> 200
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(freeOrg);
      const freeRevoke = await CLIENT_STATEMENT_DELETE(
        jsonReq(`http://localhost:3000/api/v1/clients/${freeClient.id}/statement`, 'DELETE'),
        { params: Promise.resolve({ id: freeClient.id }) }
      );
      expect(freeRevoke.status).toBe(200);

      // Pro POST & GET succeed -> 200
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(proOrg);
      const proPost = await CLIENT_STATEMENT_POST(
        jsonReq(`http://localhost:3000/api/v1/clients/${proClient.id}/statement`, 'POST', {}),
        { params: Promise.resolve({ id: proClient.id }) }
      );
      expect(proPost.status).toBe(200);

      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(proOrg);
      const proGet = await CLIENT_STATEMENT_GET(
        new Request(`http://localhost:3000/api/v1/clients/${proClient.id}/statement`),
        { params: Promise.resolve({ id: proClient.id }) }
      );
      expect(proGet.status).toBe(200);

      // UI check: ClientManagement badges Statement with Pro on Free, unlocks on Pro
      const sampleClient: Client = {
        id: freeClient.id,
        name: 'Acme Client',
        email: 'billing@acme.test',
        address: '123 Main St',
        createdAt: '2026-12-20T00:00:00.000Z',
        updatedAt: '2026-12-20T00:00:00.000Z',
      };

      const freeClientHtml = renderToStaticMarkup(
        React.createElement(
          LanguageProvider,
          null,
          React.createElement(ClientManagement, {
            clients: [sampleClient],
            mode: 'cloud',
            planInfo: makePlanInfo({ effectivePlan: 'free', role: 'owner' }),
            onSaveClient: vi.fn(async () => {}),
            onDeleteClient: vi.fn(async () => {}),
            onCreateInvoiceForClient: vi.fn(),
          })
        )
      );
      expect(freeClientHtml).toContain('Statement');
      expect(freeClientHtml).toContain('>Pro<');

      const proClientHtml = renderToStaticMarkup(
        React.createElement(
          LanguageProvider,
          null,
          React.createElement(ClientManagement, {
            clients: [sampleClient],
            mode: 'cloud',
            planInfo: makePlanInfo({ effectivePlan: 'pro', role: 'owner' }),
            onSaveClient: vi.fn(async () => {}),
            onDeleteClient: vi.fn(async () => {}),
            onCreateInvoiceForClient: vi.fn(),
          })
        )
      );
      expect(proClientHtml).toContain('Statement');
      expect(proClientHtml).not.toContain('>Pro<');
    });

    it('gates Recurring Schedules POST/PATCH to Pro/Business (allowing Free pause/delete) and updates RecurringScheduleModal', async () => {
      dbHandle = await createTestDb();
      const freeOrg = await seedWorkspace(dbHandle.db, {
        email: 'rec-free@test.local',
        plan: 'free',
      });
      const proOrg = await seedWorkspace(dbHandle.db, {
        email: 'rec-pro@test.local',
        plan: 'pro',
      });

      const [freeInv] = await dbHandle.db
        .insert(schema.invoices)
        .values({
          organizationId: freeOrg.organization.id,
          createdByUserId: freeOrg.user.id,
          invoiceNumber: 'INV-REC-FREE',
          publicToken: 'tok_rec_free_0000001',
          status: 'Sent',
          issueDate: '2026-12-20',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Free Client', address: '' },
          grandTotalMu: 10000,
          balanceDueMu: 10000,
        })
        .returning();

      const [proInv] = await dbHandle.db
        .insert(schema.invoices)
        .values({
          organizationId: proOrg.organization.id,
          createdByUserId: proOrg.user.id,
          invoiceNumber: 'INV-REC-PRO',
          publicToken: 'tok_rec_pro_00000001',
          status: 'Sent',
          issueDate: '2026-12-20',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Pro Client', address: '' },
          grandTotalMu: 10000,
          balanceDueMu: 10000,
        })
        .returning();

      // Free POST with autoSend: false -> 403 plan_required
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(freeOrg);
      const freePost = await RECURRING_POST(
        jsonReq('http://localhost:3000/api/v1/recurring', 'POST', {
          sourceInvoiceId: freeInv.id,
          frequency: 'monthly',
          autoSend: false,
        })
      );
      expect(freePost.status).toBe(403);
      expect((await freePost.json()).error).toBe('plan_required');

      // Pre-existing schedule on downgraded Free org: resume blocked (403), pause & delete allowed (200)
      const [legacySched] = await dbHandle.db
        .insert(schema.recurringSchedules)
        .values({
          organizationId: freeOrg.organization.id,
          sourceInvoiceId: freeInv.id,
          frequency: 'monthly',
          nextRunDate: '2027-01-01',
          autoSend: false,
          active: false,
        })
        .returning();

      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(freeOrg);
      const resumeRes = await RECURRING_PATCH(
        jsonReq(`http://localhost:3000/api/v1/recurring/${legacySched.id}`, 'PATCH', {
          active: true,
        }),
        { params: Promise.resolve({ id: legacySched.id }) }
      );
      expect(resumeRes.status).toBe(403);

      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(freeOrg);
      const pauseRes = await RECURRING_PATCH(
        jsonReq(`http://localhost:3000/api/v1/recurring/${legacySched.id}`, 'PATCH', {
          active: false,
        }),
        { params: Promise.resolve({ id: legacySched.id }) }
      );
      expect(pauseRes.status).toBe(200);

      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(freeOrg);
      const deleteRes = await RECURRING_DELETE(
        jsonReq(`http://localhost:3000/api/v1/recurring/${legacySched.id}`, 'DELETE'),
        { params: Promise.resolve({ id: legacySched.id }) }
      );
      expect(deleteRes.status).toBe(200);

      // Pro POST succeeds -> 201
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(proOrg);
      const proPost = await RECURRING_POST(
        jsonReq('http://localhost:3000/api/v1/recurring', 'POST', {
          sourceInvoiceId: proInv.id,
          frequency: 'monthly',
          autoSend: false,
        })
      );
      expect(proPost.status).toBe(201);

      // UI check: RecurringScheduleModal shows Pro upgrade callout and disables submit on Free
      const freeModalHtml = renderToStaticMarkup(
        React.createElement(RecurringScheduleModal, {
          open: true,
          onClose: vi.fn(),
          invoice: sampleInvoice(),
          planInfo: makePlanInfo({ effectivePlan: 'free', role: 'owner' }),
        })
      );
      expect(freeModalHtml).toContain('Pro or Business Plan Required');
      expect(freeModalHtml).toContain('/pricing?plan=pro');
      expect(freeModalHtml).not.toContain('Invoices still generate as Drafts');

      const proModalHtml = renderToStaticMarkup(
        React.createElement(RecurringScheduleModal, {
          open: true,
          onClose: vi.fn(),
          invoice: sampleInvoice(),
          planInfo: makePlanInfo({ effectivePlan: 'pro', role: 'owner' }),
        })
      );
      expect(proModalHtml).not.toContain('Pro or Business Plan Required');
    });
  });
});
