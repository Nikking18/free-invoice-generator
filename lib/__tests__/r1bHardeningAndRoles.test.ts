import { randomBytes } from 'node:crypto';
import { and, count, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PATCH as ADMIN_WORKSPACE_PATCH } from '../../app/api/admin/workspaces/[id]/route';
import { POST as BILLING_CANCEL_POST } from '../../app/api/billing/cancel/route';
import { POST as BILLING_SEATS_POST } from '../../app/api/billing/seats/route';
import { POST as BILLING_SYNC_POST } from '../../app/api/billing/sync/route';
import { GET as AUDIT_LOGS_GET } from '../../app/api/v1/audit-logs/route';
import { GET as CLIENTS_GET, POST as CLIENTS_POST } from '../../app/api/v1/clients/route';
import {
  DELETE as INVOICE_DELETE,
  GET as INVOICE_GET,
  PATCH as INVOICE_PATCH,
  PUT as INVOICE_PUT,
} from '../../app/api/v1/invoices/[id]/route';
import { GET as INVOICES_GET, POST as INVOICES_POST } from '../../app/api/v1/invoices/route';
import { POST as INVOICE_VOID_POST } from '../../app/api/v1/invoices/[id]/void/route';
import { GET as ITEMS_GET, POST as ITEMS_POST } from '../../app/api/v1/items/route';
import { POST as MIGRATION_IMPORT_POST } from '../../app/api/v1/migration/import/route';
import { DELETE as PROFILE_DELETE, PUT as PROFILE_PUT } from '../../app/api/v1/profile/route';
import { GET as TEAM_GET } from '../../app/api/v1/team/route';
import { POST as INVITE_POST } from '../../app/api/v1/team/invitations/route';
import { POST as INVITE_ACCEPT_POST } from '../../app/api/v1/team/invitations/[id]/accept/route';
import { PATCH as MEMBER_PATCH } from '../../app/api/v1/team/members/[id]/route';
import { setBillingProviderForTests } from '../billing/dodo';
import type { BillingProvider } from '../billing/provider';
import * as adminMod from '../server/admin';
import * as auditMod from '../server/audit';
import { redactAuditDiff } from '../server/audit';
import * as schema from '../server/db/schema';
import {
  ALLOWED_STATUS_TRANSITIONS,
  validateInvoiceStatusAndPayment,
} from '../server/invoiceStatus';
import {
  FREE_SEAT_ROLES,
  INVITABLE_ROLES,
  ORG_ROLES,
  PAID_SEAT_ROLES,
  ROLE_LABELS,
  ROLE_PERMISSIONS,
  hasPermission,
  isFreeSeatRole,
  isReadOnlyRole,
} from '../server/permissions';
import { resetRateLimitStoreForTests } from '../server/rateLimit';
import * as sessionMod from '../server/session';
import type { OrgContext, OrgRole } from '../server/session';
import * as storageMod from '../server/storage';
import { createTestDb, seedWorkspace, type TestDbHandle } from './helpers/testDb';

function baseInvoiceBody(overrides: Record<string, unknown> = {}) {
  return {
    invoiceNumber: `INV-R1B-${randomBytes(3).toString('hex')}`,
    date: '2026-12-23',
    dueDate: '2027-01-07',
    status: 'Draft',
    clientName: 'Acme Corp',
    clientAddress: '1 Main St',
    lineItems: [{ description: 'Design', quantity: 1, unitType: 'flat', unitPrice: 200 }],
    ...overrides,
  };
}

function makeRoleCtx(base: OrgContext, role: OrgRole, userId = base.user.id): OrgContext {
  return {
    ...base,
    user: { ...base.user, id: userId },
    role,
  };
}

function makeReq(url: string, method: string, body?: unknown): Request {
  return new Request(url, {
    method,
    headers: {
      origin: 'http://localhost:3000',
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

describe('R1b T-R1b-01 & T-R1b-02: Hardening Bundle, 6 Roles & Free-Seat Accounting', () => {
  let dbHandle: TestDbHandle | null = null;

  beforeEach(() => {
    resetRateLimitStoreForTests();
    setBillingProviderForTests(null);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    resetRateLimitStoreForTests();
    setBillingProviderForTests(null);
    if (dbHandle) {
      await dbHandle.close();
      dbHandle = null;
    }
  });

  // 1. PAN redaction regex fix
  it('redacts pan / PAN / card_pan / card-pan without redacting company / expanded / panel', () => {
    const clean = redactAuditDiff({
      company: 'Acme Inc',
      expanded: true,
      panel: 'billing',
      span: 'full',
      pan: 'ABCDE1234F',
      PAN: 'ZYXWV9876A',
      card_pan: '4111111111111111',
      'card-pan': '5500000000000004',
      nested: {
        companyName: 'Widget Co',
        pan_last4: '1111',
      },
    }) as Record<string, unknown>;

    expect(clean.company).toBe('Acme Inc');
    expect(clean.expanded).toBe(true);
    expect(clean.panel).toBe('billing');
    expect(clean.span).toBe('full');
    expect(clean.pan).toBe('[REDACTED]');
    expect(clean.PAN).toBe('[REDACTED]');
    expect(clean.card_pan).toBe('[REDACTED]');
    expect(clean['card-pan']).toBe('[REDACTED]');
    const nested = clean.nested as Record<string, unknown>;
    expect(nested.companyName).toBe('Widget Co');
    expect(nested.pan_last4).toBe('[REDACTED]');
  });

  // 2. Transactional audit log rollback proofs
  it('rolls back admin workspace mutation when writeAuditLog fails inside transaction', async () => {
    dbHandle = await createTestDb();
    const targetCtx = await seedWorkspace(dbHandle.db, { email: 'tx-admin@r1b.test', plan: 'free' });

    const mockAdmin = {
      user: {
        id: targetCtx.user.id,
        email: adminMod.SUPER_ADMIN_EMAIL,
        emailVerified: true,
        name: 'Super Admin',
        image: null,
        trialClaimedAt: null,
        activeOrganizationId: null,
      },
      sessionId: null,
      provider: 'clerk' as const,
    };

    // Action 1: set_plan
    vi.spyOn(adminMod, 'requireAdminContext').mockResolvedValueOnce(mockAdmin);
    vi.spyOn(auditMod, 'writeAuditLog').mockRejectedValueOnce(new Error('audit boom plan'));
    const planRes = await ADMIN_WORKSPACE_PATCH(
      makeReq(`http://localhost:3000/api/admin/workspaces/${targetCtx.organization.id}`, 'PATCH', {
        action: 'set_plan',
        plan: 'pro',
      }),
      { params: Promise.resolve({ id: targetCtx.organization.id }) }
    );
    expect(planRes.status).toBe(500);
    const [afterPlan] = await dbHandle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, targetCtx.organization.id));
    expect(afterPlan.plan).toBe('free');

    // Action 2: set_email_pause
    vi.spyOn(adminMod, 'requireAdminContext').mockResolvedValueOnce(mockAdmin);
    vi.spyOn(auditMod, 'writeAuditLog').mockRejectedValueOnce(new Error('audit boom pause'));
    const pauseRes = await ADMIN_WORKSPACE_PATCH(
      makeReq(`http://localhost:3000/api/admin/workspaces/${targetCtx.organization.id}`, 'PATCH', {
        action: 'set_email_pause',
        paused: true,
        reason: 'Boom',
      }),
      { params: Promise.resolve({ id: targetCtx.organization.id }) }
    );
    expect(pauseRes.status).toBe(500);
    const [afterPause] = await dbHandle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, targetCtx.organization.id));
    expect(afterPause.emailSendingPaused).toBe(false);

    // Action 3: reset_monthly_quota
    await dbHandle.db.insert(schema.usageMonthly).values({
      organizationId: targetCtx.organization.id,
      month: new Date().toISOString().slice(0, 7),
      pdfExportsCount: 7,
      emailsSentCount: 0,
    });
    vi.spyOn(adminMod, 'requireAdminContext').mockResolvedValueOnce(mockAdmin);
    vi.spyOn(auditMod, 'writeAuditLog').mockRejectedValueOnce(new Error('audit boom quota'));
    const quotaRes = await ADMIN_WORKSPACE_PATCH(
      makeReq(`http://localhost:3000/api/admin/workspaces/${targetCtx.organization.id}`, 'PATCH', {
        action: 'reset_monthly_quota',
      }),
      { params: Promise.resolve({ id: targetCtx.organization.id }) }
    );
    expect(quotaRes.status).toBe(500);
    const [afterQuota] = await dbHandle.db
      .select()
      .from(schema.usageMonthly)
      .where(eq(schema.usageMonthly.organizationId, targetCtx.organization.id));
    expect(afterQuota.pdfExportsCount).toBe(7);

    const audits = await dbHandle.db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.organizationId, targetCtx.organization.id));
    expect(audits).toHaveLength(0);
  });

  it('rolls back billing cancel/seats and profile PUT/DELETE (and skips logo delete) when writeAuditLog fails', async () => {
    dbHandle = await createTestDb();
    const ownerCtx = await seedWorkspace(dbHandle.db, { email: 'tx-billing@r1b.test', plan: 'business' });
    await dbHandle.db
      .update(schema.organization)
      .set({
        seatsPurchased: 3,
        billingProvider: 'dodo',
        billingCustomerId: 'cus_tx_1',
        billingSubscriptionId: 'sub_tx_1',
        subscriptionStatus: 'active',
        billingInterval: 'month',
        cancelAtPeriodEnd: false,
      })
      .where(eq(schema.organization.id, ownerCtx.organization.id));
    const [bizOrg] = await dbHandle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, ownerCtx.organization.id));
    const bizCtx: OrgContext = { ...ownerCtx, organization: bizOrg };

    const mockProvider: BillingProvider = {
      providerName: 'dodo',
      isConfigured: () => true,
      createCheckoutSession: async () => ({ url: '', sessionId: '' }),
      createPortalSession: async () => ({ url: '' }),
      updateSubscriptionSeats: async ({ totalSeats }) => ({
        seatsPurchased: totalSeats,
        seatItemId: 'adn_seat_mo',
      }),
      cancelSubscriptionAtPeriodEnd: async () => ({
        provider: 'dodo',
        organizationId: bizOrg.id,
        customerId: 'cus_tx_1',
        subscriptionId: 'sub_tx_1',
        plan: 'business',
        subscriptionStatus: 'active',
        billingInterval: 'month',
        seatsPurchased: 3,
        seatItemId: null,
        currentPeriodEnd: new Date('2027-01-23T00:00:00.000Z'),
        cancelAtPeriodEnd: true,
      }),
      applySubscriptionDiscount: async () => {},
      retrieveCheckoutSession: async () => null,
      verifyAndParseWebhook: async () => ({
        id: 'evt_noop',
        provider: 'dodo',
        type: 'noop',
        kind: 'ignored',
      }),
    };
    setBillingProviderForTests(mockProvider);

    // billing/cancel rollback
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(bizCtx);
    vi.spyOn(auditMod, 'writeAuditLog').mockRejectedValueOnce(new Error('audit boom cancel'));
    expect(
      (
        await BILLING_CANCEL_POST(
          makeReq('http://localhost:3000/api/billing/cancel', 'POST', { action: 'cancel' })
        )
      ).status
    ).toBe(500);
    const [afterCancel] = await dbHandle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, bizOrg.id));
    expect(afterCancel.cancelAtPeriodEnd).toBe(false);

    // billing/seats rollback
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(bizCtx);
    vi.spyOn(auditMod, 'writeAuditLog').mockRejectedValueOnce(new Error('audit boom seats'));
    expect(
      (
        await BILLING_SEATS_POST(
          makeReq('http://localhost:3000/api/billing/seats', 'POST', { seats: 5 })
        )
      ).status
    ).toBe(500);
    const [afterSeats] = await dbHandle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, bizOrg.id));
    expect(afterSeats.seatsPurchased).toBe(3);

    // profile PUT + DELETE rollback must NOT delete object-storage logo
    await dbHandle.db
      .update(schema.businessProfiles)
      .set({ name: 'Original Brand', logoStorageKey: 'logos/org/keep.png' })
      .where(eq(schema.businessProfiles.organizationId, bizOrg.id));

    const deleteLogoSpy = vi.fn(async () => {});
    vi.spyOn(storageMod, 'getObjectStorage').mockReturnValue({
      provider: 'local-dev',
      put: async () => {},
      get: async () => null,
      delete: deleteLogoSpy,
    });

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(bizCtx);
    vi.spyOn(auditMod, 'writeAuditLog').mockRejectedValueOnce(new Error('audit boom profile put'));
    expect(
      (
        await PROFILE_PUT(
          makeReq('http://localhost:3000/api/v1/profile', 'PUT', {
            name: 'Should Roll Back',
            clearLogo: true,
          })
        )
      ).status
    ).toBe(500);
    expect(deleteLogoSpy).not.toHaveBeenCalled();
    const [afterPut] = await dbHandle.db
      .select()
      .from(schema.businessProfiles)
      .where(eq(schema.businessProfiles.organizationId, bizOrg.id));
    expect(afterPut.name).toBe('Original Brand');
    expect(afterPut.logoStorageKey).toBe('logos/org/keep.png');

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(bizCtx);
    vi.spyOn(auditMod, 'writeAuditLog').mockRejectedValueOnce(new Error('audit boom profile del'));
    expect(
      (await PROFILE_DELETE(makeReq('http://localhost:3000/api/v1/profile', 'DELETE'))).status
    ).toBe(500);
    expect(deleteLogoSpy).not.toHaveBeenCalled();
    const [afterDel] = await dbHandle.db
      .select()
      .from(schema.businessProfiles)
      .where(eq(schema.businessProfiles.organizationId, bizOrg.id));
    expect(afterDel.logoStorageKey).toBe('logos/org/keep.png');

    // billing/sync delegates audit logging into syncOrgFromCheckoutSession transaction
    const syncSnapshot = {
      provider: 'dodo' as const,
      organizationId: bizOrg.id,
      customerId: 'cus_tx_1',
      subscriptionId: 'sub_tx_sync',
      plan: 'pro' as const,
      subscriptionStatus: 'active' as const,
      billingInterval: 'month' as const,
      seatsPurchased: 1,
      seatItemId: null,
      currentPeriodEnd: new Date('2027-01-23T00:00:00.000Z'),
      cancelAtPeriodEnd: false,
    };
    setBillingProviderForTests({
      ...mockProvider,
      retrieveCheckoutSession: async () => syncSnapshot,
    });
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(bizCtx);
    vi.spyOn(auditMod, 'writeAuditLog').mockRejectedValueOnce(new Error('audit boom sync'));
    expect(
      (
        await BILLING_SYNC_POST(
          makeReq('http://localhost:3000/api/billing/sync', 'POST', {
            sessionId: 'sub_tx_sync',
          })
        )
      ).status
    ).toBe(500);
    const [afterSync] = await dbHandle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, bizOrg.id));
    expect(afterSync.billingSubscriptionId).toBe('sub_tx_1');
  });

  // 3. Cursor pagination + role RBAC on GET /api/v1/audit-logs
  it('paginates audit_logs deterministically via cursor, isolates orgs, and enforces owner/admin/accountant only', async () => {
    dbHandle = await createTestDb();
    const ownerCtx = await seedWorkspace(dbHandle.db, { email: 'audit@r1b.test', plan: 'business' });
    const otherCtx = await seedWorkspace(dbHandle.db, { email: 'other@r1b.test', plan: 'business' });

    const sameTs = new Date('2026-12-23T10:00:00.000Z');
    await dbHandle.db.insert(schema.auditLogs).values([
      {
        organizationId: ownerCtx.organization.id,
        actorUserId: ownerCtx.user.id,
        action: 'ev.1',
        entityType: 'invoice',
        entityId: '1',
        createdAt: new Date('2026-12-23T09:00:00.000Z'),
      },
      {
        organizationId: ownerCtx.organization.id,
        actorUserId: ownerCtx.user.id,
        action: 'ev.2',
        entityType: 'invoice',
        entityId: '2',
        createdAt: sameTs,
      },
      {
        organizationId: ownerCtx.organization.id,
        actorUserId: ownerCtx.user.id,
        action: 'ev.3',
        entityType: 'invoice',
        entityId: '3',
        createdAt: sameTs,
      },
      {
        organizationId: ownerCtx.organization.id,
        actorUserId: ownerCtx.user.id,
        action: 'ev.4',
        entityType: 'invoice',
        entityId: '4',
        createdAt: new Date('2026-12-23T11:00:00.000Z'),
      },
      {
        organizationId: ownerCtx.organization.id,
        actorUserId: ownerCtx.user.id,
        action: 'ev.5',
        entityType: 'invoice',
        entityId: '5',
        createdAt: new Date('2026-12-23T12:00:00.000Z'),
      },
      {
        organizationId: otherCtx.organization.id,
        actorUserId: otherCtx.user.id,
        action: 'other.secret',
        entityType: 'invoice',
        entityId: '999',
        createdAt: new Date('2026-12-23T13:00:00.000Z'),
      },
    ]);

    const seenIds = new Set<string>();
    const seenActions: string[] = [];
    let cursor: string | null = null;
    let pages = 0;

    do {
      pages += 1;
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ownerCtx);
      const url = new URL('http://localhost:3000/api/v1/audit-logs?limit=2');
      if (cursor) url.searchParams.set('cursor', cursor);
      const res = await AUDIT_LOGS_GET(new Request(url.toString()));
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        auditLogs: Array<{ id: string; action: string }>;
        nextCursor: string | null;
      };
      for (const row of body.auditLogs) {
        expect(seenIds.has(row.id)).toBe(false);
        seenIds.add(row.id);
        seenActions.push(row.action);
      }
      cursor = body.nextCursor;
    } while (cursor && pages < 10);

    expect(pages).toBe(3);
    expect(seenActions).toHaveLength(5);
    expect(seenActions[0]).toBe('ev.5');
    expect(seenActions[4]).toBe('ev.1');
    expect(seenActions).not.toContain('other.secret');

    // Invalid cursor -> 400
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ownerCtx);
    expect(
      (await AUDIT_LOGS_GET(new Request('http://localhost:3000/api/v1/audit-logs?cursor=not-valid')))
        .status
    ).toBe(400);

    // Role checks: owner/admin/accountant -> 200; approver/member/viewer -> 403
    for (const role of ORG_ROLES) {
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(makeRoleCtx(ownerCtx, role));
      const res = await AUDIT_LOGS_GET(new Request('http://localhost:3000/api/v1/audit-logs'));
      expect(res.status).toBe(
        role === 'owner' || role === 'admin' || role === 'accountant' ? 200 : 403
      );
    }
  });

  // 4. Invoice status & payment invariants
  it('enforces ALLOWED_STATUS_TRANSITIONS and validateInvoiceStatusAndPayment helper + routes', async () => {
    expect(ALLOWED_STATUS_TRANSITIONS.Cancelled).toEqual([]);
    expect(ALLOWED_STATUS_TRANSITIONS.Draft).not.toContain('Cancelled');

    // Cancelled outside /void -> 400 validation_error mentioning Void
    expect(() =>
      validateInvoiceStatusAndPayment({
        currentStatus: 'Sent',
        requestedStatus: 'Cancelled',
        grandTotalMu: 10000,
        currentAmountPaidMu: 0,
      })
    ).toThrow(/void/i);

    // Explicit Paid with amountPaid < grandTotal -> 400
    expect(() =>
      validateInvoiceStatusAndPayment({
        currentStatus: 'Sent',
        requestedStatus: 'Paid',
        grandTotalMu: 10000,
        currentAmountPaidMu: 0,
        requestedAmountPaidMu: 0,
      })
    ).toThrow(/paid/i);

    // Explicit non-Paid with amountPaid >= grandTotal -> 400
    expect(() =>
      validateInvoiceStatusAndPayment({
        currentStatus: 'Draft',
        requestedStatus: 'Sent',
        grandTotalMu: 10000,
        currentAmountPaidMu: 0,
        requestedAmountPaidMu: 10000,
      })
    ).toThrow(/grand total|paid/i);

    // PATCH { status: 'Paid' } with amountPaid omitted auto-sets amountPaidMu = grandTotalMu
    expect(
      validateInvoiceStatusAndPayment({
        currentStatus: 'Sent',
        requestedStatus: 'Paid',
        grandTotalMu: 25000,
        currentAmountPaidMu: 5000,
      })
    ).toEqual({ status: 'Paid', amountPaidMu: 25000, balanceDueMu: 0 });

    // PATCH { amountPaid: grandTotal } with status omitted auto-flips to Paid
    expect(
      validateInvoiceStatusAndPayment({
        currentStatus: 'Sent',
        grandTotalMu: 25000,
        currentAmountPaidMu: 0,
        requestedAmountPaidMu: 25000,
      })
    ).toEqual({ status: 'Paid', amountPaidMu: 25000, balanceDueMu: 0 });

    dbHandle = await createTestDb();
    const ownerCtx = await seedWorkspace(dbHandle.db, { email: 'status@r1b.test', plan: 'pro' });

    // Route POST rejects Cancelled and Paid-underpaid and Draft-fully-paid
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ownerCtx);
    expect(
      (
        await INVOICES_POST(
          makeReq('http://localhost:3000/api/v1/invoices', 'POST', baseInvoiceBody({ status: 'Cancelled' }))
        )
      ).status
    ).toBe(400);

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ownerCtx);
    expect(
      (
        await INVOICES_POST(
          makeReq(
            'http://localhost:3000/api/v1/invoices',
            'POST',
            baseInvoiceBody({ status: 'Paid', amountPaid: 0 })
          )
        )
      ).status
    ).toBe(400);

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ownerCtx);
    expect(
      (
        await INVOICES_POST(
          makeReq(
            'http://localhost:3000/api/v1/invoices',
            'POST',
            baseInvoiceBody({ status: 'Sent', amountPaid: 200 })
          )
        )
      ).status
    ).toBe(400);

    // Valid invoice creation -> PATCH checks
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ownerCtx);
    const createRes = await INVOICES_POST(
      makeReq('http://localhost:3000/api/v1/invoices', 'POST', baseInvoiceBody({ status: 'Sent' }))
    );
    expect(createRes.status).toBe(201);
    const createdInv = (await createRes.json()).invoice as { id: string; invoiceNumber: string };

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ownerCtx);
    const cancelPatch = await INVOICE_PATCH(
      makeReq(`http://localhost:3000/api/v1/invoices/${createdInv.id}`, 'PATCH', {
        status: 'Cancelled',
      }),
      { params: Promise.resolve({ id: createdInv.id }) }
    );
    expect(cancelPatch.status).toBe(400);
    expect((await cancelPatch.json()).error).toBe('validation_error');

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ownerCtx);
    expect(
      (
        await INVOICE_PATCH(
          makeReq(`http://localhost:3000/api/v1/invoices/${createdInv.id}`, 'PATCH', {
            status: 'Paid',
            amountPaid: 50,
          }),
          { params: Promise.resolve({ id: createdInv.id }) }
        )
      ).status
    ).toBe(400);

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ownerCtx);
    expect(
      (
        await INVOICE_PATCH(
          makeReq(`http://localhost:3000/api/v1/invoices/${createdInv.id}`, 'PATCH', {
            status: 'Overdue',
            amountPaid: 200,
          }),
          { params: Promise.resolve({ id: createdInv.id }) }
        )
      ).status
    ).toBe(400);

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ownerCtx);
    const putCancel = await INVOICE_PUT(
      makeReq(
        `http://localhost:3000/api/v1/invoices/${createdInv.id}`,
        'PUT',
        baseInvoiceBody({ invoiceNumber: createdInv.invoiceNumber, status: 'Cancelled' })
      ),
      { params: Promise.resolve({ id: createdInv.id }) }
    );
    expect(putCancel.status).toBe(400);

    // Allowed PATCH { status: 'Paid' } with amountPaid omitted auto-sets amountPaid = 200
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ownerCtx);
    const paidRes = await INVOICE_PATCH(
      makeReq(`http://localhost:3000/api/v1/invoices/${createdInv.id}`, 'PATCH', {
        status: 'Paid',
      }),
      { params: Promise.resolve({ id: createdInv.id }) }
    );
    expect(paidRes.status).toBe(200);
    const paidBody = await paidRes.json();
    expect(paidBody.invoice.amountPaid).toBe(200);
    expect(paidBody.invoice.balanceDue).toBe(0);
  });

  // 5. Exhaustive 6-role matrix (constants + route enforcement)
  it('defines exact 6-role permission contract and enforces it across routes', async () => {
    expect(ORG_ROLES).toEqual(['owner', 'admin', 'accountant', 'approver', 'member', 'viewer']);
    expect(FREE_SEAT_ROLES).toEqual(['accountant', 'approver']);
    expect(PAID_SEAT_ROLES).toEqual(['owner', 'admin', 'member', 'viewer']);
    expect(INVITABLE_ROLES).toEqual(['admin', 'accountant', 'approver', 'member', 'viewer']);

    expect(isFreeSeatRole('accountant')).toBe(true);
    expect(isFreeSeatRole('approver')).toBe(true);
    expect(isFreeSeatRole('member')).toBe(false);
    expect(isReadOnlyRole('viewer')).toBe(true);
    expect(isReadOnlyRole('approver')).toBe(true);
    expect(isReadOnlyRole('accountant')).toBe(false);
    expect(ROLE_LABELS.accountant).toMatch(/accountant/i);
    expect(ROLE_LABELS.approver).toMatch(/approver/i);

    // Permission matrix exact assertions
    expect(ROLE_PERMISSIONS.accountant).not.toContain('billing:manage');
    expect(ROLE_PERMISSIONS.accountant).not.toContain('team:manage');
    expect(ROLE_PERMISSIONS.accountant).not.toContain('profile:write');
    expect(ROLE_PERMISSIONS.accountant).not.toContain('migration:import');
    expect(ROLE_PERMISSIONS.accountant).not.toContain('invoice:approve');
    expect(hasPermission('accountant', 'invoice:privileged_state')).toBe(true);
    expect(hasPermission('accountant', 'invoice:void')).toBe(true);
    expect(hasPermission('accountant', 'audit:read')).toBe(true);
    expect(hasPermission('accountant', 'tax_rate:write')).toBe(true);
    expect(hasPermission('approver', 'invoice:approve')).toBe(true);
    expect(hasPermission('approver', 'invoice:write_draft')).toBe(false);
    expect(hasPermission('admin', 'team:manage')).toBe(true);
    expect(hasPermission('admin', 'team:manage_admin')).toBe(false);
    expect(hasPermission('admin', 'billing:manage')).toBe(false);
    expect(hasPermission('owner', 'billing:manage')).toBe(true);
    expect(hasPermission('owner', 'team:manage_admin')).toBe(true);

    dbHandle = await createTestDb();
    const ownerCtx = await seedWorkspace(dbHandle.db, { email: 'matrix@r1b.test', plan: 'business' });
    const otherUserId = `usr_other_${randomBytes(4).toString('hex')}`;
    await dbHandle.db.insert(schema.user).values({
      id: otherUserId,
      email: 'other-member@r1b.test',
      name: 'Other',
      emailVerified: true,
    });

    for (const role of ORG_ROLES) {
      const ctx = makeRoleCtx(ownerCtx, role);
      const canWriteDraft = hasPermission(role, 'invoice:write_draft');
      const canPrivileged = hasPermission(role, 'invoice:privileged_state');
      const canProfile = hasPermission(role, 'profile:write');
      const canMigration = hasPermission(role, 'migration:import');
      const canTeam = hasPermission(role, 'team:manage');
      const canBilling = hasPermission(role, 'billing:manage');

      // Reads succeed for all 6 roles
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ctx);
      expect((await INVOICES_GET(new Request('http://localhost:3000/api/v1/invoices'))).status).toBe(200);
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ctx);
      expect((await CLIENTS_GET(new Request('http://localhost:3000/api/v1/clients'))).status).toBe(200);
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ctx);
      expect((await ITEMS_GET(new Request('http://localhost:3000/api/v1/items'))).status).toBe(200);

      // Client / Item POST
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ctx);
      const cRes = await CLIENTS_POST(
        makeReq('http://localhost:3000/api/v1/clients', 'POST', { name: `Client ${role}` })
      );
      expect(cRes.status).toBe(canWriteDraft ? 201 : 403);

      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ctx);
      const iRes = await ITEMS_POST(
        makeReq('http://localhost:3000/api/v1/items', 'POST', { name: `Item ${role}`, defaultUnitPrice: 10 })
      );
      expect(iRes.status).toBe(canWriteDraft ? 201 : 403);

      // Invoice GET/POST/PUT/PATCH/DELETE/void
      const [draftInv] = await dbHandle.db
        .insert(schema.invoices)
        .values({
          organizationId: ownerCtx.organization.id,
          createdByUserId: otherUserId,
          invoiceNumber: `INV-MAT-${role}-${randomBytes(2).toString('hex')}`,
          publicToken: `tok_mat_${role}_${randomBytes(3).toString('hex')}`,
          status: 'Draft',
          issueDate: '2026-12-23',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Mat', address: '' },
          grandTotalMu: 20000,
          balanceDueMu: 20000,
        })
        .returning();

      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ctx);
      expect(
        (
          await INVOICE_GET(new Request(`http://localhost:3000/api/v1/invoices/${draftInv.id}`), {
            params: Promise.resolve({ id: draftInv.id }),
          })
        ).status
      ).toBe(200);

      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ctx);
      expect(
        (
          await INVOICES_POST(
            makeReq('http://localhost:3000/api/v1/invoices', 'POST', baseInvoiceBody())
          )
        ).status
      ).toBe(canWriteDraft ? 201 : 403);

      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ctx);
      expect(
        (
          await INVOICE_PUT(
            makeReq(
              `http://localhost:3000/api/v1/invoices/${draftInv.id}`,
              'PUT',
              baseInvoiceBody({ invoiceNumber: draftInv.invoiceNumber })
            ),
            { params: Promise.resolve({ id: draftInv.id }) }
          )
        ).status
      ).toBe(canWriteDraft ? 200 : 403);

      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ctx);
      expect(
        (
          await INVOICE_PATCH(
            makeReq(`http://localhost:3000/api/v1/invoices/${draftInv.id}`, 'PATCH', {
              status: 'Paid',
            }),
            { params: Promise.resolve({ id: draftInv.id }) }
          )
        ).status
      ).toBe(canPrivileged ? 200 : 403);

      // Delete draft created by OTHER user: member -> 403, owner/admin/accountant -> 200 (if still draft), approver/viewer -> 403
      const [delDraft] = await dbHandle.db
        .insert(schema.invoices)
        .values({
          organizationId: ownerCtx.organization.id,
          createdByUserId: otherUserId,
          invoiceNumber: `INV-DEL-${role}-${randomBytes(2).toString('hex')}`,
          publicToken: `tok_del_${role}_${randomBytes(3).toString('hex')}`,
          status: 'Draft',
          issueDate: '2026-12-23',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Del', address: '' },
          grandTotalMu: 10000,
          balanceDueMu: 10000,
        })
        .returning();
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ctx);
      const delRes = await INVOICE_DELETE(
        makeReq(`http://localhost:3000/api/v1/invoices/${delDraft.id}`, 'DELETE'),
        { params: Promise.resolve({ id: delDraft.id }) }
      );
      expect(delRes.status).toBe(
        role === 'owner' || role === 'admin' || role === 'accountant' ? 200 : 403
      );

      // Void: owner/admin/accountant -> 200, member/approver/viewer -> 403
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ctx);
      expect(
        (
          await INVOICE_VOID_POST(
            makeReq(`http://localhost:3000/api/v1/invoices/${draftInv.id}/void`, 'POST', {
              reason: 'Matrix test void',
            }),
            { params: Promise.resolve({ id: draftInv.id }) }
          )
        ).status
      ).toBe(hasPermission(role, 'invoice:void') ? 200 : 403);

      // Profile PUT
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ctx);
      expect(
        (
          await PROFILE_PUT(
            makeReq('http://localhost:3000/api/v1/profile', 'PUT', { name: `Brand ${role}` })
          )
        ).status
      ).toBe(canProfile ? 200 : 403);

      // Migration import
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ctx);
      expect(
        (
          await MIGRATION_IMPORT_POST(
            makeReq('http://localhost:3000/api/v1/migration/import', 'POST', {
              source: 'json_backup',
              clients: [],
              items: [],
              invoices: [],
            })
          )
        ).status
      ).toBe(canMigration ? 200 : 403);

      // Team invite POST
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ctx);
      const invRes = await INVITE_POST(
        makeReq('http://localhost:3000/api/v1/team/invitations', 'POST', {
          email: `invitee-${role}@r1b.test`,
          role: 'accountant',
        })
      );
      expect(invRes.status).toBe(canTeam ? 201 : 403);

      // Billing cancel POST (non-owner -> 403, owner -> 400 no_active_subscription)
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ctx);
      const billRes = await BILLING_CANCEL_POST(
        makeReq('http://localhost:3000/api/billing/cancel', 'POST', { action: 'cancel' })
      );
      expect(billRes.status).toBe(canBilling ? 400 : 403);
    }
  });

  // 6. Free accountant & approver seat accounting
  it('excludes accountant/approver from paid seats across invite, accept, promote, downgrade, team summary, and billing/seats floor', async () => {
    dbHandle = await createTestDb();
    const ownerCtx = await seedWorkspace(dbHandle.db, { email: 'seats@r1b.test', plan: 'business' });
    const orgId = ownerCtx.organization.id;

    await dbHandle.db
      .update(schema.organization)
      .set({
        seatsPurchased: 3,
        type: 'team',
        billingProvider: 'dodo',
        billingCustomerId: 'cus_seats_1',
        billingSubscriptionId: 'sub_seats_1',
        subscriptionStatus: 'active',
        billingInterval: 'month',
      })
      .where(eq(schema.organization.id, orgId));

    const [bizOrg] = await dbHandle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, orgId));
    const bizCtx: OrgContext = { ...ownerCtx, organization: bizOrg };

    // Seed 2 additional paid members so used = 3 / 3 (full!)
    for (const email of ['m1@r1b.test', 'm2@r1b.test']) {
      const uid = `usr_${randomBytes(4).toString('hex')}`;
      await dbHandle.db.insert(schema.user).values({
        id: uid,
        email,
        name: email,
        emailVerified: true,
      });
      await dbHandle.db.insert(schema.member).values({
        id: `mem_${randomBytes(4).toString('hex')}`,
        organizationId: orgId,
        userId: uid,
        role: 'member',
      });
    }

    // Paid invite when 3/3 used -> 402 seat_limit_reached
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(bizCtx);
    const fullPaidRes = await INVITE_POST(
      makeReq('http://localhost:3000/api/v1/team/invitations', 'POST', {
        email: 'extra-paid@r1b.test',
        role: 'member',
      })
    );
    expect(fullPaidRes.status).toBe(402);

    // Free accountant & approver invites SUCCEED even when 3/3 paid seats are full!
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(bizCtx);
    const acctInvRes = await INVITE_POST(
      makeReq('http://localhost:3000/api/v1/team/invitations', 'POST', {
        email: 'cpa@r1b.test',
        role: 'accountant',
      })
    );
    expect(acctInvRes.status).toBe(201);
    const acctInvId = (await acctInvRes.json()).invitation.id as string;

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(bizCtx);
    const apprInvRes = await INVITE_POST(
      makeReq('http://localhost:3000/api/v1/team/invitations', 'POST', {
        email: 'boss@r1b.test',
        role: 'approver',
      })
    );
    expect(apprInvRes.status).toBe(201);
    const apprInvId = (await apprInvRes.json()).invitation.id as string;

    // GET /api/v1/team reports paid used=3, freeSeats={active:0, pending:2}
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(bizCtx);
    const teamBefore = await (await TEAM_GET(new Request('http://localhost:3000/api/v1/team'))).json();
    expect(teamBefore.seats).toMatchObject({
      purchased: 3,
      activeMembers: 3,
      pendingInvites: 0,
      used: 3,
      available: 0,
      freeSeats: { active: 0, pending: 2 },
    });

    // Accept both free-seat invites when paid seats are 3/3 -> preserves exact roles!
    const cpaUserId = `usr_cpa_${randomBytes(4).toString('hex')}`;
    const apprUserId = `usr_appr_${randomBytes(4).toString('hex')}`;
    await dbHandle.db.insert(schema.user).values([
      { id: cpaUserId, email: 'cpa@r1b.test', name: 'CPA', emailVerified: true },
      { id: apprUserId, email: 'boss@r1b.test', name: 'Approver', emailVerified: true },
    ]);

    vi.spyOn(sessionMod, 'getAuthenticatedIdentity').mockResolvedValueOnce({
      user: {
        id: cpaUserId,
        email: 'cpa@r1b.test',
        emailVerified: true,
        name: 'CPA',
        image: null,
        trialClaimedAt: null,
        activeOrganizationId: null,
      },
      sessionId: null,
      provider: 'clerk',
    });
    const acceptAcct = await INVITE_ACCEPT_POST(
      makeReq(`http://localhost:3000/api/v1/team/invitations/${acctInvId}/accept`, 'POST'),
      { params: Promise.resolve({ id: acctInvId }) }
    );
    expect(acceptAcct.status).toBe(200);
    expect((await acceptAcct.json()).role).toBe('accountant');

    vi.spyOn(sessionMod, 'getAuthenticatedIdentity').mockResolvedValueOnce({
      user: {
        id: apprUserId,
        email: 'boss@r1b.test',
        emailVerified: true,
        name: 'Approver',
        image: null,
        trialClaimedAt: null,
        activeOrganizationId: null,
      },
      sessionId: null,
      provider: 'clerk',
    });
    const acceptAppr = await INVITE_ACCEPT_POST(
      makeReq(`http://localhost:3000/api/v1/team/invitations/${apprInvId}/accept`, 'POST'),
      { params: Promise.resolve({ id: apprInvId }) }
    );
    expect(acceptAppr.status).toBe(200);
    expect((await acceptAppr.json()).role).toBe('approver');

    const [cpaMember] = await dbHandle.db
      .select()
      .from(schema.member)
      .where(and(eq(schema.member.organizationId, orgId), eq(schema.member.userId, cpaUserId)));
    const [apprMember] = await dbHandle.db
      .select()
      .from(schema.member)
      .where(and(eq(schema.member.organizationId, orgId), eq(schema.member.userId, apprUserId)));
    expect(cpaMember.role).toBe('accountant');
    expect(apprMember.role).toBe('approver');

    // Promoting accountant -> member when paid seats are 3/3 MUST fail with 402 seat_limit_reached
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(bizCtx);
    const promoteRes = await MEMBER_PATCH(
      makeReq(`http://localhost:3000/api/v1/team/members/${cpaMember.id}`, 'PATCH', {
        role: 'member',
      }),
      { params: Promise.resolve({ id: cpaMember.id }) }
    );
    expect(promoteRes.status).toBe(402);
    expect((await promoteRes.json()).error).toBe('seat_limit_reached');

    // billing/seats floor ignores the 2 free seats (5 total members, only 3 paid -> setting seats=3 succeeds!)
    setBillingProviderForTests({
      providerName: 'dodo',
      isConfigured: () => true,
      createCheckoutSession: async () => ({ url: '', sessionId: '' }),
      createPortalSession: async () => ({ url: '' }),
      updateSubscriptionSeats: async ({ totalSeats }) => ({
        seatsPurchased: totalSeats,
        seatItemId: 'adn_seat_mo',
      }),
      cancelSubscriptionAtPeriodEnd: async () => {
        throw new Error('unused');
      },
      applySubscriptionDiscount: async () => {},
      retrieveCheckoutSession: async () => null,
      verifyAndParseWebhook: async () => ({
        id: 'evt_noop',
        provider: 'dodo',
        type: 'noop',
        kind: 'ignored',
      }),
    });
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(bizCtx);
    const floorRes = await BILLING_SEATS_POST(
      makeReq('http://localhost:3000/api/billing/seats', 'POST', { seats: 3 })
    );
    expect(floorRes.status).toBe(200);
    expect((await floorRes.json()).activeMembers).toBe(3);

    // Downgrading a paid member -> accountant frees 1 paid seat!
    const [paidMember] = await dbHandle.db
      .select()
      .from(schema.member)
      .where(and(eq(schema.member.organizationId, orgId), eq(schema.member.role, 'member')))
      .limit(1);

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(bizCtx);
    const downRes = await MEMBER_PATCH(
      makeReq(`http://localhost:3000/api/v1/team/members/${paidMember.id}`, 'PATCH', {
        role: 'accountant',
      }),
      { params: Promise.resolve({ id: paidMember.id }) }
    );
    expect(downRes.status).toBe(200);

    // Now promoting accountant -> member succeeds!
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(bizCtx);
    const retryPromote = await MEMBER_PATCH(
      makeReq(`http://localhost:3000/api/v1/team/members/${cpaMember.id}`, 'PATCH', {
        role: 'member',
      }),
      { params: Promise.resolve({ id: cpaMember.id }) }
    );
    expect(retryPromote.status).toBe(200);

    // Verify GET /api/v1/team final summary
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(bizCtx);
    const teamAfter = await (await TEAM_GET(new Request('http://localhost:3000/api/v1/team'))).json();
    expect(teamAfter.seats).toMatchObject({
      purchased: 3,
      activeMembers: 3,
      pendingInvites: 0,
      used: 3,
      available: 0,
      freeSeats: { active: 2, pending: 0 },
    });

    // Double-check DB total rows = 5 (3 paid + 2 free)
    const [totalRow] = await dbHandle.db
      .select({ total: count() })
      .from(schema.member)
      .where(eq(schema.member.organizationId, orgId));
    expect(Number(totalRow.total)).toBe(5);
  });
});
