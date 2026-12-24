import fs from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as LLMS_FULL_GET } from '../../app/llms-full.txt/route';
import * as ftuRoute from '../../app/api/v1/dashboard/ftu/route';
import { GET as INVOICES_GET, POST as INVOICES_POST } from '../../app/api/v1/invoices/route';
import {
  GET as INVOICE_GET,
  PATCH as INVOICE_PATCH,
  PUT as INVOICE_PUT,
} from '../../app/api/v1/invoices/[id]/route';
import { POST as CONVERT_POST } from '../../app/api/v1/invoices/[id]/convert/route';
import { POST as CREDITS_POST } from '../../app/api/v1/invoices/[id]/credits/route';
import { POST as PAYMENTS_POST } from '../../app/api/v1/invoices/[id]/payments/route';
import { POST as SEND_EMAIL_POST } from '../../app/api/v1/invoices/[id]/send-email/route';
import { POST as INVITE_ACCEPT_POST } from '../../app/api/v1/team/invitations/[id]/accept/route';
import { serializeInvoicesToCsv } from '../csvExport';
import { createBlankInvoice } from '../invoiceDefaults';
import { runArAutomation, sanitizeErrorForLog } from '../server/arAutomation';
import * as schema from '../server/db/schema';
import * as emailMod from '../server/email';
import { runMigrationImport } from '../server/migration';
import * as paymentsMod from '../server/payments';
import { resetRateLimitStoreForTests } from '../server/rateLimit';
import * as remindersEmailMod from '../server/remindersEmail';
import * as sessionMod from '../server/session';
import { DEFAULT_BUSINESS_PROFILE } from '../storage';
import { TOOL_PRESETS } from '../toolPresets';
import { createTestDb, seedWorkspace, type TestDbHandle } from './helpers/testDb';

const REPO_ROOT = path.resolve(__dirname, '../..');

function jsonReq(
  url: string,
  method: string,
  body?: unknown,
  extraHeaders?: Record<string, string>
) {
  return new Request(url, {
    method,
    headers: {
      origin: 'http://localhost:3000',
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(extraHeaders ?? {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

function makeInvoicePayload(overrides: Record<string, unknown> = {}) {
  return {
    invoiceNumber: 'INV-R2A-001',
    date: '2026-12-23',
    dueDate: '2027-01-22',
    paymentTerms: 'Net 30 Days',
    status: 'Sent',
    clientName: 'Acme Corp',
    clientEmail: 'billing@acme.test',
    clientAddress: '100 Main St',
    currencyCode: 'USD',
    currencySymbol: '$',
    invoiceDiscountType: 'flat',
    invoiceDiscountValue: 0,
    taxRate: 10,
    shippingFee: 0,
    amountPaid: 0,
    notes: '',
    paymentInstructions: '',
    terms: '',
    lineItems: [
      {
        id: 'li-1',
        description: 'Consulting Services',
        quantity: 1,
        unitType: 'flat',
        unitPrice: 110,
        discount: 0,
        taxable: true,
      },
    ],
    ...overrides,
  };
}

describe('R2a UI Cleanup — Milestone A Backend Contracts', () => {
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

  it('exposes computeNetPayableMu and rounds inclusive + withholding invoice lifecycle cleanly', async () => {
    const computeNetPayableMu = (
      paymentsMod as { computeNetPayableMu?: (g: number, bps?: number) => number }
    ).computeNetPayableMu;
    expect(typeof computeNetPayableMu).toBe('function');
    // $110.00 (11000 mu) with 10% (1000 bps) withholding -> $99.00 (9900 mu)
    expect(computeNetPayableMu!(11000, 1000)).toBe(9900);

    dbHandle = await createTestDb();
    const ctx = await seedWorkspace(dbHandle.db, { email: 'wht@test.local', plan: 'pro' });

    // Create invoice with taxMode: 'inclusive' (10% tax inside $110 = $100 subtotal + $10 tax = $110 grandTotal)
    // and withholdingRateBps: 1000 (10% WHT = $11 -> netPayable = $99)
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValue(ctx);
    const createRes = await INVOICES_POST(
      jsonReq('http://localhost:3000/api/v1/invoices', 'POST', makeInvoicePayload({
        taxMode: 'inclusive',
        withholdingRateBps: 1000,
        depositRequired: 25,
        reminderEnabled: false,
      }))
    );
    expect(createRes.status).toBe(201);
    const createdBody = (await createRes.json()) as { invoice: Record<string, unknown> };
    const invId = String(createdBody.invoice.id);

    expect(createdBody.invoice.taxMode).toBe('inclusive');
    expect(createdBody.invoice.withholdingRateBps).toBe(1000);
    expect(createdBody.invoice.grandTotal).toBe(110);
    expect(createdBody.invoice.taxTotal).toBe(10);
    expect(createdBody.invoice.withholdingTaxTotal).toBe(11);
    expect(createdBody.invoice.netPayable).toBe(99);
    expect(createdBody.invoice.balanceDue).toBe(99);
    expect(createdBody.invoice.depositRequired).toBe(25);
    expect(createdBody.invoice.reminderEnabled).toBe(false);

    // GET round-trip preserves inclusive + withholding + deposit + reminderEnabled
    const getRes = await INVOICE_GET(
      jsonReq(`http://localhost:3000/api/v1/invoices/${invId}`, 'GET'),
      { params: Promise.resolve({ id: invId }) }
    );
    expect(getRes.status).toBe(200);
    const fetched = ((await getRes.json()) as { invoice: Record<string, unknown> }).invoice;
    expect(fetched.taxMode).toBe('inclusive');
    expect(fetched.withholdingRateBps).toBe(1000);
    expect(fetched.netPayable).toBe(99);
    expect(fetched.balanceDue).toBe(99);

    // Overpayment above netPayable ($99) — even though <= grandTotal ($110) — MUST reject 400
    const overPayRes = await PAYMENTS_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${invId}/payments`, 'POST', {
        amount: 100,
        method: 'bank_transfer',
        sendReceipt: false,
      }),
      { params: Promise.resolve({ id: invId }) }
    );
    expect(overPayRes.status).toBe(400);

    // Partial payment $40 + final payment $59 -> transitions to Paid with balanceDueMu === 0
    const pay1Res = await PAYMENTS_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${invId}/payments`, 'POST', {
        amount: 40,
        method: 'bank_transfer',
        sendReceipt: false,
      }),
      { params: Promise.resolve({ id: invId }) }
    );
    expect(pay1Res.status).toBe(201);
    const pay1Body = (await pay1Res.json()) as { invoice: Record<string, unknown> };
    expect(pay1Body.invoice.status).toBe('Sent');
    expect(pay1Body.invoice.balanceDue).toBe(59);

    const pay2Res = await PAYMENTS_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${invId}/payments`, 'POST', {
        amount: 59,
        method: 'ach',
        sendReceipt: false,
      }),
      { params: Promise.resolve({ id: invId }) }
    );
    expect(pay2Res.status).toBe(201);
    const pay2Body = (await pay2Res.json()) as { invoice: Record<string, unknown> };
    expect(pay2Body.invoice.status).toBe('Paid');
    expect(pay2Body.invoice.amountPaid).toBe(99);
    expect(pay2Body.invoice.balanceDue).toBe(0);
  });

  it('keeps PATCH/PUT ledger-aligned for withholding invoices, Mark Paid cycles, and shrinking PUT totals', async () => {
    dbHandle = await createTestDb();
    const ctx = await seedWorkspace(dbHandle.db, { email: 'ledger-put@test.local', plan: 'pro' });
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValue(ctx);

    // 1. Create invoice: $200 grandTotal, 10% WHT -> $180 netPayable
    const createRes = await INVOICES_POST(
      jsonReq('http://localhost:3000/api/v1/invoices', 'POST', makeInvoicePayload({
        invoiceNumber: 'INV-LEDGER-1',
        taxRate: 0,
        withholdingRateBps: 1000,
        lineItems: [
          {
            id: 'li-1',
            description: 'Retainer',
            quantity: 1,
            unitType: 'flat',
            unitPrice: 200,
            discount: 0,
            taxable: false,
          },
        ],
      }))
    );
    expect(createRes.status).toBe(201);
    const invId = String(((await createRes.json()) as { invoice: { id: string } }).invoice.id);

    // Partial payment $100 -> ledger row exists, remaining netPayable = $80
    const p1 = await PAYMENTS_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${invId}/payments`, 'POST', {
        amount: 100,
        method: 'bank_transfer',
        sendReceipt: false,
      }),
      { params: Promise.resolve({ id: invId }) }
    );
    expect(p1.status).toBe(201);

    // Manual non-Paid amountPaid edit via PATCH while ledger rows exist -> 400 validation_error
    const badPatch = await INVOICE_PATCH(
      jsonReq(`http://localhost:3000/api/v1/invoices/${invId}`, 'PATCH', {
        amountPaid: 50,
      }),
      { params: Promise.resolve({ id: invId }) }
    );
    expect(badPatch.status).toBe(400);

    // PATCH { status: 'Paid' } inserts manual settlement row for remaining $80 -> amountPaid = $180 (not $200!)
    const markPaid1 = await INVOICE_PATCH(
      jsonReq(`http://localhost:3000/api/v1/invoices/${invId}`, 'PATCH', {
        status: 'Paid',
      }),
      { params: Promise.resolve({ id: invId }) }
    );
    expect(markPaid1.status).toBe(200);
    const mp1Body = (await markPaid1.json()) as { invoice: Record<string, unknown> };
    expect(mp1Body.invoice.status).toBe('Paid');
    expect(mp1Body.invoice.amountPaid).toBe(180);
    expect(mp1Body.invoice.balanceDue).toBe(0);

    // Repeated Mark Paid -> edit amount up to $300 ($270 net) -> Mark Paid cycle without idempotency collision
    const growPut = await INVOICE_PUT(
      jsonReq(`http://localhost:3000/api/v1/invoices/${invId}`, 'PUT', makeInvoicePayload({
        invoiceNumber: 'INV-LEDGER-1',
        status: 'Sent',
        taxRate: 0,
        withholdingRateBps: 1000,
        lineItems: [
          {
            id: 'li-1',
            description: 'Retainer Expanded',
            quantity: 1,
            unitType: 'flat',
            unitPrice: 300,
            discount: 0,
            taxable: false,
          },
        ],
      })),
      { params: Promise.resolve({ id: invId }) }
    );
    expect(growPut.status).toBe(200);
    const growBody = (await growPut.json()) as { invoice: Record<string, unknown> };
    expect(growBody.invoice.status).toBe('Sent');
    expect(growBody.invoice.amountPaid).toBe(180);
    expect(growBody.invoice.balanceDue).toBe(90);

    const markPaid2 = await INVOICE_PATCH(
      jsonReq(`http://localhost:3000/api/v1/invoices/${invId}`, 'PATCH', {
        status: 'Paid',
      }),
      { params: Promise.resolve({ id: invId }) }
    );
    expect(markPaid2.status).toBe(200);
    const mp2Body = (await markPaid2.json()) as { invoice: Record<string, unknown> };
    expect(mp2Body.invoice.status).toBe('Paid');
    expect(mp2Body.invoice.amountPaid).toBe(270);
    expect(mp2Body.invoice.balanceDue).toBe(0);

    // PUT shrinking netPayable ($90) below totalSettled ($270) with status: 'Sent' flips cleanly to Paid via recomputeInvoiceSettlement
    const shrinkPut = await INVOICE_PUT(
      jsonReq(`http://localhost:3000/api/v1/invoices/${invId}`, 'PUT', makeInvoicePayload({
        invoiceNumber: 'INV-LEDGER-1',
        status: 'Sent',
        taxRate: 0,
        withholdingRateBps: 1000,
        lineItems: [
          {
            id: 'li-1',
            description: 'Retainer Shrunk',
            quantity: 1,
            unitType: 'flat',
            unitPrice: 100,
            discount: 0,
            taxable: false,
          },
        ],
      })),
      { params: Promise.resolve({ id: invId }) }
    );
    expect(shrinkPut.status).toBe(200);
    const shrinkBody = (await shrinkPut.json()) as { invoice: Record<string, unknown> };
    expect(shrinkBody.invoice.status).toBe('Paid');
    expect(shrinkBody.invoice.balanceDue).toBe(0);
  });

  it('caps /credits and /convert against netPayableMu and initializes converted/recurring balanceDueMu to netPayableMu', async () => {
    dbHandle = await createTestDb();
    const ctx = await seedWorkspace(dbHandle.db, { email: 'conv-wht@test.local', plan: 'pro' });
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValue(ctx);
    vi.spyOn(remindersEmailMod, 'sendRecurringInvoiceNoticeEmail').mockResolvedValue({
      id: 're_mock_1',
      delivered: true,
    });

    // Estimate with $100 grandTotal + 10% WHT -> $90 netPayable
    const estRes = await INVOICES_POST(
      jsonReq('http://localhost:3000/api/v1/invoices', 'POST', makeInvoicePayload({
        invoiceNumber: 'EST-WHT-1',
        documentType: 'estimate',
        taxRate: 0,
        withholdingRateBps: 1000,
        lineItems: [
          {
            id: 'li-1',
            description: 'Estimate Phase 1',
            quantity: 1,
            unitType: 'flat',
            unitPrice: 100,
            discount: 0,
            taxable: false,
          },
        ],
      }))
    );
    expect(estRes.status).toBe(201);
    const estId = String(((await estRes.json()) as { invoice: { id: string } }).invoice.id);

    // Credit note > $90 netPayable (e.g. $95) MUST fail 400
    const badCredit = await CREDITS_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${estId}/credits`, 'POST', {
        amount: 95,
        reason: 'Too high',
      }),
      { params: Promise.resolve({ id: estId }) }
    );
    expect(badCredit.status).toBe(400);

    // Deposit $30 on estimate, then convert -> converted invoice balanceDue should be $60 ($90 - $30), NOT $70
    const depRes = await PAYMENTS_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${estId}/payments`, 'POST', {
        amount: 30,
        method: 'card',
        sendReceipt: false,
      }),
      { params: Promise.resolve({ id: estId }) }
    );
    expect(depRes.status).toBe(201);

    const convRes = await CONVERT_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${estId}/convert`, 'POST'),
      { params: Promise.resolve({ id: estId }) }
    );
    expect(convRes.status).toBe(201);
    const convBody = (await convRes.json()) as { invoice: Record<string, unknown> };
    expect(convBody.invoice.withholdingRateBps).toBe(1000);
    expect(convBody.invoice.netPayable).toBe(90);
    expect(convBody.invoice.amountPaid).toBe(30);
    expect(convBody.invoice.balanceDue).toBe(60);

    // Recurring invoice cloning with withholdingRateBps: 1000 sets cloned balanceDueMu = netPayableMu ($90) & emails $90
    const srcInvRes = await INVOICES_POST(
      jsonReq('http://localhost:3000/api/v1/invoices', 'POST', makeInvoicePayload({
        invoiceNumber: 'INV-REC-SRC',
        taxRate: 0,
        withholdingRateBps: 1000,
        lineItems: [
          {
            id: 'li-1',
            description: 'Monthly Support',
            quantity: 1,
            unitType: 'flat',
            unitPrice: 100,
            discount: 0,
            taxable: false,
          },
        ],
      }))
    );
    const srcInvId = String(((await srcInvRes.json()) as { invoice: { id: string } }).invoice.id);
    const todayIso = new Date().toISOString().slice(0, 10);

    await dbHandle.db.insert(schema.recurringSchedules).values({
      organizationId: ctx.organization.id,
      sourceInvoiceId: srcInvId,
      frequency: 'monthly',
      nextRunDate: todayIso,
      autoSend: true,
      active: true,
      createdByUserId: ctx.user.id,
    });

    const arSummary = await runArAutomation(new Date(`${todayIso}T12:00:00Z`));
    expect(arSummary.recurring.generated).toBe(1);
    expect(remindersEmailMod.sendRecurringInvoiceNoticeEmail).toHaveBeenCalledTimes(1);
    const emailArg = vi.mocked(remindersEmailMod.sendRecurringInvoiceNoticeEmail).mock.calls[0]?.[0];
    expect(emailArg?.amountFormatted).toContain('90.00');
    expect(emailArg?.amountFormatted).not.toContain('100.00');
  });

  it('migration import and CSV export preserve inclusive tax, withholding, and netPayable Paid amounts', async () => {
    dbHandle = await createTestDb();
    const ctx = await seedWorkspace(dbHandle.db, { email: 'mig-wht@test.local', plan: 'pro' });

    const inv = createBlankInvoice(DEFAULT_BUSINESS_PROFILE, 'INV-MIG-WHT', {
      withSampleItem: false,
    });
    const payload = {
      profile: DEFAULT_BUSINESS_PROFILE,
      clients: [],
      items: [],
      invoices: [
        {
          ...inv,
          status: 'Paid',
          taxRate: 10,
          taxMode: 'inclusive',
          withholdingRateBps: 1000,
          depositRequired: 20,
          reminderEnabled: false,
          amountPaid: 99,
          lineItems: [
            {
              id: 'li-1',
              description: 'Inclusive Item',
              quantity: 1,
              unitType: 'flat',
              unitPrice: 110,
              discount: 0,
              taxable: true,
            },
          ],
        },
      ],
    };

    const migRes = await runMigrationImport(ctx, payload as never);
    expect(migRes.imported.invoices).toBe(1);

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ctx);
    const listRes = await INVOICES_GET(new Request('http://localhost:3000/api/v1/invoices'));
    const listBody = (await listRes.json()) as { invoices: Array<Record<string, unknown>> };
    const importedInv = listBody.invoices.find((i) => i.invoiceNumber === 'INV-MIG-WHT');
    expect(importedInv).toBeTruthy();
    expect(importedInv!.taxMode).toBe('inclusive');
    expect(importedInv!.withholdingRateBps).toBe(1000);
    expect(importedInv!.grandTotal).toBe(110);
    expect(importedInv!.netPayable).toBe(99);
    expect(importedInv!.amountPaid).toBe(99);
    expect(importedInv!.balanceDue).toBe(0);

    const csv = serializeInvoicesToCsv([importedInv as never]);
    expect(csv).toContain('INV-MIG-WHT,Paid');
    expect(csv).toContain(',110.00,99.00,0.00,');
  });

  it('rate-limits POST /payments even when sendReceipt is false and marks receipt 429 as rate_limited', async () => {
    dbHandle = await createTestDb();
    const establishedDate = new Date(Date.now() - 40 * 86_400_000);
    const baseCtx = await seedWorkspace(dbHandle.db, { email: 'pay-rl@test.local', plan: 'pro' });
    await dbHandle.db
      .update(schema.organization)
      .set({ createdAt: establishedDate })
      .where(eq(schema.organization.id, baseCtx.organization.id));
    const ctx = {
      ...baseCtx,
      organization: { ...baseCtx.organization, createdAt: establishedDate },
    };
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValue(ctx);
    vi.spyOn(emailMod, 'sendPaymentReceiptEmail').mockResolvedValue({
      id: 'rcpt_1',
      delivered: true,
      skipped: false,
    });

    const createRes = await INVOICES_POST(
      jsonReq('http://localhost:3000/api/v1/invoices', 'POST', makeInvoicePayload({
        invoiceNumber: 'INV-PAY-RL',
        taxRate: 0,
        lineItems: [
          {
            id: 'li-1',
            description: 'Work',
            quantity: 1,
            unitType: 'flat',
            unitPrice: 10000,
            discount: 0,
            taxable: false,
          },
        ],
      }))
    );
    const invId = String(((await createRes.json()) as { invoice: { id: string } }).invoice.id);

    // Trigger 30 receipt emails to exhaust receipt-email rate limit (limit 30 / 300s)
    for (let i = 0; i < 30; i++) {
      const r = await PAYMENTS_POST(
        jsonReq(`http://localhost:3000/api/v1/invoices/${invId}/payments`, 'POST', {
          amount: 1,
          method: 'cash',
          sendReceipt: true,
        }),
        { params: Promise.resolve({ id: invId }) }
      );
      expect(r.status).toBe(201);
    }

    // 31st payment with sendReceipt: true -> payment still commits (201), receiptSkippedReason === 'rate_limited'
    const rlReceiptRes = await PAYMENTS_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${invId}/payments`, 'POST', {
        amount: 1,
        method: 'cash',
        sendReceipt: true,
      }),
      { params: Promise.resolve({ id: invId }) }
    );
    expect(rlReceiptRes.status).toBe(201);
    const rlReceiptBody = (await rlReceiptRes.json()) as { receiptSkippedReason: string | null };
    expect(rlReceiptBody.receiptSkippedReason).toBe('rate_limited');

    // Continue up to 60 total payments-write calls/min with sendReceipt: false -> 61st returns 429
    for (let i = 31; i < 60; i++) {
      const r = await PAYMENTS_POST(
        jsonReq(`http://localhost:3000/api/v1/invoices/${invId}/payments`, 'POST', {
          amount: 1,
          method: 'cash',
          sendReceipt: false,
        }),
        { params: Promise.resolve({ id: invId }) }
      );
      expect(r.status).toBe(201);
    }

    const blocked61 = await PAYMENTS_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${invId}/payments`, 'POST', {
        amount: 1,
        method: 'cash',
        sendReceipt: false,
      }),
      { params: Promise.resolve({ id: invId }) }
    );
    expect(blocked61.status).toBe(429);
  });

  it('writes team.invitation_accepted audit log without raw email PII in diffJson', async () => {
    dbHandle = await createTestDb();
    const ownerCtx = await seedWorkspace(dbHandle.db, { email: 'owner-aud@test.local', plan: 'business' });
    await dbHandle.db
      .update(schema.organization)
      .set({ seatsPurchased: 3, type: 'team' })
      .where(eq(schema.organization.id, ownerCtx.organization.id));
    const inviteeId = 'usr_invitee_aud';
    const inviteeEmail = 'secret-invitee@example.com';

    await dbHandle.db.insert(schema.user).values({
      id: inviteeId,
      email: inviteeEmail,
      name: 'Invitee',
      emailVerified: true,
    });

    const [inv] = await dbHandle.db
      .insert(schema.invitation)
      .values({
        id: 'inv_aud_123456',
        organizationId: ownerCtx.organization.id,
        email: inviteeEmail,
        role: 'member',
        status: 'pending',
        expiresAt: new Date(Date.now() + 86_400_000),
        inviterId: ownerCtx.user.id,
      })
      .returning();

    vi.spyOn(sessionMod, 'getAuthenticatedIdentity').mockResolvedValueOnce({
      user: {
        id: inviteeId,
        email: inviteeEmail,
        emailVerified: true,
        name: 'Invitee',
        image: null,
        trialClaimedAt: null,
        activeOrganizationId: null,
      },
      sessionId: null,
      provider: 'clerk',
    });

    const res = await INVITE_ACCEPT_POST(
      jsonReq(`http://localhost:3000/api/v1/team/invitations/${inv.id}/accept`, 'POST'),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(res.status).toBe(200);

    const logs = await dbHandle.db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.action, 'team.invitation_accepted'));
    expect(logs.length).toBe(1);
    expect(logs[0].entityType).toBe('invitation');
    expect(logs[0].entityId).toBe(inv.id);
    expect(JSON.stringify(logs[0].diffJson ?? {})).not.toContain(inviteeEmail);
  });

  it('sets noindex and no-store headers on /dashboard/:path* in next.config.ts', async () => {
    const mod = await import('../../next.config');
    const cfg = mod.default;
    const headersList = await cfg.headers!();
    const dashRule = headersList.find((h) => h.source === '/dashboard/:path*');
    expect(dashRule).toBeTruthy();
    expect(dashRule!.headers).toEqual(
      expect.arrayContaining([
        { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        { key: 'Cache-Control', value: 'no-store' },
      ])
    );
  });

  it('logs sanitized diagnostic without client PII or credentials on unexpected recurring schedule errors', async () => {
    dbHandle = await createTestDb();
    const ctx = await seedWorkspace(dbHandle.db, { email: 'ar-err@test.local', plan: 'pro' });
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValue(ctx);

    const createRes = await INVOICES_POST(
      jsonReq('http://localhost:3000/api/v1/invoices', 'POST', makeInvoicePayload({
        invoiceNumber: 'INV-AR-ERR',
      }))
    );
    const invId = String(((await createRes.json()) as { invoice: { id: string } }).invoice.id);
    const todayIso = new Date().toISOString().slice(0, 10);

    await dbHandle.db.insert(schema.recurringSchedules).values({
      organizationId: ctx.organization.id,
      sourceInvoiceId: invId,
      frequency: 'monthly',
      nextRunDate: todayIso,
      autoSend: false,
      active: true,
      createdByUserId: ctx.user.id,
    });

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const originalTx = dbHandle.db.transaction.bind(dbHandle.db);
    vi.spyOn(dbHandle.db, 'transaction').mockImplementationOnce(() => {
      throw new Error(
        'DB failure for client@secret-domain.com using https://user:supersecret@db.example.com/app'
      );
    });
    // Ensure non-mocked calls still work if any
    expect(typeof originalTx).toBe('function');

    const res = await runArAutomation(new Date(`${todayIso}T12:00:00Z`));
    expect(res.recurring.failed).toBe(1);
    expect(errSpy).toHaveBeenCalled();
    const logged = errSpy.mock.calls.flat().map(String).join(' ');
    expect(logged).not.toContain('client@secret-domain.com');
    expect(logged).not.toContain('supersecret');
  });

  it('includes /tools and all 6 /tools/[slug] links in /llms-full.txt', async () => {
    const res = await LLMS_FULL_GET();
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('https://www.freeinvoice.live/tools');
    expect(TOOL_PRESETS.length).toBeGreaterThanOrEqual(6);
    for (const preset of TOOL_PRESETS) {
      expect(text).toContain(`https://www.freeinvoice.live/tools/${preset.slug}`);
    }
  });

  it('maps email provider failure in POST /send-email to 502 email_delivery_failed (never generic 500)', async () => {
    dbHandle = await createTestDb();
    const baseCtx = await seedWorkspace(dbHandle.db, { email: 'send-fail@test.local', plan: 'pro' });
    const ctx = { ...baseCtx, user: { ...baseCtx.user, emailVerified: true } };
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValue(ctx);
    vi.spyOn(emailMod, 'sendInvoiceEmail').mockRejectedValueOnce(new Error('Resend upstream 503'));

    const createRes = await INVOICES_POST(
      jsonReq('http://localhost:3000/api/v1/invoices', 'POST', makeInvoicePayload({
        invoiceNumber: 'INV-SEND-502',
      }))
    );
    const invId = String(((await createRes.json()) as { invoice: { id: string } }).invoice.id);

    const sendRes = await SEND_EMAIL_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${invId}/send-email`, 'POST', {
        to: 'recipient@example.com',
        note: 'Please pay',
      }),
      { params: Promise.resolve({ id: invId }) }
    );
    expect(sendRes.status).toBe(502);
    const body = (await sendRes.json()) as { error: string; message: string };
    expect(body.error).toBe('email_delivery_failed');
    expect(body.message).not.toBe('Something went wrong.');
  });

  it('exposes GET /api/v1/dashboard/ftu returning dismissed, dismissedAt, and reviewLinkUrl', async () => {
    const ftuGet = (ftuRoute as { GET?: (req: Request) => Promise<Response> }).GET;
    expect(typeof ftuGet).toBe('function');

    dbHandle = await createTestDb();
    const ctx = await seedWorkspace(dbHandle.db, { email: 'ftu-get@test.local', plan: 'pro' });
    await dbHandle.db
      .update(schema.organization)
      .set({ reviewLinkUrl: 'https://g.page/r/example/review' })
      .where(eq(schema.organization.id, ctx.organization.id));

    const [updatedOrg] = await dbHandle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, ctx.organization.id));

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce({
      ...ctx,
      organization: updatedOrg,
    });

    const res = await ftuGet!(new Request('http://localhost:3000/api/v1/dashboard/ftu'));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      dismissed: boolean;
      dismissedAt: string | null;
      reviewLinkUrl: string | null;
    };
    expect(body).toEqual({
      dismissed: false,
      dismissedAt: null,
      reviewLinkUrl: 'https://g.page/r/example/review',
    });
  });

  it('keeps existing German/French/Spanish invoiceLanguage records readable and exportable', async () => {
    dbHandle = await createTestDb();
    const ctx = await seedWorkspace(dbHandle.db, { email: 'legacy-lang@test.local', plan: 'pro' });
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValue(ctx);

    for (const lang of ['de', 'fr', 'es'] as const) {
      const res = await INVOICES_POST(
        jsonReq('http://localhost:3000/api/v1/invoices', 'POST', makeInvoicePayload({
          invoiceNumber: `INV-LANG-${lang.toUpperCase()}`,
          invoiceLanguage: lang,
        }))
      );
      expect(res.status).toBe(201);
      const body = (await res.json()) as { invoice: { id: string; invoiceLanguage: string } };
      expect(body.invoice.invoiceLanguage).toBe(lang);

      const getRes = await INVOICE_GET(
        jsonReq(`http://localhost:3000/api/v1/invoices/${body.invoice.id}`, 'GET'),
        { params: Promise.resolve({ id: body.invoice.id }) }
      );
      expect(getRes.status).toBe(200);
    }

    expect(fs.existsSync(path.join(REPO_ROOT, 'docs', 'ab-testing-backlog.md'))).toBe(true);
  });

  it('sanitizeErrorForLog redacts DB credentials, emails, Bearer tokens, and key/token/secret params', () => {
    const redactedDb = sanitizeErrorForLog(
      new Error('Connection failed for postgres://dbuser:s3cr3tPass@db.internal:5432/app')
    );
    expect(redactedDb).toContain('postgres://[redacted]@db.internal:5432/app');
    expect(redactedDb).not.toContain('s3cr3tPass');
    expect(redactedDb).not.toContain('dbuser');

    const redactedAuth = sanitizeErrorForLog(
      new Error(
        'Notify client@secret-domain.com failed: Bearer sk_live_987654321 api_key=ak_live_111 token="tok_222" secret:sec_333'
      )
    );
    expect(redactedAuth).toContain('[redacted-email]');
    expect(redactedAuth).toContain('Bearer [redacted]');
    expect(redactedAuth).toContain('api_key=[redacted]');
    expect(redactedAuth).toContain('token=[redacted]');
    expect(redactedAuth).toContain('secret=[redacted]');
    expect(redactedAuth).not.toContain('client@secret-domain.com');
    expect(redactedAuth).not.toContain('sk_live_987654321');
    expect(redactedAuth).not.toContain('ak_live_111');
    expect(redactedAuth).not.toContain('tok_222');
    expect(redactedAuth).not.toContain('sec_333');
  });

  it('rejects non-ledger PUT with status Paid when stale amountPaid exceeds withholding netPayable', async () => {
    dbHandle = await createTestDb();
    const ctx = await seedWorkspace(dbHandle.db, { email: 'nonledger-over@test.local', plan: 'pro' });
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValue(ctx);

    const createRes = await INVOICES_POST(
      jsonReq('http://localhost:3000/api/v1/invoices', 'POST', makeInvoicePayload({
        invoiceNumber: 'INV-NONLEDGER-WHT',
        taxRate: 0,
        withholdingRateBps: 1000,
        lineItems: [
          {
            id: 'li-1',
            description: 'Work',
            quantity: 1,
            unitType: 'flat',
            unitPrice: 100,
            discount: 0,
            taxable: false,
          },
        ],
      }))
    );
    expect(createRes.status).toBe(201);
    const invId = String(((await createRes.json()) as { invoice: { id: string } }).invoice.id);

    const putOverRes = await INVOICE_PUT(
      jsonReq(`http://localhost:3000/api/v1/invoices/${invId}`, 'PUT', makeInvoicePayload({
        invoiceNumber: 'INV-NONLEDGER-WHT',
        status: 'Paid',
        taxRate: 0,
        withholdingRateBps: 1000,
        amountPaid: 100, // netPayable is 90; stale 100 must be rejected
        lineItems: [
          {
            id: 'li-1',
            description: 'Work',
            quantity: 1,
            unitType: 'flat',
            unitPrice: 100,
            discount: 0,
            taxable: false,
          },
        ],
      })),
      { params: Promise.resolve({ id: invId }) }
    );
    expect(putOverRes.status).toBe(400);
  });

  it('rejects ledger-backed PATCH and PUT with status Paid and mismatched amountPaid', async () => {
    dbHandle = await createTestDb();
    const ctx = await seedWorkspace(dbHandle.db, { email: 'ledger-mismatch@test.local', plan: 'pro' });
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValue(ctx);

    const createRes = await INVOICES_POST(
      jsonReq('http://localhost:3000/api/v1/invoices', 'POST', makeInvoicePayload({
        invoiceNumber: 'INV-LEDGER-MISMATCH',
        taxRate: 0,
        lineItems: [
          {
            id: 'li-1',
            description: 'Work',
            quantity: 1,
            unitType: 'flat',
            unitPrice: 100,
            discount: 0,
            taxable: false,
          },
        ],
      }))
    );
    expect(createRes.status).toBe(201);
    const invId = String(((await createRes.json()) as { invoice: { id: string } }).invoice.id);

    const partialRes = await PAYMENTS_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${invId}/payments`, 'POST', {
        amount: 40,
        method: 'bank_transfer',
        sendReceipt: false,
      }),
      { params: Promise.resolve({ id: invId }) }
    );
    expect(partialRes.status).toBe(201);

    const patchBadRes = await INVOICE_PATCH(
      jsonReq(`http://localhost:3000/api/v1/invoices/${invId}`, 'PATCH', {
        status: 'Paid',
        amountPaid: 10,
      }),
      { params: Promise.resolve({ id: invId }) }
    );
    expect(patchBadRes.status).toBe(400);

    const putBadRes = await INVOICE_PUT(
      jsonReq(`http://localhost:3000/api/v1/invoices/${invId}`, 'PUT', makeInvoicePayload({
        invoiceNumber: 'INV-LEDGER-MISMATCH',
        status: 'Paid',
        taxRate: 0,
        amountPaid: 10,
        lineItems: [
          {
            id: 'li-1',
            description: 'Work',
            quantity: 1,
            unitType: 'flat',
            unitPrice: 100,
            discount: 0,
            taxable: false,
          },
        ],
      })),
      { params: Promise.resolve({ id: invId }) }
    );
    expect(putBadRes.status).toBe(400);

    const checkRes = await INVOICE_GET(
      jsonReq(`http://localhost:3000/api/v1/invoices/${invId}`, 'GET'),
      { params: Promise.resolve({ id: invId }) }
    );
    expect(checkRes.status).toBe(200);
    const checkBody = (await checkRes.json()) as { invoice: Record<string, unknown> };
    expect(checkBody.invoice.status).toBe('Sent');
    expect(checkBody.invoice.amountPaid).toBe(40);
    expect(checkBody.invoice.balanceDue).toBe(60);
  });
});
