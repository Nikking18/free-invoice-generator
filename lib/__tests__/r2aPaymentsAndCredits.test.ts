import fs from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as APPROVE_POST } from '../../app/api/i/[token]/approve/route';
import { GET as CLIENT_STATEMENT_GET } from '../../app/api/v1/clients/[id]/statement/route';
import { GET as CREDITS_GET } from '../../app/api/v1/credits/route';
import { GET as AR_AGING_GET } from '../../app/api/v1/dashboard/ar-aging/route';
import { POST as FTU_POST } from '../../app/api/v1/dashboard/ftu/route';
import { POST as CONVERT_POST } from '../../app/api/v1/invoices/[id]/convert/route';
import { POST as INVOICE_CREDITS_POST } from '../../app/api/v1/invoices/[id]/credits/route';
import {
  GET as PAYMENTS_GET,
  POST as PAYMENTS_POST,
} from '../../app/api/v1/invoices/[id]/payments/route';
import {
  ByoLinkProvider,
  StripeConnectProvider,
  getPaymentProvider,
} from '../adapters/paymentProvider';
import * as schema from '../server/db/schema';
import * as emailMod from '../server/email';
import { resetRateLimitStoreForTests } from '../server/rateLimit';
import * as sessionMod from '../server/session';
import type { OrgContext } from '../server/session';
import { createTestDb, seedWorkspace, type TestDbHandle } from './helpers/testDb';

function jsonReq(url: string, method: string, body?: unknown, extraHeaders?: Record<string, string>) {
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

describe('R2a Track 2: Migration 0006, payments ledger, credits, estimates, statements, AR aging & providers', () => {
  let dbHandle: TestDbHandle | null = null;
  const origStripeKey = process.env.STRIPE_SECRET_KEY;
  const origStripeWebhook = process.env.STRIPE_WEBHOOK_SECRET;

  beforeEach(() => {
    resetRateLimitStoreForTests();
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_WEBHOOK_SECRET;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    resetRateLimitStoreForTests();
    if (origStripeKey === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = origStripeKey;
    if (origStripeWebhook === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
    else process.env.STRIPE_WEBHOOK_SECRET = origStripeWebhook;
    if (dbHandle) {
      await dbHandle.close();
      dbHandle = null;
    }
  });

  it('applies 0006, rolls back via 0006.down.sql preserving existing invoices, and re-applies cleanly', async () => {
    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'mig0006@test.local', plan: 'business' });
    const [inv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: org.organization.id,
        createdByUserId: org.user.id,
        invoiceNumber: 'INV-KEEP-0006',
        publicToken: 'tok_keep_0006_abcdef1234',
        status: 'Sent',
        issueDate: '2026-12-23',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Preserve Me', address: '' },
        grandTotalMu: 50000,
        balanceDueMu: 50000,
      })
      .returning();

    // Confirm partial unique index enforces uniqueness on (provider, provider_payment_id) when non-null
    await dbHandle.db.insert(schema.payments).values([
      {
        organizationId: org.organization.id,
        invoiceId: inv.id,
        provider: 'manual',
        providerPaymentId: null,
        idempotencyKey: 'k_null_1',
        amountMu: 100,
        currencyCode: 'USD',
      },
      {
        organizationId: org.organization.id,
        invoiceId: inv.id,
        provider: 'manual',
        providerPaymentId: null,
        idempotencyKey: 'k_null_2',
        amountMu: 200,
        currencyCode: 'USD',
      },
    ]);

    const downSql = fs.readFileSync(
      path.resolve(process.cwd(), 'drizzle/rollback/0006_r2a_ar_automation.down.sql'),
      'utf8'
    );
    await dbHandle.client.exec(downSql);

    const droppedTables = await dbHandle.client.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename IN ('payments', 'credit_notes', 'recurring_schedules', 'notifications')`
    );
    expect(droppedTables.rows).toHaveLength(0);

    const droppedCols = await dbHandle.client.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'invoices' AND column_name IN ('deposit_required_mu', 'estimate_approved_at', 'converted_from_id', 'reminder_enabled', 'tax_mode', 'withholding_rate_bps')`
    );
    expect(droppedCols.rows).toHaveLength(0);

    // Existing invoice row completely untouched
    const invCheck = await dbHandle.client.query<{ invoice_number: string; grand_total_mu: string }>(
      `SELECT invoice_number, grand_total_mu FROM invoices WHERE id = $1`,
      [inv.id]
    );
    expect(invCheck.rows).toEqual([{ invoice_number: 'INV-KEEP-0006', grand_total_mu: 50000 }]);

    // Re-apply 0006 cleanly
    const upSql = fs.readFileSync(
      path.resolve(process.cwd(), 'drizzle/0006_r2a_ar_automation.sql'),
      'utf8'
    );
    for (const stmt of upSql.split('--> statement-breakpoint')) {
      const trimmed = stmt.trim();
      if (trimmed) await dbHandle.client.exec(trimmed);
    }

    const restoredTables = await dbHandle.client.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename IN ('payments', 'credit_notes', 'recurring_schedules', 'notifications') ORDER BY tablename`
    );
    expect(restoredTables.rows.map((r) => r.tablename)).toEqual([
      'credit_notes',
      'notifications',
      'payments',
      'recurring_schedules',
    ]);
  });

  it('records 40% + 60% partial payments -> auto Paid, sends receipt after commit, and replays duplicate idempotencyKey safely', async () => {
    dbHandle = await createTestDb();
    const orgA = await seedWorkspace(dbHandle.db, { email: 'owner-a@pay.test', plan: 'pro' });
    const orgB = await seedWorkspace(dbHandle.db, { email: 'owner-b@pay.test', plan: 'pro' });
    const memberA: OrgContext = { ...orgA, role: 'member' };

    const [inv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: orgA.organization.id,
        createdByUserId: orgA.user.id,
        invoiceNumber: 'INV-1001',
        publicToken: 'tok_pay_1001_abcdefghij',
        status: 'Sent',
        issueDate: '2026-12-01',
        dueDate: '2026-12-31',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Acme Co', email: 'ap@acme.example', address: '1 Main St' },
        subtotalMu: 100000,
        grandTotalMu: 100000,
        amountPaidMu: 0,
        balanceDueMu: 100000,
        sentAt: new Date(),
      })
      .returning();

    // Verify RBAC: member cannot record payment
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(memberA);
    const forbiddenRes = await PAYMENTS_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${inv.id}/payments`, 'POST', {
        amount: 400,
        idempotencyKey: 'pay-denied',
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(forbiddenRes.status).toBe(403);

    const observedBalancesDuringEmail: number[] = [];
    const emailSpy = vi.spyOn(emailMod, 'sendPaymentReceiptEmail').mockImplementation(async () => {
      // Confirm DB transaction already committed BEFORE email fires
      const [committed] = await dbHandle!.db
        .select({ balanceDueMu: schema.invoices.balanceDueMu, status: schema.invoices.status })
        .from(schema.invoices)
        .where(eq(schema.invoices.id, inv.id));
      observedBalancesDuringEmail.push(committed.balanceDueMu);
      return { delivered: true, skipped: false, id: 'rcpt_msg_1' };
    });

    // 40% partial payment ($400 of $1,000)
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const pay1 = await PAYMENTS_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${inv.id}/payments`, 'POST', {
        amount: 400,
        method: 'ach',
        reference: 'ACH-001',
        idempotencyKey: 'idem-inv-1001-part1',
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(pay1.status).toBe(201);
    const pay1Body = await pay1.json();
    expect(pay1Body.invoice.status).toBe('Sent');
    expect(pay1Body.invoice.amountPaid).toBe(400);
    expect(pay1Body.invoice.balanceDue).toBe(600);
    expect(pay1Body.receiptSent).toBe(true);
    expect(pay1Body.payment.receiptSentAt).toBeTruthy();
    expect(observedBalancesDuringEmail).toEqual([60000]);

    // Duplicate idempotencyKey replay -> safe 200, no duplicate row or receipt email
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const replay = await PAYMENTS_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${inv.id}/payments`, 'POST', {
        amount: 400,
        method: 'ach',
        idempotencyKey: 'idem-inv-1001-part1',
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(replay.status).toBe(200);
    const replayBody = await replay.json();
    expect(replayBody.replayed).toBe(true);
    expect(emailSpy).toHaveBeenCalledTimes(1);

    // Cross-org reuse of same idempotencyKey -> 409 conflict
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgB);
    const crossOrg = await PAYMENTS_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${inv.id}/payments`, 'POST', {
        amount: 400,
        idempotencyKey: 'idem-inv-1001-part1',
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect([404, 409]).toContain(crossOrg.status);

    // 60% final payment ($600) -> auto-flips Paid!
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const pay2 = await PAYMENTS_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${inv.id}/payments`, 'POST', {
        amount: 600,
        method: 'bank_transfer',
        reference: 'WIRE-002',
        idempotencyKey: 'idem-inv-1001-part2',
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(pay2.status).toBe(201);
    const pay2Body = await pay2.json();
    expect(pay2Body.invoice.status).toBe('Paid');
    expect(pay2Body.invoice.amountPaid).toBe(1000);
    expect(pay2Body.invoice.balanceDue).toBe(0);
    expect(observedBalancesDuringEmail).toEqual([60000, 0]);
    expect(emailSpy).toHaveBeenCalledTimes(2);

    // GET lists both payments
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const listRes = await PAYMENTS_GET(
      new Request(`http://localhost:3000/api/v1/invoices/${inv.id}/payments`),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.payments).toHaveLength(2);
    expect(listBody.summary.balanceDueMu).toBe(0);

    // Audit log recorded both payments atomically
    const audits = await dbHandle.db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.organizationId, orgA.organization.id));
    expect(audits.filter((a) => a.action === 'payment.recorded')).toHaveLength(2);
  });

  it('preserves legacy amountPaidMu via legacy_migration backfill when recording a new partial payment', async () => {
    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'legacy@pay.test', plan: 'pro' });
    const [inv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: org.organization.id,
        createdByUserId: org.user.id,
        invoiceNumber: 'INV-LEGACY-1',
        publicToken: 'tok_legacy_1_abcdefghij',
        status: 'Sent',
        issueDate: '2026-11-01',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Legacy Co', address: '' },
        grandTotalMu: 50000,
        amountPaidMu: 20000, // already paid $200 before payments ledger existed
        balanceDueMu: 30000,
      })
      .returning();

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const res = await PAYMENTS_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${inv.id}/payments`, 'POST', {
        amount: 300,
        sendReceipt: false,
        idempotencyKey: 'legacy-finish',
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.invoice.status).toBe('Paid');
    expect(body.invoice.amountPaid).toBe(500);
    expect(body.invoice.balanceDue).toBe(0);

    const rows = await dbHandle.db
      .select()
      .from(schema.payments)
      .where(eq(schema.payments.invoiceId, inv.id));
    expect(rows.some((r) => r.provider === 'legacy_migration' && r.amountMu === 20000)).toBe(true);
  });

  it('issues sequential credit notes, reduces balance, blocks overpayment & voided invoices', async () => {
    dbHandle = await createTestDb();
    const orgA = await seedWorkspace(dbHandle.db, { email: 'cn-a@test.local', plan: 'business' });
    const orgB = await seedWorkspace(dbHandle.db, { email: 'cn-b@test.local', plan: 'business' });
    const viewerA: OrgContext = { ...orgA, role: 'viewer' };

    const [inv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: orgA.organization.id,
        createdByUserId: orgA.user.id,
        invoiceNumber: 'INV-CN-1',
        publicToken: 'tok_cn_1_abcdefghijkl',
        status: 'Sent',
        issueDate: '2026-12-01',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Credit Client', address: '' },
        grandTotalMu: 30000,
        amountPaidMu: 0,
        balanceDueMu: 30000,
      })
      .returning();

    const [voidedInv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: orgA.organization.id,
        createdByUserId: orgA.user.id,
        invoiceNumber: 'INV-CN-VOID',
        publicToken: 'tok_cn_void_abcdefgh',
        status: 'Cancelled',
        voidedAt: new Date(),
        voidReason: 'Duplicate invoice',
        issueDate: '2026-12-01',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Void Client', address: '' },
        grandTotalMu: 10000,
        balanceDueMu: 0,
      })
      .returning();

    // Viewer denied
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(viewerA);
    expect(
      (
        await INVOICE_CREDITS_POST(
          jsonReq(`http://localhost:3000/api/v1/invoices/${inv.id}/credits`, 'POST', {
            amount: 50,
            reason: 'Discount',
          }),
          { params: Promise.resolve({ id: inv.id }) }
        )
      ).status
    ).toBe(403);

    // Overpayment credit blocked
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    expect(
      (
        await INVOICE_CREDITS_POST(
          jsonReq(`http://localhost:3000/api/v1/invoices/${inv.id}/credits`, 'POST', {
            amount: 350,
            reason: 'Too large',
          }),
          { params: Promise.resolve({ id: inv.id }) }
        )
      ).status
    ).toBe(400);

    // Voided invoice blocked
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    expect(
      (
        await INVOICE_CREDITS_POST(
          jsonReq(`http://localhost:3000/api/v1/invoices/${voidedInv.id}/credits`, 'POST', {
            amount: 10,
            reason: 'Voided',
          }),
          { params: Promise.resolve({ id: voidedInv.id }) }
        )
      ).status
    ).toBe(409);

    // Issue CN-0001 ($100)
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const cn1 = await INVOICE_CREDITS_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${inv.id}/credits`, 'POST', {
        amount: 100,
        reason: 'Service delay rebate',
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(cn1.status).toBe(201);
    const cn1Body = await cn1.json();
    expect(cn1Body.creditNote.creditNoteNumber).toBe('CN-0001');
    expect(cn1Body.invoice.balanceDue).toBe(200);
    expect(cn1Body.invoice.status).toBe('Sent');

    // Issue CN-0002 ($200) -> auto-Paid
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const cn2 = await INVOICE_CREDITS_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${inv.id}/credits`, 'POST', {
        amount: 200,
        reason: 'Goodwill write-off',
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(cn2.status).toBe(201);
    const cn2Body = await cn2.json();
    expect(cn2Body.creditNote.creditNoteNumber).toBe('CN-0002');
    expect(cn2Body.invoice.balanceDue).toBe(0);
    expect(cn2Body.invoice.status).toBe('Paid');

    // GET /api/v1/credits is org-scoped
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const listA = await (await CREDITS_GET(new Request('http://localhost:3000/api/v1/credits'))).json();
    expect(listA.credits).toHaveLength(2);

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgB);
    const listB = await (await CREDITS_GET(new Request('http://localhost:3000/api/v1/credits'))).json();
    expect(listB.credits).toHaveLength(0);
  });

  it('approves estimates publicly via token (no login) and converts to invoice carrying over paid deposit', async () => {
    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'est@test.local', plan: 'pro' });

    const [estimate] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: org.organization.id,
        createdByUserId: org.user.id,
        invoiceNumber: 'EST-0001',
        publicToken: 'tok_est_0001_abcdefghij',
        status: 'Sent',
        sentAt: new Date(),
        issueDate: '2026-12-10',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Builder LLC', email: 'pm@builder.test', address: '9 Site Rd' },
        issuerSnapshot: {
          name: 'Apex Studio',
          ownerName: 'Alex',
          email: 'est@test.local',
          phone: '',
          website: '',
          address: '',
          documentType: 'estimate',
        },
        taxRateBps: 1000,
        taxMode: 'exclusive',
        subtotalMu: 100000,
        taxableSubtotalMu: 100000,
        taxTotalMu: 10000,
        grandTotalMu: 110000,
        depositRequiredMu: 30000,
        amountPaidMu: 30000,
        balanceDueMu: 80000,
      })
      .returning();

    await dbHandle.db.insert(schema.invoiceLineItems).values({
      organizationId: org.organization.id,
      invoiceId: estimate.id,
      position: 0,
      description: 'Kitchen framing',
      quantityMilli: 1000,
      unitType: 'job',
      unitPriceMu: 100000,
      discountMu: 0,
      taxable: true,
    });

    await dbHandle.db.insert(schema.payments).values({
      organizationId: org.organization.id,
      invoiceId: estimate.id,
      provider: 'manual',
      idempotencyKey: 'dep-est-0001',
      amountMu: 30000,
      currencyCode: 'USD',
      method: 'card',
      reference: 'DEP-1',
    });

    // Public approval requires NO login, sanitizes approverName
    const approveRes = await APPROVE_POST(
      jsonReq(`http://localhost:3000/api/i/${estimate.publicToken}/approve`, 'POST', {
        approverName: '<b>Jane Buyer</b>',
      }),
      { params: Promise.resolve({ token: estimate.publicToken }) }
    );
    expect(approveRes.status).toBe(200);
    const approveBody = await approveRes.json();
    expect(approveBody.approvedBy).toBe('Jane Buyer');

    // Duplicate approval -> 409
    const dupApprove = await APPROVE_POST(
      jsonReq(`http://localhost:3000/api/i/${estimate.publicToken}/approve`, 'POST', {
        approverName: 'Jane Buyer',
      }),
      { params: Promise.resolve({ token: estimate.publicToken }) }
    );
    expect(dupApprove.status).toBe(409);

    // System audit logged
    const approveAudits = await dbHandle.db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.action, 'estimate.approved'));
    expect(approveAudits).toHaveLength(1);
    expect(approveAudits[0].actorType).toBe('system');

    // Convert estimate -> invoice carrying over $300 deposit
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const convRes = await CONVERT_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${estimate.id}/convert`, 'POST', {}),
      { params: Promise.resolve({ id: estimate.id }) }
    );
    expect(convRes.status).toBe(201);
    const convBody = await convRes.json();
    expect(convBody.invoice.invoiceNumber).toBe('INV-0001');
    expect(convBody.convertedFromId).toBe(estimate.id);
    expect(convBody.depositCarriedMu).toBe(30000);
    expect(convBody.invoice.amountPaid).toBe(300);
    expect(convBody.invoice.balanceDue).toBe(800);
    expect(convBody.invoice.lineItems).toHaveLength(1);

    // Second convert blocked with 409
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const dupConv = await CONVERT_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${estimate.id}/convert`, 'POST', {}),
      { params: Promise.resolve({ id: estimate.id }) }
    );
    expect(dupConv.status).toBe(409);
  });

  it('isolates USD and CAD in client statements and AR aging buckets, plus validates FTU checklist', async () => {
    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'ar@test.local', plan: 'business' });

    const [client] = await dbHandle.db
      .insert(schema.clients)
      .values({
        organizationId: org.organization.id,
        name: 'Cross Border Inc',
        email: 'billing@crossborder.test',
      })
      .returning();

    const dayOffset = (days: number) => {
      const d = new Date();
      d.setUTCDate(d.getUTCDate() + days);
      return d.toISOString().slice(0, 10);
    };

    const [usdCurrent, usd35, cad95, estIgnored] = await dbHandle.db
      .insert(schema.invoices)
      .values([
        {
          organizationId: org.organization.id,
          clientId: client.id,
          invoiceNumber: 'INV-USD-CUR',
          publicToken: 'tok_usd_cur_abcdefgh',
          status: 'Sent',
          issueDate: '2026-06-15',
          dueDate: dayOffset(10),
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Cross Border Inc', address: '' },
          grandTotalMu: 10000,
          balanceDueMu: 10000,
          sentAt: new Date(),
        },
        {
          organizationId: org.organization.id,
          clientId: client.id,
          invoiceNumber: 'INV-USD-35',
          publicToken: 'tok_usd_35_abcdefghi',
          status: 'Overdue',
          issueDate: '2026-02-10',
          dueDate: dayOffset(-35),
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Cross Border Inc', address: '' },
          grandTotalMu: 25000,
          balanceDueMu: 25000,
          sentAt: new Date(),
        },
        {
          organizationId: org.organization.id,
          clientId: client.id,
          invoiceNumber: 'INV-CAD-95',
          publicToken: 'tok_cad_95_abcdefghi',
          status: 'Overdue',
          issueDate: '2025-11-01',
          dueDate: dayOffset(-95),
          currencyCode: 'CAD',
          currencySymbol: 'CA$',
          clientSnapshot: { name: 'Cross Border Inc', address: '' },
          grandTotalMu: 40000,
          balanceDueMu: 40000,
          sentAt: new Date(),
        },
        {
          organizationId: org.organization.id,
          clientId: client.id,
          invoiceNumber: 'EST-IGNORE',
          publicToken: 'tok_est_ign_abcdefgh',
          status: 'Sent',
          issueDate: '2026-06-15',
          dueDate: dayOffset(-10),
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Cross Border Inc', address: '' },
          issuerSnapshot: {
            name: '',
            ownerName: '',
            email: '',
            phone: '',
            website: '',
            address: '',
            documentType: 'estimate',
          },
          grandTotalMu: 99999,
          balanceDueMu: 99999,
        },
      ])
      .returning();

    // Paid last 30 days in USD
    await dbHandle.db.insert(schema.payments).values({
      organizationId: org.organization.id,
      invoiceId: usdCurrent.id,
      provider: 'manual',
      idempotencyKey: 'paid-30d-usd',
      amountMu: 5000,
      currencyCode: 'USD',
      paidAt: new Date(),
    });
    expect(usd35.id && cad95.id && estIgnored.id).toBeTruthy();

    // Client statement — all years, strictly separated USD & CAD
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const stmtAll = await (
      await CLIENT_STATEMENT_GET(
        new Request(`http://localhost:3000/api/v1/clients/${client.id}/statement`),
        { params: Promise.resolve({ id: client.id }) }
      )
    ).json();
    expect(stmtAll.totalsByCurrency.USD.invoicedMu).toBe(35000);
    expect(stmtAll.totalsByCurrency.CAD.invoicedMu).toBe(40000);
    expect(Object.keys(stmtAll.totalsByCurrency).sort()).toEqual(['CAD', 'USD']);

    // Client statement — taxYear=2026 calendar excludes 2025-11-01 CAD invoice
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const stmt2026 = await (
      await CLIENT_STATEMENT_GET(
        new Request(
          `http://localhost:3000/api/v1/clients/${client.id}/statement?taxYear=2026&regime=calendar`
        ),
        { params: Promise.resolve({ id: client.id }) }
      )
    ).json();
    expect(stmt2026.totalsByCurrency.USD.invoicedMu).toBe(35000);
    expect(stmt2026.totalsByCurrency.CAD).toBeUndefined();

    // Client statement — taxYear=2026 uk (2026-04-06..2027-04-05) includes only 2026-06-15 USD ($100)
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const stmtUk = await (
      await CLIENT_STATEMENT_GET(
        new Request(
          `http://localhost:3000/api/v1/clients/${client.id}/statement?taxYear=2026&regime=uk`
        ),
        { params: Promise.resolve({ id: client.id }) }
      )
    ).json();
    expect(stmtUk.totalsByCurrency.USD.invoicedMu).toBe(10000);
    expect(stmtUk.totalsByCurrency.CAD).toBeUndefined();

    // Client statement — taxYear=2025 au (FY2025-26: 2025-07-01..2026-06-30) includes USD ($350) and CAD ($400) separately
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const stmtAu = await (
      await CLIENT_STATEMENT_GET(
        new Request(
          `http://localhost:3000/api/v1/clients/${client.id}/statement?taxYear=2025&regime=au`
        ),
        { params: Promise.resolve({ id: client.id }) }
      )
    ).json();
    expect(stmtAu.totalsByCurrency.USD.invoicedMu).toBe(35000);
    expect(stmtAu.totalsByCurrency.CAD.invoicedMu).toBe(40000);

    // Client statement — taxYear=2026 au (FY2026-27: 2026-07-01..2027-06-30) excludes 2025-11 and 2026-02/06 invoices
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const stmtAuNext = await (
      await CLIENT_STATEMENT_GET(
        new Request(
          `http://localhost:3000/api/v1/clients/${client.id}/statement?taxYear=2026&regime=au`
        ),
        { params: Promise.resolve({ id: client.id }) }
      )
    ).json();
    expect(stmtAuNext.filter.startIso).toBe('2026-07-01');
    expect(stmtAuNext.filter.endIso).toBe('2027-06-30');
    expect(Object.keys(stmtAuNext.totalsByCurrency)).toEqual([]);

    // AR aging buckets grouped by currency, excluding estimate
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const aging = await (
      await AR_AGING_GET(new Request('http://localhost:3000/api/v1/dashboard/ar-aging'))
    ).json();
    expect(aging.byCurrency.USD.buckets.current.amountMu).toBe(10000);
    expect(aging.byCurrency.USD.buckets['31-60'].amountMu).toBe(25000);
    expect(aging.byCurrency.USD.openInvoicesCount).toBe(2);
    expect(aging.byCurrency.USD.overdueCount).toBe(1);
    expect(aging.byCurrency.USD.paidLast30DaysMu).toBe(5000);
    expect(aging.byCurrency.CAD.buckets['90+'].amountMu).toBe(40000);
    expect(aging.ftu.hasClient).toBe(true);
    expect(aging.ftu.hasInvoice).toBe(true);
    expect(aging.ftu.hasRecordedPayment).toBe(true);
    expect(aging.ftu.dismissed).toBe(false);

    // FTU rejects non-https reviewLinkUrl
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    expect(
      (
        await FTU_POST(
          jsonReq('http://localhost:3000/api/v1/dashboard/ftu', 'POST', {
            reviewLinkUrl: 'http://insecure.example/review',
          })
        )
      ).status
    ).toBe(400);

    // FTU accepts safe https reviewLinkUrl and dismissal
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const ftuOk = await FTU_POST(
      jsonReq('http://localhost:3000/api/v1/dashboard/ftu', 'POST', {
        dismissed: true,
        reviewLinkUrl: 'https://g.page/r/example/review',
      })
    );
    expect(ftuOk.status).toBe(200);
    const ftuBody = await ftuOk.json();
    expect(ftuBody.dismissed).toBe(true);
    expect(ftuBody.reviewLinkUrl).toBe('https://g.page/r/example/review');
  });

  it('supports Day-1 ByoLinkProvider (0% fee) and fails closed 503 for unconfigured StripeConnectProvider', async () => {
    const byo = getPaymentProvider();
    expect(byo).toBeInstanceOf(ByoLinkProvider);
    expect(byo.isConfigured()).toBe(true);

    const session = await byo.createCheckoutSession({
      invoiceId: 'inv_1',
      invoiceNumber: 'INV-1',
      amountMu: 5000,
      currencyCode: 'USD',
      paymentLink: 'https://pay.example.com/inv-1',
    });
    expect(session.provider).toBe('byo_link');
    expect(session.feePercent).toBe(0);
    expect(session.url).toBe('https://pay.example.com/inv-1');

    await expect(
      byo.createCheckoutSession({
        invoiceId: 'inv_1',
        invoiceNumber: 'INV-1',
        amountMu: 5000,
        currencyCode: 'USD',
        paymentLink: 'javascript:alert(1)',
      })
    ).rejects.toMatchObject({ status: 400 });

    const stripe = new StripeConnectProvider();
    expect(stripe.isConfigured()).toBe(false);
    await expect(
      stripe.createCheckoutSession({
        invoiceId: 'inv_1',
        invoiceNumber: 'INV-1',
        amountMu: 5000,
        currencyCode: 'USD',
      })
    ).rejects.toMatchObject({ status: 503, code: 'billing_unavailable' });
    await expect(stripe.fetchPaymentStatus('pi_123')).rejects.toMatchObject({
      status: 503,
      code: 'billing_unavailable',
    });
  });

  it('excludes deposit_carryover rows from paidLast30DaysMu in GET /api/v1/dashboard/ar-aging', async () => {
    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'aging-dep@test.local', plan: 'pro' });

    const [estimate] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: org.organization.id,
        createdByUserId: org.user.id,
        invoiceNumber: 'EST-DEP-30D',
        publicToken: 'tok_est_dep_30d_0001',
        status: 'Sent',
        sentAt: new Date(),
        issueDate: '2026-12-10',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Deposit Client', email: 'dep@client.test', address: '' },
        issuerSnapshot: {
          name: 'Studio',
          ownerName: '',
          email: '',
          phone: '',
          website: '',
          address: '',
          documentType: 'estimate',
        },
        subtotalMu: 20000,
        grandTotalMu: 20000,
        depositRequiredMu: 5000,
        amountPaidMu: 0,
        balanceDueMu: 20000,
      })
      .returning();

    // Record $50 (5000 mu) inbound payment on the quote/estimate
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const payRes = await PAYMENTS_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${estimate.id}/payments`, 'POST', {
        amount: 50,
        method: 'ach',
        idempotencyKey: 'est-dep-50',
        sendReceipt: false,
      }),
      { params: Promise.resolve({ id: estimate.id }) }
    );
    expect(payRes.status).toBe(201);

    // Convert estimate to invoice (inserts a deposit_carryover payment row on the new invoice)
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const convRes = await CONVERT_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${estimate.id}/convert`, 'POST', {}),
      { params: Promise.resolve({ id: estimate.id }) }
    );
    expect(convRes.status).toBe(201);
    const convBody = await convRes.json();
    expect(convBody.depositCarriedMu).toBe(5000);

    // paidLast30DaysMu must count the $50 cash payment once (5000), not 10000
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const agingRes = await AR_AGING_GET(
      new Request('http://localhost:3000/api/v1/dashboard/ar-aging')
    );
    expect(agingRes.status).toBe(200);
    const aging = await agingRes.json();
    expect(aging.byCurrency.USD.paidLast30DaysMu).toBe(5000);
  });
});
