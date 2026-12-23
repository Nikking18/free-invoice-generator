import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as CLIENT_STATEMENT_GET } from '../../app/api/v1/clients/[id]/statement/route';
import { POST as CONVERT_POST } from '../../app/api/v1/invoices/[id]/convert/route';
import { POST as PAYMENTS_POST } from '../../app/api/v1/invoices/[id]/payments/route';
import { POST as RECURRING_POST } from '../../app/api/v1/recurring/route';
import { PATCH as RECURRING_PATCH } from '../../app/api/v1/recurring/[id]/route';
import { PATCH as MEMBER_PATCH } from '../../app/api/v1/team/members/[id]/route';
import { MAX_FREE_OBSERVER_SEATS } from '../roles';
import { runArAutomation } from '../server/arAutomation';
import * as schema from '../server/db/schema';
import * as emailMod from '../server/email';
import { resetRateLimitStoreForTests } from '../server/rateLimit';
import * as remindersEmail from '../server/remindersEmail';
import * as sessionMod from '../server/session';
import { createTestDb, seedWorkspace, type TestDbHandle } from './helpers/testDb';

function jsonReq(url: string, method: string, body?: unknown) {
  return new Request(url, {
    method,
    headers: {
      origin: 'http://localhost:3000',
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

describe('R2a independent review fixes (C1, I1-I6, minor)', () => {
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

  it('C1: scopes payments.idempotency_key per organization (no cross-org collision or oracle)', async () => {
    dbHandle = await createTestDb();
    const orgA = await seedWorkspace(dbHandle.db, { email: 'c1-a@test.local', plan: 'pro' });
    const orgB = await seedWorkspace(dbHandle.db, { email: 'c1-b@test.local', plan: 'pro' });

    const [invA1] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: orgA.organization.id,
        createdByUserId: orgA.user.id,
        invoiceNumber: 'INV-A1',
        publicToken: 'tok_c1_a1_abcdefghij',
        status: 'Sent',
        issueDate: '2026-12-01',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Alpha', address: '' },
        grandTotalMu: 50000,
        balanceDueMu: 50000,
      })
      .returning();

    const [invA2] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: orgA.organization.id,
        createdByUserId: orgA.user.id,
        invoiceNumber: 'INV-A2',
        publicToken: 'tok_c1_a2_abcdefghij',
        status: 'Sent',
        issueDate: '2026-12-01',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Alpha 2', address: '' },
        grandTotalMu: 50000,
        balanceDueMu: 50000,
      })
      .returning();

    const [invB1] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: orgB.organization.id,
        createdByUserId: orgB.user.id,
        invoiceNumber: 'INV-B1',
        publicToken: 'tok_c1_b1_abcdefghij',
        status: 'Sent',
        issueDate: '2026-12-01',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Beta', address: '' },
        grandTotalMu: 75000,
        balanceDueMu: 75000,
      })
      .returning();

    // Org A uses shared-key-1
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const resA = await PAYMENTS_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${invA1.id}/payments`, 'POST', {
        amount: 100,
        idempotencyKey: 'shared-key-1',
        sendReceipt: false,
      }),
      { params: Promise.resolve({ id: invA1.id }) }
    );
    expect(resA.status).toBe(201);

    // Org B uses the EXACT same idempotencyKey -> succeeds independently (201), zero collision
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgB);
    const resB = await PAYMENTS_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${invB1.id}/payments`, 'POST', {
        amount: 250,
        idempotencyKey: 'shared-key-1',
        sendReceipt: false,
      }),
      { params: Promise.resolve({ id: invB1.id }) }
    );
    expect(resB.status).toBe(201);

    // Org A replay on SAME invoice -> 200 replayed: true
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const replayA = await PAYMENTS_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${invA1.id}/payments`, 'POST', {
        amount: 100,
        idempotencyKey: 'shared-key-1',
        sendReceipt: false,
      }),
      { params: Promise.resolve({ id: invA1.id }) }
    );
    expect(replayA.status).toBe(200);
    expect((await replayA.json()).replayed).toBe(true);

    // Org A reuse on DIFFERENT invoice -> 409 conflict
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
    const conflictA = await PAYMENTS_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${invA2.id}/payments`, 'POST', {
        amount: 100,
        idempotencyKey: 'shared-key-1',
        sendReceipt: false,
      }),
      { params: Promise.resolve({ id: invA2.id }) }
    );
    expect(conflictA.status).toBe(409);
  });

  it('I1: gates payment receipt emails on plan, pause state, and daily cap; logs delivery on Pro', async () => {
    dbHandle = await createTestDb();
    const freeOrg = await seedWorkspace(dbHandle.db, { email: 'i1-free@test.local', plan: 'free' });
    const pausedOrg = await seedWorkspace(dbHandle.db, { email: 'i1-pause@test.local', plan: 'pro' });
    const capOrg = await seedWorkspace(dbHandle.db, { email: 'i1-cap@test.local', plan: 'pro' });
    const proOrg = await seedWorkspace(dbHandle.db, { email: 'i1-pro@test.local', plan: 'pro' });

    await dbHandle.db
      .update(schema.organization)
      .set({ emailSendingPaused: true })
      .where(eq(schema.organization.id, pausedOrg.organization.id));

    const makeInv = async (org: typeof proOrg, num: string, tok: string) => {
      const [inv] = await dbHandle!.db
        .insert(schema.invoices)
        .values({
          organizationId: org.organization.id,
          createdByUserId: org.user.id,
          invoiceNumber: num,
          publicToken: tok,
          status: 'Sent',
          issueDate: '2026-12-01',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Payee', email: 'payee@example.com', address: '' },
          grandTotalMu: 10000,
          balanceDueMu: 10000,
          sentAt: new Date(),
        })
        .returning();
      return inv;
    };

    const freeInv = await makeInv(freeOrg, 'INV-FREE', 'tok_i1_free_abcdefg');
    const pausedInv = await makeInv(pausedOrg, 'INV-PAUSE', 'tok_i1_pause_abcdef');
    const capInv = await makeInv(capOrg, 'INV-CAP', 'tok_i1_cap_abcdefgh');
    const proInv = await makeInv(proOrg, 'INV-PRO', 'tok_i1_pro_abcdefgh');

    // Fill day-1 warm-up cap (20 emails/day) on capOrg
    const now = new Date();
    await dbHandle.db.insert(schema.invoiceDeliveries).values(
      Array.from({ length: 20 }, (_, i) => ({
        organizationId: capOrg.organization.id,
        invoiceId: capInv.id,
        channel: 'email' as const,
        recipient: `r${i}@example.com`,
        providerMessageId: `msg_${i}`,
        status: 'sent' as const,
        createdAt: now,
        updatedAt: now,
      }))
    );

    const receiptSpy = vi
      .spyOn(emailMod, 'sendPaymentReceiptEmail')
      .mockResolvedValue({ delivered: true, skipped: false, id: 'rcpt_i1_ok' });

    // Free -> skipped (plan_required)
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(freeOrg);
    const rFree = await (
      await PAYMENTS_POST(
        jsonReq(`http://localhost:3000/api/v1/invoices/${freeInv.id}/payments`, 'POST', {
          amount: 50,
          idempotencyKey: 'i1-free',
        }),
        { params: Promise.resolve({ id: freeInv.id }) }
      )
    ).json();
    expect(rFree.receiptSent).toBe(false);
    expect(rFree.receiptSkippedReason).toBe('plan_required');

    // Paused -> skipped (sending_paused)
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce({
      ...pausedOrg,
      organization: { ...pausedOrg.organization, emailSendingPaused: true },
    });
    const rPaused = await (
      await PAYMENTS_POST(
        jsonReq(`http://localhost:3000/api/v1/invoices/${pausedInv.id}/payments`, 'POST', {
          amount: 50,
          idempotencyKey: 'i1-pause',
        }),
        { params: Promise.resolve({ id: pausedInv.id }) }
      )
    ).json();
    expect(rPaused.receiptSent).toBe(false);
    expect(rPaused.receiptSkippedReason).toBe('sending_paused');

    // Daily cap -> skipped (daily_send_limit)
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(capOrg);
    const rCap = await (
      await PAYMENTS_POST(
        jsonReq(`http://localhost:3000/api/v1/invoices/${capInv.id}/payments`, 'POST', {
          amount: 50,
          idempotencyKey: 'i1-cap',
        }),
        { params: Promise.resolve({ id: capInv.id }) }
      )
    ).json();
    expect(rCap.receiptSent).toBe(false);
    expect(rCap.receiptSkippedReason).toBe('daily_send_limit');
    expect(receiptSpy).not.toHaveBeenCalled();

    // Pro -> sent and logged in invoice_deliveries
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(proOrg);
    const rPro = await (
      await PAYMENTS_POST(
        jsonReq(`http://localhost:3000/api/v1/invoices/${proInv.id}/payments`, 'POST', {
          amount: 50,
          idempotencyKey: 'i1-pro',
        }),
        { params: Promise.resolve({ id: proInv.id }) }
      )
    ).json();
    expect(rPro.receiptSent).toBe(true);
    expect(rPro.receiptSkippedReason).toBeNull();
    expect(receiptSpy).toHaveBeenCalledTimes(1);

    const deliveries = await dbHandle.db
      .select()
      .from(schema.invoiceDeliveries)
      .where(
        and(
          eq(schema.invoiceDeliveries.organizationId, proOrg.organization.id),
          eq(schema.invoiceDeliveries.invoiceId, proInv.id)
        )
      );
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0].providerMessageId).toBe('rcpt_i1_ok');
  });

  it('I2: blocks Free recurring autoSend on POST/PATCH and suppresses cron at 25 invoices or downgraded plan', async () => {
    dbHandle = await createTestDb();
    const freeOrg = await seedWorkspace(dbHandle.db, { email: 'i2-free@test.local', plan: 'free' });
    const downgradedOrg = await seedWorkspace(dbHandle.db, {
      email: 'i2-down@test.local',
      plan: 'free',
    });

    const [freeSrc] = await dbHandle.db
      .insert(schema.invoices)
      .values(
        Array.from({ length: 25 }, (_, i) => ({
          organizationId: freeOrg.organization.id,
          createdByUserId: freeOrg.user.id,
          invoiceNumber: `INV-CAP-${String(i + 1).padStart(3, '0')}`,
          publicToken: `tok_i2_cap_${String(i + 1).padStart(8, '0')}`,
          status: 'Sent' as const,
          issueDate: '2026-12-01',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Cap Co', email: 'cap@example.com', address: '' },
          grandTotalMu: 5000,
          balanceDueMu: 5000,
        }))
      )
      .returning();

    // POST autoSend: true on Free -> 403 plan_required
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(freeOrg);
    const postBlocked = await RECURRING_POST(
      jsonReq('http://localhost:3000/api/v1/recurring', 'POST', {
        sourceInvoiceId: freeSrc.id,
        frequency: 'monthly',
        nextRunDate: '2026-12-23',
        autoSend: true,
      })
    );
    expect(postBlocked.status).toBe(403);

    // POST autoSend: false on Free succeeds, then PATCH autoSend: true -> 403 plan_required
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(freeOrg);
    const postDraft = await RECURRING_POST(
      jsonReq('http://localhost:3000/api/v1/recurring', 'POST', {
        sourceInvoiceId: freeSrc.id,
        frequency: 'monthly',
        nextRunDate: '2026-12-23',
        autoSend: false,
      })
    );
    expect(postDraft.status).toBe(201);
    const draftSchedId = (await postDraft.json()).schedule.id;

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(freeOrg);
    const patchBlocked = await RECURRING_PATCH(
      jsonReq(`http://localhost:3000/api/v1/recurring/${draftSchedId}`, 'PATCH', {
        autoSend: true,
      }),
      { params: Promise.resolve({ id: draftSchedId }) }
    );
    expect(patchBlocked.status).toBe(403);

    // Downgraded org with an existing autoSend: true schedule generates Draft WITHOUT emailing
    const [downSrc] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: downgradedOrg.organization.id,
        createdByUserId: downgradedOrg.user.id,
        invoiceNumber: 'INV-DOWN-001',
        publicToken: 'tok_i2_down_00000001',
        status: 'Sent',
        issueDate: '2026-12-01',
        dueDate: '2026-12-15',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Down Co', email: 'down@example.com', address: '' },
        grandTotalMu: 9000,
        balanceDueMu: 9000,
      })
      .returning();

    await dbHandle.db.insert(schema.recurringSchedules).values({
      organizationId: downgradedOrg.organization.id,
      sourceInvoiceId: downSrc.id,
      frequency: 'monthly',
      nextRunDate: '2026-12-23',
      autoSend: true,
      active: true,
    });

    const recurringSpy = vi
      .spyOn(remindersEmail, 'sendRecurringInvoiceNoticeEmail')
      .mockResolvedValue({ id: 'should_not_fire', delivered: true, simulated: false });

    const runRes = await runArAutomation(new Date('2026-12-23T13:00:00Z'));
    expect(runRes.recurring.generated).toBe(1);
    expect(runRes.recurring.sent).toBe(0);
    expect(recurringSpy).not.toHaveBeenCalled();

    // Free org at 25 invoices stayed at 25 and logged free_plan_invoice_cap
    const freeInvs = await dbHandle.db
      .select()
      .from(schema.invoices)
      .where(eq(schema.invoices.organizationId, freeOrg.organization.id));
    expect(freeInvs).toHaveLength(25);

    const [capNotif] = await dbHandle.db
      .select()
      .from(schema.notifications)
      .where(eq(schema.notifications.organizationId, freeOrg.organization.id));
    expect(capNotif.status).toBe('suppressed');
    expect(capNotif.lastError).toBe('free_plan_invoice_cap');
  });

  it('I3 & I6: skips reminders on quotes/estimates, rejects invalid recurring sources, and auto-pauses voided schedules', async () => {
    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'i36@test.local', plan: 'pro' });

    const [quoteInv, estInv, voidInv, laterVoidInv] = await dbHandle.db
      .insert(schema.invoices)
      .values([
        {
          organizationId: org.organization.id,
          createdByUserId: org.user.id,
          invoiceNumber: 'QT-100',
          publicToken: 'tok_i3_quote_0000001',
          status: 'Sent',
          issueDate: '2026-12-01',
          dueDate: '2026-12-26', // -3d bucket
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Q Client', email: 'q@example.com', address: '' },
          issuerSnapshot: {
            name: 'Co',
            ownerName: '',
            email: '',
            phone: '',
            website: '',
            address: '',
            documentType: 'quote',
          },
          grandTotalMu: 10000,
          balanceDueMu: 10000,
          reminderEnabled: true,
        },
        {
          organizationId: org.organization.id,
          createdByUserId: org.user.id,
          invoiceNumber: 'EST-100',
          publicToken: 'tok_i3_est_000000001',
          status: 'Overdue',
          issueDate: '2026-11-20',
          dueDate: '2026-12-16', // +7d bucket
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'E Client', email: 'e@example.com', address: '' },
          issuerSnapshot: {
            name: 'Co',
            ownerName: '',
            email: '',
            phone: '',
            website: '',
            address: '',
            documentType: 'estimate',
          },
          grandTotalMu: 10000,
          balanceDueMu: 10000,
          reminderEnabled: true,
        },
        {
          organizationId: org.organization.id,
          createdByUserId: org.user.id,
          invoiceNumber: 'INV-VOID-100',
          publicToken: 'tok_i6_void_00000001',
          status: 'Cancelled',
          voidedAt: new Date('2026-12-20T00:00:00Z'),
          voidReason: 'Mistake',
          issueDate: '2026-12-01',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'V Client', email: 'v@example.com', address: '' },
          grandTotalMu: 10000,
          balanceDueMu: 0,
        },
        {
          organizationId: org.organization.id,
          createdByUserId: org.user.id,
          invoiceNumber: 'INV-LATER-VOID',
          publicToken: 'tok_i6_later_0000001',
          status: 'Sent',
          issueDate: '2026-12-01',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'LV Client', email: 'lv@example.com', address: '' },
          grandTotalMu: 10000,
          balanceDueMu: 10000,
        },
      ])
      .returning();

    // POST rejects voided, quote, estimate
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    expect(
      (
        await RECURRING_POST(
          jsonReq('http://localhost:3000/api/v1/recurring', 'POST', {
            sourceInvoiceId: voidInv.id,
            frequency: 'monthly',
          })
        )
      ).status
    ).toBe(409);

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    expect(
      (
        await RECURRING_POST(
          jsonReq('http://localhost:3000/api/v1/recurring', 'POST', {
            sourceInvoiceId: quoteInv.id,
            frequency: 'monthly',
          })
        )
      ).status
    ).toBe(400);

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    expect(
      (
        await RECURRING_POST(
          jsonReq('http://localhost:3000/api/v1/recurring', 'POST', {
            sourceInvoiceId: estInv.id,
            frequency: 'monthly',
          })
        )
      ).status
    ).toBe(400);

    // Schedule created while valid, then paused, source voided -> PATCH resume returns 409
    const [pausedVoidSched] = await dbHandle.db
      .insert(schema.recurringSchedules)
      .values({
        organizationId: org.organization.id,
        sourceInvoiceId: voidInv.id,
        frequency: 'monthly',
        nextRunDate: '2026-12-23',
        active: false,
      })
      .returning();

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    expect(
      (
        await RECURRING_PATCH(
          jsonReq(`http://localhost:3000/api/v1/recurring/${pausedVoidSched.id}`, 'PATCH', {
            active: true,
          }),
          { params: Promise.resolve({ id: pausedVoidSched.id }) }
        )
      ).status
    ).toBe(409);

    // Active schedule whose source is voided later -> cron auto-pauses it & sends 0 quote/estimate reminders
    const [autoPauseSched] = await dbHandle.db
      .insert(schema.recurringSchedules)
      .values({
        organizationId: org.organization.id,
        sourceInvoiceId: laterVoidInv.id,
        frequency: 'monthly',
        nextRunDate: '2026-12-23',
        active: true,
      })
      .returning();

    await dbHandle.db
      .update(schema.invoices)
      .set({ status: 'Cancelled', voidedAt: new Date('2026-12-22T00:00:00Z'), balanceDueMu: 0 })
      .where(eq(schema.invoices.id, laterVoidInv.id));

    const remSpy = vi
      .spyOn(remindersEmail, 'sendReminderEmail')
      .mockResolvedValue({ id: 'never', delivered: true, simulated: false });

    const runRes = await runArAutomation(new Date('2026-12-23T13:00:00Z'));
    expect(runRes.reminders.evaluated).toBe(0);
    expect(runRes.reminders.sent).toBe(0);
    expect(remSpy).not.toHaveBeenCalled();

    const [afterSched] = await dbHandle.db
      .select()
      .from(schema.recurringSchedules)
      .where(eq(schema.recurringSchedules.id, autoPauseSched.id));
    expect(afterSched.active).toBe(false);
  });

  it('I4: statement excludes credit notes linked to voided invoices outside tax-year range from totals', async () => {
    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'i4@test.local', plan: 'business' });

    const [client] = await dbHandle.db
      .insert(schema.clients)
      .values({ organizationId: org.organization.id, name: 'AU Client' })
      .returning();

    const [oldVoided] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: org.organization.id,
        clientId: client.id,
        invoiceNumber: 'INV-OLD-VOID',
        publicToken: 'tok_i4_old_void_0001',
        status: 'Cancelled',
        voidedAt: new Date('2026-07-05T00:00:00Z'),
        issueDate: '2025-12-15',
        currencyCode: 'AUD',
        currencySymbol: 'A$',
        clientSnapshot: { name: 'AU Client', address: '' },
        grandTotalMu: 50000,
        balanceDueMu: 0,
      })
      .returning();

    await dbHandle.db.insert(schema.creditNotes).values({
      organizationId: org.organization.id,
      invoiceId: oldVoided.id,
      clientId: client.id,
      creditNoteNumber: 'CN-OLD-001',
      reason: 'Created during FY2026-27 against prior-year voided invoice',
      currencyCode: 'AUD',
      amountMu: 15000,
      status: 'applied',
      appliedAt: new Date('2026-07-10T00:00:00Z'),
      createdAt: new Date('2026-07-10T00:00:00Z'),
    });

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const stmt = await (
      await CLIENT_STATEMENT_GET(
        new Request(
          `http://localhost:3000/api/v1/clients/${client.id}/statement?taxYear=2026&regime=au`
        ),
        { params: Promise.resolve({ id: client.id }) }
      )
    ).json();

    expect(stmt.filter.startIso).toBe('2026-07-01');
    expect(stmt.filter.endIso).toBe('2027-06-30');
    expect(stmt.totalsByCurrency.AUD).toBeUndefined();
  });

  it('I5: splits cash deposit and applied credit separately when converting an estimate', async () => {
    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'i5@test.local', plan: 'pro' });

    const [estimate] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: org.organization.id,
        createdByUserId: org.user.id,
        invoiceNumber: 'EST-SPLIT-1',
        publicToken: 'tok_i5_est_000000001',
        status: 'Sent',
        issueDate: '2026-12-10',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Split LLC', address: '' },
        issuerSnapshot: {
          name: 'Studio',
          ownerName: '',
          email: '',
          phone: '',
          website: '',
          address: '',
          documentType: 'estimate',
        },
        subtotalMu: 50000,
        grandTotalMu: 50000,
        amountPaidMu: 30000,
        balanceDueMu: 20000,
      })
      .returning();

    await dbHandle.db.insert(schema.payments).values({
      organizationId: org.organization.id,
      invoiceId: estimate.id,
      provider: 'manual',
      idempotencyKey: 'i5-cash-dep',
      amountMu: 20000,
      currencyCode: 'USD',
      method: 'ach',
    });

    await dbHandle.db.insert(schema.creditNotes).values({
      organizationId: org.organization.id,
      invoiceId: estimate.id,
      creditNoteNumber: 'CN-0001',
      reason: 'Promo credit',
      currencyCode: 'USD',
      amountMu: 10000,
      status: 'applied',
      appliedAt: new Date(),
    });

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const convRes = await CONVERT_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${estimate.id}/convert`, 'POST', {}),
      { params: Promise.resolve({ id: estimate.id }) }
    );
    expect(convRes.status).toBe(201);
    const body = await convRes.json();
    expect(body.invoice.amountPaid).toBe(300);
    expect(body.invoice.balanceDue).toBe(200);

    const carriedPayments = await dbHandle.db
      .select()
      .from(schema.payments)
      .where(eq(schema.payments.invoiceId, body.invoice.id));
    expect(carriedPayments).toHaveLength(1);
    expect(carriedPayments[0].amountMu).toBe(20000);
    expect(carriedPayments[0].method).toBe('ach');

    const carriedCredits = await dbHandle.db
      .select()
      .from(schema.creditNotes)
      .where(eq(schema.creditNotes.invoiceId, body.invoice.id));
    expect(carriedCredits).toHaveLength(1);
    expect(carriedCredits[0].amountMu).toBe(10000);
    expect(carriedCredits[0].creditNoteNumber).toBe('CN-0002');
  });

  it('Minor: counts pending free-seat invites when demoting a paid member to accountant/approver', async () => {
    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'minor-seat@test.local', plan: 'business' });

    const [paidUser] = await dbHandle.db
      .insert(schema.user)
      .values({
        id: 'usr_paid_demote_1',
        name: 'Paid Member',
        email: 'paid-member@test.local',
      })
      .returning();

    const [paidMember] = await dbHandle.db
      .insert(schema.member)
      .values({
        id: 'mem_paid_demote_1',
        organizationId: org.organization.id,
        userId: paidUser.id,
        role: 'member',
      })
      .returning();

    const futureExpiry = new Date(Date.now() + 7 * 86_400_000);
    await dbHandle.db.insert(schema.invitation).values(
      Array.from({ length: MAX_FREE_OBSERVER_SEATS }, (_, i) => ({
        id: `inv_free_hold_${i + 1}`,
        organizationId: org.organization.id,
        email: `obs${i + 1}@test.local`,
        role: i % 2 === 0 ? 'accountant' : 'approver',
        status: 'pending',
        expiresAt: futureExpiry,
        inviterId: org.user.id,
      }))
    );

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const res = await MEMBER_PATCH(
      jsonReq(`http://localhost:3000/api/v1/team/members/${paidMember.id}`, 'PATCH', {
        role: 'accountant',
      }),
      { params: Promise.resolve({ id: paidMember.id }) }
    );
    expect(res.status).toBe(402);
    const body = await res.json();
    expect(body.error).toBe('seat_limit_reached');
    expect(body.pendingFreeInvites).toBe(MAX_FREE_OBSERVER_SEATS);
  });
});
