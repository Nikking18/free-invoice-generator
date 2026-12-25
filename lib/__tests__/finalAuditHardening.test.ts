import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as BILLING_SEATS_POST } from '../../app/api/billing/seats/route';
import { POST as STATEMENT_CHECKOUT_POST } from '../../app/api/s/[token]/checkout/route';
import {
  GET as INVOICE_GET,
  PATCH as INVOICE_PATCH,
  PUT as INVOICE_PUT,
} from '../../app/api/v1/invoices/[id]/route';
import { POST as INVOICE_APPROVE_POST } from '../../app/api/v1/invoices/[id]/approve/route';
import { POST as SEND_EMAIL_POST } from '../../app/api/v1/invoices/[id]/send-email/route';
import { POST as SHARE_EVENT_POST } from '../../app/api/v1/invoices/[id]/share-event/route';
import { setBillingProviderForTests } from '../billing/dodo';
import type { BillingProvider } from '../billing/provider';
import * as schema from '../server/db/schema';
import * as emailMod from '../server/email';
import { ApiError } from '../server/http';
import {
  claimOnce,
  enforceRateLimit,
  resetRateLimitStoreForTests,
  setRateLimitStoreForTests,
} from '../server/rateLimit';
import * as sessionMod from '../server/session';
import type { OrgContext } from '../server/session';
import { verifyTurnstile } from '../server/turnstile';
import { createTestDb, seedWorkspace, type TestDbHandle } from './helpers/testDb';

function jsonReq(url: string, method: string, body?: unknown, includeOrigin = true): Request {
  return new Request(url, {
    method,
    headers: {
      ...(includeOrigin ? { origin: 'http://localhost:3000' } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

function makeMockBillingProvider(
  overrides: Partial<BillingProvider> = {}
): BillingProvider {
  return {
    providerName: 'dodo',
    isConfigured: () => true,
    createCheckoutSession: async () => ({ url: '', sessionId: '' }),
    createPortalSession: async () => ({ url: '' }),
    updateSubscriptionSeats: async () => ({ seatsPurchased: 4, seatItemId: 'adn_seat_mo' }),
    cancelSubscriptionAtPeriodEnd: async () => {
      throw new Error('not implemented');
    },
    applySubscriptionDiscount: async () => {},
    retrieveCheckoutSession: async () => null,
    verifyAndParseWebhook: async () => ({
      id: 'evt_noop',
      provider: 'dodo',
      type: 'noop',
      kind: 'ignored',
    }),
    ...overrides,
  };
}

describe('Final Audit Hardening Regression Suite (M3)', () => {
  let dbHandle: TestDbHandle | null = null;
  const savedEnv = { ...process.env };

  beforeEach(() => {
    resetRateLimitStoreForTests();
    setBillingProviderForTests(null);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    setBillingProviderForTests(null);
    resetRateLimitStoreForTests();
    for (const k of Object.keys(process.env)) {
      if (!(k in savedEnv)) delete process.env[k];
    }
    Object.assign(process.env, savedEnv);
    if (dbHandle) {
      await dbHandle.close();
      dbHandle = null;
    }
  });

  // =========================================================================
  // 1. POST /api/billing/seats race guard
  // =========================================================================
  it('1. blocks Dodo updateSubscriptionSeats inside transaction when allocated seats exceed requested seats', async () => {
    dbHandle = await createTestDb();
    const ws = await seedWorkspace(dbHandle.db, {
      email: 'seats-owner@test.local',
      plan: 'business',
    });

    const [orgRow] = await dbHandle.db
      .update(schema.organization)
      .set({
        type: 'team',
        seatsPurchased: 4,
        billingProvider: 'dodo',
        billingCustomerId: 'cus_seats_1',
        billingSubscriptionId: 'sub_seats_1',
        billingInterval: 'month',
      })
      .where(eq(schema.organization.id, ws.organization.id))
      .returning();

    // Seed 2 additional active paid members (3 total active members) + 1 pending paid invite = 4 allocated seats
    await dbHandle.db.insert(schema.user).values([
      { id: 'usr_seat_2', name: 'Member Two', email: 'm2@test.local', emailVerified: true },
      { id: 'usr_seat_3', name: 'Member Three', email: 'm3@test.local', emailVerified: true },
    ]);
    await dbHandle.db.insert(schema.member).values([
      { id: 'mem_seat_2', organizationId: orgRow.id, userId: 'usr_seat_2', role: 'admin' },
      { id: 'mem_seat_3', organizationId: orgRow.id, userId: 'usr_seat_3', role: 'member' },
    ]);
    await dbHandle.db.insert(schema.invitation).values({
      id: 'inv_seat_4',
      organizationId: orgRow.id,
      email: 'pending4@test.local',
      role: 'member',
      status: 'pending',
      inviterId: ws.user.id,
      expiresAt: new Date(Date.now() + 86_400_000),
    });

    const updateSeatsMock = vi.fn(async () => ({
      seatsPurchased: 3,
      seatItemId: 'adn_seat_mo',
    }));
    setBillingProviderForTests(
      makeMockBillingProvider({ updateSubscriptionSeats: updateSeatsMock })
    );

    const ctx: OrgContext = { ...ws, organization: orgRow };
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ctx);

    const res = await BILLING_SEATS_POST(
      jsonReq('http://localhost:3000/api/billing/seats', 'POST', { seats: 3 })
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'seats_below_allocated' });
    expect(updateSeatsMock).not.toHaveBeenCalled();

    // Post-provider guard: if provider returns fewer seats than allocated inside tx, throw 409 without mutating DB
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ctx);
    const conflictRes = await BILLING_SEATS_POST(
      jsonReq('http://localhost:3000/api/billing/seats', 'POST', { seats: 4 })
    );
    expect(conflictRes.status).toBe(409);
    expect(await conflictRes.json()).toMatchObject({ error: 'conflict' });
    expect(updateSeatsMock).toHaveBeenCalledTimes(1);

    const [afterOrg] = await dbHandle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, orgRow.id));
    expect(afterOrg.seatsPurchased).toBe(4);
  });

  // =========================================================================
  // 2. Approval fingerprint invalidation & PUT/PATCH responses
  // =========================================================================
  it('2. invalidates approval fingerprint on non-total PUT edits, preserves on PATCH status updates, and falls back for legacy audit rows', async () => {
    dbHandle = await createTestDb();
    const ws = await seedWorkspace(dbHandle.db, {
      email: 'approvals@test.local',
      plan: 'business',
    });

    const [inv, legacyInv] = await dbHandle.db
      .insert(schema.invoices)
      .values([
        {
          organizationId: ws.organization.id,
          createdByUserId: ws.user.id,
          invoiceNumber: 'INV-FP-1',
          publicToken: 'tok_fp_1_abcdefghijkl',
          status: 'Sent',
          sentAt: new Date(),
          issueDate: '2026-12-20',
          dueDate: '2027-01-05',
          paymentTerms: 'Net 15 Days',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Alpha Corp', address: '1 Main St' },
          subtotalMu: 50000,
          grandTotalMu: 50000,
          balanceDueMu: 50000,
          paymentLink: 'https://pay.example.com/1',
          withholdingRateBps: 0,
          depositRequiredMu: null,
        },
        {
          organizationId: ws.organization.id,
          createdByUserId: ws.user.id,
          invoiceNumber: 'INV-LEGACY-1',
          publicToken: 'tok_legacy_1_abcdefgh',
          status: 'Sent',
          sentAt: new Date(),
          issueDate: '2026-12-20',
          dueDate: '2027-01-05',
          paymentTerms: 'Net 15 Days',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Legacy Corp', address: '' },
          subtotalMu: 50000,
          grandTotalMu: 50000,
          balanceDueMu: 50000,
        },
      ])
      .returning();

    await dbHandle.db.insert(schema.invoiceLineItems).values([
      {
        invoiceId: inv.id,
        organizationId: ws.organization.id,
        position: 0,
        description: 'Retainer',
        quantityMilli: 1000,
        unitType: 'flat',
        unitPriceMu: 50000,
        discountMu: 0,
        taxable: false,
      },
      {
        invoiceId: legacyInv.id,
        organizationId: ws.organization.id,
        position: 0,
        description: 'Legacy Item',
        quantityMilli: 1000,
        unitType: 'flat',
        unitPriceMu: 50000,
        discountMu: 0,
        taxable: false,
      },
    ]);

    const approverCtx: OrgContext = {
      ...ws,
      role: 'approver',
      user: { ...ws.user, name: 'Morgan Approver' },
    };

    // Initial approval succeeds (200)
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(approverCtx);
    const initialApprove = await INVOICE_APPROVE_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${inv.id}/approve`, 'POST', {}),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(initialApprove.status).toBe(200);
    expect((await initialApprove.json()).invoice.internalApprovedAt).toBeTruthy();

    // Base PUT payload matching current invoice state
    const basePutPayload = {
      invoiceNumber: 'INV-FP-1',
      date: '2026-12-20',
      dueDate: '2027-01-05',
      paymentTerms: 'Net 15 Days',
      status: 'Sent' as const,
      clientName: 'Alpha Corp',
      clientAddress: '1 Main St',
      projectTitle: '',
      poNumber: '',
      templateStyle: 'classic' as const,
      invoiceLanguage: 'en' as 'en' | 'es' | 'fr' | 'de',
      currencyCode: 'USD',
      currencySymbol: '$',
      invoiceDiscountType: 'flat' as const,
      invoiceDiscountValue: 0,
      taxRate: 0,
      shippingFee: 0,
      amountPaid: 0,
      withholdingRateBps: 0,
      depositRequired: null as number | null,
      notes: '',
      paymentInstructions: '',
      paymentLink: 'https://pay.example.com/1',
      terms: '',
      lineItems: [
        {
          description: 'Retainer',
          quantity: 1,
          unitType: 'flat',
          unitPrice: 500,
          discount: 0,
          taxable: false,
        },
      ],
    };

    const nonTotalCases: Array<{
      label: string;
      patch: Partial<typeof basePutPayload>;
    }> = [
      { label: 'clientName', patch: { clientName: 'Beta Corp' } },
      { label: 'dueDate', patch: { dueDate: '2027-02-01' } },
      { label: 'paymentLink', patch: { paymentLink: 'https://pay.example.com/2' } },
      { label: 'withholdingRateBps', patch: { withholdingRateBps: 1000 } },
      { label: 'depositRequired', patch: { depositRequired: 100 } },
      { label: 'paymentTerms', patch: { paymentTerms: 'Net 30 Days' } },
      { label: 'invoiceLanguage', patch: { invoiceLanguage: 'de' } },
    ];

    let currentPayload = { ...basePutPayload };
    for (const tc of nonTotalCases) {
      currentPayload = { ...currentPayload, ...tc.patch };

      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ws);
      const putRes = await INVOICE_PUT(
        jsonReq(`http://localhost:3000/api/v1/invoices/${inv.id}`, 'PUT', currentPayload),
        { params: Promise.resolve({ id: inv.id }) }
      );
      expect(putRes.status, tc.label).toBe(200);
      const putBody = await putRes.json();
      expect(putBody.invoice.internalApprovedAt, tc.label).toBeUndefined();

      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ws);
      const getRes = await INVOICE_GET(
        new Request(`http://localhost:3000/api/v1/invoices/${inv.id}`),
        { params: Promise.resolve({ id: inv.id }) }
      );
      expect((await getRes.json()).invoice.internalApprovedAt, tc.label).toBeUndefined();

      // Re-approval must succeed (200, not 409) after each material non-total edit
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(approverCtx);
      const reApproveRes = await INVOICE_APPROVE_POST(
        jsonReq(`http://localhost:3000/api/v1/invoices/${inv.id}/approve`, 'POST', {}),
        { params: Promise.resolve({ id: inv.id }) }
      );
      expect(reApproveRes.status, tc.label).toBe(200);
    }

    // PATCH status update on an unchanged approved invoice preserves internalApprovedAt in PATCH response
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ws);
    const patchRes = await INVOICE_PATCH(
      jsonReq(`http://localhost:3000/api/v1/invoices/${inv.id}`, 'PATCH', {
        status: 'Overdue',
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(patchRes.status).toBe(200);
    const patchBody = await patchRes.json();
    expect(patchBody.invoice.status).toBe('Overdue');
    expect(patchBody.invoice.internalApprovedAt).toBeTruthy();

    // Legacy invoice.approved audit log row without approvalFingerprint falls back to grandTotalMu
    await dbHandle.db.insert(schema.auditLogs).values({
      organizationId: ws.organization.id,
      actorUserId: ws.user.id,
      actorType: 'user',
      actorRole: 'approver',
      action: 'invoice.approved',
      entityType: 'invoice',
      entityId: legacyInv.id,
      diffJson: {
        invoiceNumber: 'INV-LEGACY-1',
        grandTotalMu: 50000,
        approvedByName: 'Legacy Approver',
      },
    });

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ws);
    const legacyGet1 = await INVOICE_GET(
      new Request(`http://localhost:3000/api/v1/invoices/${legacyInv.id}`),
      { params: Promise.resolve({ id: legacyInv.id }) }
    );
    expect((await legacyGet1.json()).invoice.internalApprovedBy).toBe('Legacy Approver');

    // Non-total edit on legacy row keeps legacy approval valid; changing grandTotalMu invalidates it
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ws);
    const legacyPutSameTotal = await INVOICE_PUT(
      jsonReq(`http://localhost:3000/api/v1/invoices/${legacyInv.id}`, 'PUT', {
        ...basePutPayload,
        invoiceNumber: 'INV-LEGACY-1',
        clientName: 'Legacy Corp Renamed',
        clientAddress: '',
        paymentLink: '',
      }),
      { params: Promise.resolve({ id: legacyInv.id }) }
    );
    expect((await legacyPutSameTotal.json()).invoice.internalApprovedBy).toBe('Legacy Approver');

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ws);
    const legacyPutChangedTotal = await INVOICE_PUT(
      jsonReq(`http://localhost:3000/api/v1/invoices/${legacyInv.id}`, 'PUT', {
        ...basePutPayload,
        invoiceNumber: 'INV-LEGACY-1',
        clientName: 'Legacy Corp Renamed',
        clientAddress: '',
        paymentLink: '',
        lineItems: [
          {
            description: 'Legacy Item',
            quantity: 1,
            unitType: 'flat',
            unitPrice: 750,
            discount: 0,
            taxable: false,
          },
        ],
      }),
      { params: Promise.resolve({ id: legacyInv.id }) }
    );
    expect((await legacyPutChangedTotal.json()).invoice.internalApprovedAt).toBeUndefined();
  });

  // =========================================================================
  // 3. Outbound delivery audit logs without PII
  // =========================================================================
  it('3. writes invoice.sent_email and invoice.shared audit logs with zero raw email/phone PII', async () => {
    dbHandle = await createTestDb();
    const ws = await seedWorkspace(dbHandle.db, {
      email: 'sender-biz@test.local',
      plan: 'pro',
    });

    await dbHandle.db
      .update(schema.businessProfiles)
      .set({ emailVerified: true })
      .where(eq(schema.businessProfiles.organizationId, ws.organization.id));

    const [invEmail, invShare] = await dbHandle.db
      .insert(schema.invoices)
      .values([
        {
          organizationId: ws.organization.id,
          createdByUserId: ws.user.id,
          invoiceNumber: 'INV-AUDIT-EMAIL',
          publicToken: 'tok_aud_email_abcdefgh',
          status: 'Draft',
          issueDate: '2026-12-20',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'PII Client', address: '' },
          subtotalMu: 12000,
          grandTotalMu: 12000,
          balanceDueMu: 12000,
        },
        {
          organizationId: ws.organization.id,
          createdByUserId: ws.user.id,
          invoiceNumber: 'INV-AUDIT-SHARE',
          publicToken: 'tok_aud_share_abcdefgh',
          status: 'Draft',
          issueDate: '2026-12-20',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Share Client', address: '' },
          subtotalMu: 15000,
          grandTotalMu: 15000,
          balanceDueMu: 15000,
        },
      ])
      .returning();

    await dbHandle.db.insert(schema.invoiceLineItems).values({
      invoiceId: invEmail.id,
      organizationId: ws.organization.id,
      position: 0,
      description: 'Audit Service',
      quantityMilli: 1000,
      unitType: 'flat',
      unitPriceMu: 12000,
      discountMu: 0,
      taxable: false,
    });

    const proCtx: OrgContext = {
      ...ws,
      user: { ...ws.user, emailVerified: true },
    };

    vi.spyOn(emailMod, 'sendInvoiceEmail').mockResolvedValueOnce({ id: 'msg_audit_1' });
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(proCtx);

    const emailRes = await SEND_EMAIL_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${invEmail.id}/send-email`, 'POST', {
        to: 'secret-recipient@client.test',
        note: 'Call +15550101234',
      }),
      { params: Promise.resolve({ id: invEmail.id }) }
    );
    expect(emailRes.status).toBe(200);

    const [emailAudit] = await dbHandle.db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.action, 'invoice.sent_email'));
    expect(emailAudit).toBeDefined();
    expect(emailAudit.entityId).toBe(invEmail.id);
    expect(emailAudit.diffJson).toEqual({
      invoiceNumber: 'INV-AUDIT-EMAIL',
      channel: 'email',
      previousStatus: 'Draft',
      nextStatus: 'Sent',
    });
    const emailAuditStr = JSON.stringify(emailAudit.diffJson);
    expect(emailAuditStr).not.toContain('secret-recipient@client.test');
    expect(emailAuditStr).not.toContain('+15550101234');
    expect(emailAuditStr).not.toContain('recipient');

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(proCtx);
    const shareRes = await SHARE_EVENT_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${invShare.id}/share-event`, 'POST', {
        channel: 'whatsapp',
        recipient: '+15559876543',
        note: 'private@client.test',
      }),
      { params: Promise.resolve({ id: invShare.id }) }
    );
    expect(shareRes.status).toBe(200);

    const [shareAudit] = await dbHandle.db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.action, 'invoice.shared'));
    expect(shareAudit).toBeDefined();
    expect(shareAudit.entityId).toBe(invShare.id);
    expect(shareAudit.diffJson).toEqual({
      invoiceNumber: 'INV-AUDIT-SHARE',
      channel: 'whatsapp',
      previousStatus: 'Draft',
      nextStatus: 'Sent',
    });
    const shareAuditStr = JSON.stringify(shareAudit.diffJson);
    expect(shareAuditStr).not.toContain('+15559876543');
    expect(shareAuditStr).not.toContain('private@client.test');
    expect(shareAuditStr).not.toContain('recipient');
  });

  // =========================================================================
  // 4. enforceRateLimit & claimOnce Redis-error fallback
  // =========================================================================
  it('4. falls back to in-memory limiter when backing Redis store throws in enforceRateLimit and claimOnce', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setRateLimitStoreForTests({
      async increment() {
        throw new Error('ECONNREFUSED redis unavailable');
      },
    });

    const first = await enforceRateLimit({
      key: 'fallback-rl-key',
      limit: 2,
      windowSeconds: 60,
    });
    expect(first).toMatchObject({ allowed: true, count: 1, limit: 2, remaining: 1 });

    const second = await enforceRateLimit({
      key: 'fallback-rl-key',
      limit: 2,
      windowSeconds: 60,
    });
    expect(second).toMatchObject({ allowed: true, count: 2, limit: 2, remaining: 0 });

    await expect(
      enforceRateLimit({
        key: 'fallback-rl-key',
        limit: 2,
        windowSeconds: 60,
      })
    ).rejects.toMatchObject({ status: 429, code: 'quota' } satisfies Partial<ApiError>);

    expect(await claimOnce('fallback-once-key', 60)).toBe(true);
    expect(await claimOnce('fallback-once-key', 60)).toBe(false);
  });

  // =========================================================================
  // 5. verifyTurnstile missing action rejection
  // =========================================================================
  it('5. rejects Turnstile responses missing action when TURNSTILE_SECRET_KEY is configured', async () => {
    process.env.TURNSTILE_SECRET_KEY = 'secret_test_key';
    process.env.TURNSTILE_HOSTNAMES = 'www.freeinvoice.live';
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          hostname: 'www.freeinvoice.live',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    expect(await verifyTurnstile('tok_missing_action')).toBe(false);

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          hostname: 'www.freeinvoice.live',
          action: '',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    expect(await verifyTurnstile('tok_empty_action')).toBe(false);
  });

  // =========================================================================
  // 6. POST /api/s/[token]/checkout upi:// JSON 200 & cross-origin 403
  // =========================================================================
  it('6. returns JSON 200 for upi:// form checkout and blocks cross-origin form POSTs with 403', async () => {
    dbHandle = await createTestDb();
    const ws = await seedWorkspace(dbHandle.db, {
      email: 'upi-stmt@test.local',
      plan: 'pro',
    });

    const statementToken = 'stmt_upi_test_token_123456';
    const [client] = await dbHandle.db
      .insert(schema.clients)
      .values({
        organizationId: ws.organization.id,
        name: 'UPI Client',
        email: 'upi@client.test',
        statementToken,
      })
      .returning();

    const upiLink = 'upi://pay?pa=merchant@upi&pn=Merchant&am=250.00&cu=INR';
    await dbHandle.db.insert(schema.invoices).values({
      organizationId: ws.organization.id,
      createdByUserId: ws.user.id,
      clientId: client.id,
      invoiceNumber: 'INV-UPI-1',
      publicToken: 'tok_upi_1_abcdefghijkl',
      status: 'Sent',
      sentAt: new Date(),
      issueDate: '2026-12-20',
      currencyCode: 'INR',
      currencySymbol: '₹',
      clientSnapshot: { name: 'UPI Client', address: '' },
      subtotalMu: 25000,
      grandTotalMu: 25000,
      balanceDueMu: 25000,
      paymentLink: upiLink,
    });

    // Cross-origin form submission (mismatched origin) -> 403
    const crossOriginRes = await STATEMENT_CHECKOUT_POST(
      new Request(`http://localhost:3000/api/s/${statementToken}/checkout`, {
        method: 'POST',
        headers: {
          origin: 'https://evil.example',
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: 'currencyCode=INR',
      }),
      { params: Promise.resolve({ token: statementToken }) }
    );
    expect(crossOriginRes.status).toBe(403);

    // Cross-origin form submission (missing origin and non-same-origin sec-fetch-site) -> 403
    const missingOriginRes = await STATEMENT_CHECKOUT_POST(
      new Request(`http://localhost:3000/api/s/${statementToken}/checkout`, {
        method: 'POST',
        headers: {
          'sec-fetch-site': 'cross-site',
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: 'currencyCode=INR',
      }),
      { params: Promise.resolve({ token: statementToken }) }
    );
    expect(missingOriginRes.status).toBe(403);

    // Same-origin form submission with upi:// paymentLink -> JSON 200 (no redirect crash)
    const upiRes = await STATEMENT_CHECKOUT_POST(
      new Request(`http://localhost:3000/api/s/${statementToken}/checkout`, {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3000',
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: 'currencyCode=INR',
      }),
      { params: Promise.resolve({ token: statementToken }) }
    );
    expect(upiRes.status).toBe(200);
    expect(await upiRes.json()).toMatchObject({
      provider: 'byo_link',
      url: upiLink,
    });
  });

  // =========================================================================
  // 7. forwardInboundSupportEmail HTML sanitization
  // =========================================================================
  it('7. strips dangerous HTML tags, handlers, and entity-obfuscated URIs while preserving safe <p> markup', async () => {
    let sentHtml = '';
    const mockResend = {
      emails: {
        receiving: {
          async get(id: string) {
            return {
              data: {
                id,
                from: 'Sender <sender@client.com>',
                to: ['support@freeinvoice.live'],
                subject: 'HTML sanitization test',
                text: 'Hello',
                html: [
                  '<p>Hello</p>',
                  '<img src="data:image/png;base64,iVBORw0KGgo=" alt="safe" />',
                  '<script>alert(1)</script>',
                  '<svg onload="alert(2)"><circle /></svg>',
                  '<img src=x onerror=alert(3)>',
                  '<img src="x"onerror="alert(1)">',
                  '<img/src="x"onerror="alert(1)">',
                  '<img src=`x onerror=alert(1)`>',
                  '<img src=`x onerror=alert(1)>',
                  '<img src=x title=foo=" onerror=alert(1)>',
                  '<img src=x =" onerror=alert(1)>',
                  '<iframe srcdoc="<script>alert(4)</script>"></iframe>',
                  '<button formaction="javascript:alert(5)">Pay</button>',
                  '<a href="javascript:alert(6)">click</a>',
                  '<a href="&#106;&#97;vascript&#58;alert(7)">obf1</a>',
                  '<a href="java&#x09;script:alert(8)">obf2</a>',
                  String.raw`<div style="width: e\78 pression(alert(1))">hi</div>`,
                  '<div style="width: expr/*x*/ession(alert(1))">hi</div>',
                  String.raw`<div style="background: url(java\73 cript:alert(1))">hi</div>`,
                  '<a href="data:image/svg+xml;base64,PHN2Zz4=">svg</a>',
                  '<a href="data:application/xhtml+xml;base64,PHg+">x</a>',
                ].join(''),
                reply_to: [],
                attachments: [],
              },
              error: null,
              headers: null,
            };
          },
        },
        async send(payload: Record<string, unknown>) {
          sentHtml = String(payload.html ?? '');
          return { data: { id: 'email_fwd_sanitized' }, error: null, headers: null };
        },
      },
    };

    const result = await emailMod.forwardInboundSupportEmail({
      emailId: 'email_xss_1',
      from: 'Sender <sender@client.com>',
      to: ['support@freeinvoice.live'],
      subject: 'HTML sanitization test',
      resendClient: mockResend as never,
    });

    expect(result).toEqual({ forwarded: true, id: 'email_fwd_sanitized' });
    expect(sentHtml).toContain('<p>Hello</p>');
    expect(sentHtml).toContain('data:image/png;base64,iVBORw0KGgo=');
    const lowerHtml = sentHtml.toLowerCase();
    expect(lowerHtml).not.toContain('<script');
    expect(lowerHtml).not.toContain('<svg');
    expect(lowerHtml).not.toContain('onerror=');
    expect(lowerHtml).not.toContain('srcdoc=');
    expect(lowerHtml).not.toContain('formaction=');
    expect(lowerHtml).not.toContain('javascript:');
    expect(lowerHtml).not.toContain('expression');
    expect(lowerHtml).not.toContain('url(');
    expect(lowerHtml).not.toContain('data:image/svg+xml');
    expect(lowerHtml).not.toContain('data:application/xhtml+xml');
  });
});
