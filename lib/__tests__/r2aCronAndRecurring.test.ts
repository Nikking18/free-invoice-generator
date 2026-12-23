import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as CRON_GET, POST as CRON_POST } from '../../app/api/cron/ar-automation/route';
import { GET as RECURRING_GET, POST as RECURRING_POST } from '../../app/api/v1/recurring/route';
import {
  DELETE as RECURRING_DELETE,
  PATCH as RECURRING_PATCH,
} from '../../app/api/v1/recurring/[id]/route';
import {
  advanceRecurringDate,
  resolveReminderBucket,
  runArAutomation,
} from '../server/arAutomation';
import * as schema from '../server/db/schema';
import * as remindersEmail from '../server/remindersEmail';
import { resetRateLimitStoreForTests } from '../server/rateLimit';
import * as sessionMod from '../server/session';
import type { OrgContext } from '../server/session';
import { createTestDb, seedWorkspace, type TestDbHandle } from './helpers/testDb';

describe('R2a Track 3 — AR Cron Automation, Reminders & Recurring Invoices', () => {
  let dbHandle: TestDbHandle | null = null;
  const origEnv = { ...process.env };

  beforeEach(() => {
    resetRateLimitStoreForTests();
    process.env = { ...origEnv };
    delete process.env.DISABLE_AR_CRON;
    delete process.env.CRON_SECRET;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    resetRateLimitStoreForTests();
    process.env = { ...origEnv };
    if (dbHandle) {
      await dbHandle.close();
      dbHandle = null;
    }
  });

  describe('Cron auth & kill switch', () => {
    it('fails closed with 503 when CRON_SECRET is unset (production)', async () => {
      vi.stubEnv('NODE_ENV', 'production');
      delete process.env.CRON_SECRET;

      const getRes = await CRON_GET(new Request('http://localhost:3000/api/cron/ar-automation'));
      expect(getRes.status).toBe(503);

      const postRes = await CRON_POST(
        new Request('http://localhost:3000/api/cron/ar-automation', { method: 'POST' })
      );
      expect(postRes.status).toBe(503);
    });

    it('rejects missing or invalid bearer tokens with 401', async () => {
      process.env.CRON_SECRET = 'super-secret-cron-token-123';

      const missingRes = await CRON_GET(new Request('http://localhost:3000/api/cron/ar-automation'));
      expect(missingRes.status).toBe(401);

      const wrongRes = await CRON_POST(
        new Request('http://localhost:3000/api/cron/ar-automation', {
          method: 'POST',
          headers: { authorization: 'Bearer wrong-token' },
        })
      );
      expect(wrongRes.status).toBe(401);

      const wrongSchemeRes = await CRON_GET(
        new Request('http://localhost:3000/api/cron/ar-automation', {
          headers: { authorization: 'Basic super-secret-cron-token-123' },
        })
      );
      expect(wrongSchemeRes.status).toBe(401);
    });

    it('returns skipped kill_switch when DISABLE_AR_CRON=true via endpoint and engine', async () => {
      process.env.CRON_SECRET = 'super-secret-cron-token-123';
      process.env.DISABLE_AR_CRON = 'true';

      const direct = await runArAutomation(new Date('2026-12-23T13:00:00Z'));
      expect(direct.skipped).toBe(true);
      expect(direct.reason).toBe('kill_switch');

      const res = await CRON_POST(
        new Request('http://localhost:3000/api/cron/ar-automation', {
          method: 'POST',
          headers: { authorization: 'Bearer super-secret-cron-token-123' },
        })
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.skipped).toBe(true);
      expect(body.reason).toBe('kill_switch');
    });
  });

  describe('Pure schedule & bucket date helpers', () => {
    it('maps due dates to exact reminder buckets (-3d, +1d, +7d, +14d)', () => {
      expect(resolveReminderBucket('2026-12-26', '2026-12-23')).toBe('-3d');
      expect(resolveReminderBucket('2026-12-22', '2026-12-23')).toBe('+1d');
      expect(resolveReminderBucket('2026-12-16', '2026-12-23')).toBe('+7d');
      expect(resolveReminderBucket('2026-12-09', '2026-12-23')).toBe('+14d');
      expect(resolveReminderBucket('2026-12-25', '2026-12-23')).toBeNull();
      expect(resolveReminderBucket('2026-12-23', '2026-12-23')).toBeNull();
      expect(resolveReminderBucket('2026-12-20', '2026-12-23')).toBeNull();
      expect(resolveReminderBucket('2026-12-08', '2026-12-23')).toBeNull();
    });

    it('advances recurring dates safely with month-end and leap-year clamping', () => {
      expect(advanceRecurringDate('2026-12-23', 'weekly')).toBe('2026-12-30');
      expect(advanceRecurringDate('2026-12-23', 'biweekly')).toBe('2027-01-06');
      expect(advanceRecurringDate('2026-01-31', 'monthly')).toBe('2026-02-28');
      expect(advanceRecurringDate('2028-01-31', 'monthly')).toBe('2028-02-29');
      expect(advanceRecurringDate('2026-03-31', 'monthly')).toBe('2026-04-30');
      expect(advanceRecurringDate('2026-11-30', 'quarterly')).toBe('2027-02-28');
      expect(advanceRecurringDate('2024-02-29', 'yearly')).toBe('2025-02-28');
    });
  });

  describe('Part A — Automated Invoice Reminders', () => {
    it('sends once per eligible bucket, skips duplicates on double-fire, and excludes ineligible rows', async () => {
      dbHandle = await createTestDb();
      const now = new Date('2026-12-23T13:00:00Z');
      const oldCreated = new Date('2026-10-01T00:00:00Z');

      const activeOrg = await seedWorkspace(dbHandle.db, {
        email: 'billing@active.test',
        plan: 'pro',
        now: oldCreated,
      });
      await dbHandle.db
        .update(schema.organization)
        .set({ createdAt: oldCreated })
        .where(eq(schema.organization.id, activeOrg.organization.id));

      const pausedOrg = await seedWorkspace(dbHandle.db, {
        email: 'billing@paused.test',
        plan: 'pro',
        now: oldCreated,
      });
      await dbHandle.db
        .update(schema.organization)
        .set({ emailSendingPaused: true, createdAt: oldCreated })
        .where(eq(schema.organization.id, pausedOrg.organization.id));

      // Eligible: -3d, +1d, +7d, +14d
      await dbHandle.db.insert(schema.invoices).values([
        {
          organizationId: activeOrg.organization.id,
          invoiceNumber: 'INV-0001',
          publicToken: 'tok_rem_m3_00000000001',
          status: 'Sent',
          issueDate: '2026-12-10',
          dueDate: '2026-12-26',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Client M3', email: 'm3@client.test', address: '' },
          grandTotalMu: 10000,
          balanceDueMu: 10000,
          reminderEnabled: true,
        },
        {
          organizationId: activeOrg.organization.id,
          invoiceNumber: 'INV-0002',
          publicToken: 'tok_rem_p1_00000000002',
          status: 'Viewed',
          issueDate: '2026-12-01',
          dueDate: '2026-12-22',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Client P1', email: 'p1@client.test', address: '' },
          grandTotalMu: 20000,
          balanceDueMu: 15000,
          amountPaidMu: 5000,
          reminderEnabled: true,
        },
        {
          organizationId: activeOrg.organization.id,
          invoiceNumber: 'INV-0003',
          publicToken: 'tok_rem_p7_00000000003',
          status: 'Overdue',
          issueDate: '2026-11-20',
          dueDate: '2026-12-16',
          currencyCode: 'EUR',
          currencySymbol: '€',
          clientSnapshot: { name: 'Client P7', email: 'p7@client.test', address: '' },
          grandTotalMu: 30000,
          balanceDueMu: 30000,
          reminderEnabled: true,
        },
        {
          organizationId: activeOrg.organization.id,
          invoiceNumber: 'INV-0004',
          publicToken: 'tok_rem_p14_0000000004',
          status: 'Overdue',
          issueDate: '2026-11-10',
          dueDate: '2026-12-09',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Client P14', email: 'p14@client.test', address: '' },
          grandTotalMu: 40000,
          balanceDueMu: 40000,
          reminderEnabled: true,
        },
        // Ineligible: Paid
        {
          organizationId: activeOrg.organization.id,
          invoiceNumber: 'INV-0005',
          publicToken: 'tok_rem_paid_000000005',
          status: 'Paid',
          issueDate: '2026-12-01',
          dueDate: '2026-12-22',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Paid Client', email: 'paid@client.test', address: '' },
          grandTotalMu: 10000,
          amountPaidMu: 10000,
          balanceDueMu: 0,
          reminderEnabled: true,
        },
        // Ineligible: Voided
        {
          organizationId: activeOrg.organization.id,
          invoiceNumber: 'INV-0006',
          publicToken: 'tok_rem_void_000000006',
          status: 'Sent',
          issueDate: '2026-12-01',
          dueDate: '2026-12-22',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Void Client', email: 'void@client.test', address: '' },
          grandTotalMu: 10000,
          balanceDueMu: 10000,
          voidedAt: now,
          voidReason: 'Entered in error',
          reminderEnabled: true,
        },
        // Ineligible: reminderEnabled = false
        {
          organizationId: activeOrg.organization.id,
          invoiceNumber: 'INV-0007',
          publicToken: 'tok_rem_off_0000000007',
          status: 'Sent',
          issueDate: '2026-12-01',
          dueDate: '2026-12-22',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'OptOut Client', email: 'optout@client.test', address: '' },
          grandTotalMu: 10000,
          balanceDueMu: 10000,
          reminderEnabled: false,
        },
        // Ineligible: org emailSendingPaused = true
        {
          organizationId: pausedOrg.organization.id,
          invoiceNumber: 'INV-0001',
          publicToken: 'tok_rem_paused_0000008',
          status: 'Sent',
          issueDate: '2026-12-01',
          dueDate: '2026-12-22',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Paused Client', email: 'paused@client.test', address: '' },
          grandTotalMu: 10000,
          balanceDueMu: 10000,
          reminderEnabled: true,
        },
      ]);

      const sendSpy = vi
        .spyOn(remindersEmail, 'sendReminderEmail')
        .mockResolvedValue({ id: 'msg_test_1', delivered: true });

      const firstRun = await runArAutomation(now);
      expect(firstRun.skipped).toBe(false);
      expect(firstRun.reminders.sent).toBe(4);
      expect(firstRun.reminders.failed).toBe(0);
      expect(sendSpy).toHaveBeenCalledTimes(4);

      const secondRun = await runArAutomation(now);
      expect(secondRun.reminders.sent).toBe(0);
      expect(secondRun.reminders.skippedDuplicate).toBe(4);
      expect(sendSpy).toHaveBeenCalledTimes(4);

      const notifs = await dbHandle.db.select().from(schema.notifications);
      expect(notifs).toHaveLength(4);
      expect(notifs.every((n) => n.status === 'sent' && n.sentAt !== null)).toBe(true);
    });

    it('suppresses reminder when daily email cap is reached', async () => {
      dbHandle = await createTestDb();
      const now = new Date('2026-12-23T13:00:00Z');
      const orgCtx = await seedWorkspace(dbHandle.db, {
        email: 'cap@active.test',
        plan: 'pro',
        now,
      });
      await dbHandle.db
        .update(schema.organization)
        .set({ createdAt: now })
        .where(eq(schema.organization.id, orgCtx.organization.id));

      const [inv] = await dbHandle.db
        .insert(schema.invoices)
        .values({
          organizationId: orgCtx.organization.id,
          invoiceNumber: 'INV-0099',
          publicToken: 'tok_rem_cap_0000000099',
          status: 'Sent',
          issueDate: '2026-12-01',
          dueDate: '2026-12-22',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Cap Client', email: 'cap@client.test', address: '' },
          grandTotalMu: 5000,
          balanceDueMu: 5000,
          reminderEnabled: true,
        })
        .returning();

      // New org daily cap is 20 emails/day
      const deliveries = Array.from({ length: 20 }, (_, i) => ({
        organizationId: orgCtx.organization.id,
        invoiceId: inv.id,
        channel: 'email' as const,
        recipient: `r${i}@client.test`,
        status: 'sent' as const,
        createdAt: now,
        updatedAt: now,
      }));
      await dbHandle.db.insert(schema.invoiceDeliveries).values(deliveries);

      const sendSpy = vi
        .spyOn(remindersEmail, 'sendReminderEmail')
        .mockResolvedValue({ id: 'should_not_fire', delivered: true });

      const result = await runArAutomation(now);
      expect(result.reminders.sent).toBe(0);
      expect(result.reminders.suppressed).toBe(1);
      expect(sendSpy).not.toHaveBeenCalled();

      const [notif] = await dbHandle.db.select().from(schema.notifications);
      expect(notif?.status).toBe('suppressed');
    });

    it('skips Free-plan org reminders without inserting notifications rows', async () => {
      dbHandle = await createTestDb();
      const now = new Date('2026-12-23T13:00:00Z');
      const freeOrg = await seedWorkspace(dbHandle.db, {
        email: 'free-rem@active.test',
        plan: 'free',
        now,
      });

      const [inv] = await dbHandle.db
        .insert(schema.invoices)
        .values({
          organizationId: freeOrg.organization.id,
          createdByUserId: freeOrg.user.id,
          invoiceNumber: 'INV-FREE-REM-1',
          publicToken: 'tok_free_rem_0000001',
          status: 'Sent',
          issueDate: '2026-12-01',
          dueDate: '2026-12-22', // +1d bucket relative to 2026-12-23
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Free Client', email: 'free-client@test.local', address: '' },
          grandTotalMu: 10000,
          balanceDueMu: 10000,
          reminderEnabled: true,
        })
        .returning();

      const sendSpy = vi
        .spyOn(remindersEmail, 'sendReminderEmail')
        .mockResolvedValue({ id: 'should_not_fire_free', delivered: true });

      const result = await runArAutomation(now);
      expect(result.reminders.sent).toBe(0);
      expect(sendSpy).not.toHaveBeenCalled();

      const notifs = await dbHandle.db
        .select()
        .from(schema.notifications)
        .where(eq(schema.notifications.invoiceId, inv.id));
      expect(notifs).toHaveLength(0);
    });
  });

  describe('Part B — Recurring Invoices', () => {
    it('clones invoice + line items sequentially, advances nextRunDate, writes audit log, and does not duplicate on double-fire', async () => {
      dbHandle = await createTestDb();
      const now = new Date('2026-12-23T13:00:00Z');
      const orgCtx = await seedWorkspace(dbHandle.db, {
        email: 'rec@org.test',
        plan: 'pro',
        now,
      });

      const [source] = await dbHandle.db
        .insert(schema.invoices)
        .values({
          organizationId: orgCtx.organization.id,
          createdByUserId: orgCtx.user.id,
          invoiceNumber: 'INV-0001',
          publicToken: 'tok_src_rec_0000000001',
          status: 'Sent',
          issueDate: '2026-11-23',
          dueDate: '2026-12-08', // 15-day offset
          paymentTerms: 'Net 15 Days',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Retainer Co', email: 'ap@retainer.test', address: '1 Main St' },
          subtotalMu: 150000,
          grandTotalMu: 150000,
          amountPaidMu: 150000,
          balanceDueMu: 0,
        })
        .returning();

      await dbHandle.db.insert(schema.invoiceLineItems).values([
        {
          invoiceId: source.id,
          organizationId: orgCtx.organization.id,
          position: 0,
          description: 'Monthly Retainer',
          quantityMilli: 1000,
          unitType: 'flat',
          unitPriceMu: 120000,
          discountMu: 0,
          taxable: false,
        },
        {
          invoiceId: source.id,
          organizationId: orgCtx.organization.id,
          position: 1,
          description: 'Hosting Add-on',
          quantityMilli: 1000,
          unitType: 'flat',
          unitPriceMu: 30000,
          discountMu: 0,
          taxable: false,
        },
      ]);

      const [sched] = await dbHandle.db
        .insert(schema.recurringSchedules)
        .values({
          organizationId: orgCtx.organization.id,
          sourceInvoiceId: source.id,
          frequency: 'monthly',
          nextRunDate: '2026-12-23',
          autoSend: true,
          active: true,
          createdByUserId: orgCtx.user.id,
        })
        .returning();

      const emailSpy = vi
        .spyOn(remindersEmail, 'sendRecurringInvoiceNoticeEmail')
        .mockResolvedValue({ id: 'rec_msg_1', delivered: true });

      const firstRun = await runArAutomation(now);
      expect(firstRun.recurring.generated).toBe(1);
      expect(firstRun.recurring.sent).toBe(1);
      expect(emailSpy).toHaveBeenCalledTimes(1);

      // Double-fire on the same day produces zero duplicates
      const secondRun = await runArAutomation(now);
      expect(secondRun.recurring.generated).toBe(0);
      expect(secondRun.recurring.sent).toBe(0);
      expect(emailSpy).toHaveBeenCalledTimes(1);

      const allInvoices = await dbHandle.db
        .select()
        .from(schema.invoices)
        .where(eq(schema.invoices.organizationId, orgCtx.organization.id));
      expect(allInvoices).toHaveLength(2);

      const cloned = allInvoices.find((i) => i.id !== source.id);
      expect(cloned).toBeDefined();
      expect(cloned!.invoiceNumber).toBe('INV-0002');
      expect(cloned!.publicToken).not.toBe(source.publicToken);
      expect(cloned!.status).toBe('Sent');
      expect(cloned!.issueDate).toBe('2026-12-23');
      expect(cloned!.dueDate).toBe('2027-01-07'); // +15 days preserved
      expect(cloned!.amountPaidMu).toBe(0);
      expect(cloned!.balanceDueMu).toBe(150000);

      const clonedLines = await dbHandle.db
        .select()
        .from(schema.invoiceLineItems)
        .where(eq(schema.invoiceLineItems.invoiceId, cloned!.id));
      expect(clonedLines).toHaveLength(2);

      const [updatedSched] = await dbHandle.db
        .select()
        .from(schema.recurringSchedules)
        .where(eq(schema.recurringSchedules.id, sched.id));
      expect(updatedSched.nextRunDate).toBe('2027-01-23');
      expect(updatedSched.runCount).toBe(1);
      expect(updatedSched.lastRunAt).not.toBeNull();

      const auditRows = await dbHandle.db
        .select()
        .from(schema.auditLogs)
        .where(eq(schema.auditLogs.entityId, cloned!.id));
      expect(auditRows).toHaveLength(1);
      expect(auditRows[0].actorType).toBe('system');
      expect(auditRows[0].action).toBe('recurring.invoice_generated');

      const notifs = await dbHandle.db
        .select()
        .from(schema.notifications)
        .where(eq(schema.notifications.dedupeKey, `rec:${sched.id}:2026-12-23`));
      expect(notifs).toHaveLength(1);
      expect(notifs[0].status).toBe('sent');
    });
  });

  describe('/api/v1/recurring CRUD, RBAC & Org Isolation', () => {
    it('enforces RBAC, same-origin, org isolation, and atomic audit logs', async () => {
      dbHandle = await createTestDb();
      const orgA = await seedWorkspace(dbHandle.db, { email: 'owner@a.test', plan: 'business' });
      const orgB = await seedWorkspace(dbHandle.db, { email: 'owner@b.test', plan: 'business' });

      const [invA] = await dbHandle.db
        .insert(schema.invoices)
        .values({
          organizationId: orgA.organization.id,
          createdByUserId: orgA.user.id,
          invoiceNumber: 'INV-0010',
          publicToken: 'tok_org_a_000000000010',
          status: 'Draft',
          issueDate: '2026-12-23',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Alpha', email: 'alpha@test.io', address: '' },
          grandTotalMu: 50000,
          balanceDueMu: 50000,
        })
        .returning();

      // Member cannot POST -> 403
      const memberA: OrgContext = { ...orgA, role: 'member' };
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(memberA);
      const memberPost = await RECURRING_POST(
        new Request('http://localhost:3000/api/v1/recurring', {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
          body: JSON.stringify({
            sourceInvoiceId: invA.id,
            frequency: 'monthly',
            nextRunDate: '2027-01-01',
          }),
        })
      );
      expect(memberPost.status).toBe(403);

      // Org B cannot create schedule referencing Org A's invoice -> 404
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgB);
      const crossOrgCreate = await RECURRING_POST(
        new Request('http://localhost:3000/api/v1/recurring', {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
          body: JSON.stringify({
            sourceInvoiceId: invA.id,
            frequency: 'monthly',
            nextRunDate: '2027-01-01',
          }),
        })
      );
      expect(crossOrgCreate.status).toBe(404);

      // Org A owner creates schedule -> 201
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
      const createRes = await RECURRING_POST(
        new Request('http://localhost:3000/api/v1/recurring', {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
          body: JSON.stringify({
            sourceInvoiceId: invA.id,
            frequency: 'monthly',
            nextRunDate: '2027-01-01',
            autoSend: true,
          }),
        })
      );
      expect(createRes.status).toBe(201);
      const { schedule } = await createRes.json();
      expect(schedule.frequency).toBe('monthly');
      expect(schedule.autoSend).toBe(true);
      expect(schedule.active).toBe(true);

      // Org A viewer can GET -> 200 and sees schedule
      const viewerA: OrgContext = { ...orgA, role: 'viewer' };
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(viewerA);
      const listA = await RECURRING_GET(new Request('http://localhost:3000/api/v1/recurring'));
      expect(listA.status).toBe(200);
      const listABody = await listA.json();
      expect(listABody.schedules).toHaveLength(1);

      // Org B GET returns 0 schedules
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgB);
      const listB = await RECURRING_GET(new Request('http://localhost:3000/api/v1/recurring'));
      expect(listB.status).toBe(200);
      const listBBody = await listB.json();
      expect(listBBody.schedules).toHaveLength(0);

      // Org B cannot PATCH or DELETE Org A's schedule -> 404
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgB);
      const crossPatch = await RECURRING_PATCH(
        new Request(`http://localhost:3000/api/v1/recurring/${schedule.id}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
          body: JSON.stringify({ active: false }),
        }),
        { params: Promise.resolve({ id: schedule.id }) }
      );
      expect(crossPatch.status).toBe(404);

      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgB);
      const crossDelete = await RECURRING_DELETE(
        new Request(`http://localhost:3000/api/v1/recurring/${schedule.id}`, {
          method: 'DELETE',
          headers: { origin: 'http://localhost:3000' },
        }),
        { params: Promise.resolve({ id: schedule.id }) }
      );
      expect(crossDelete.status).toBe(404);

      // Org A accountant can PATCH -> 200 (pause)
      const accountantA: OrgContext = { ...orgA, role: 'accountant' };
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(accountantA);
      const patchRes = await RECURRING_PATCH(
        new Request(`http://localhost:3000/api/v1/recurring/${schedule.id}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
          body: JSON.stringify({ active: false, frequency: 'quarterly' }),
        }),
        { params: Promise.resolve({ id: schedule.id }) }
      );
      expect(patchRes.status).toBe(200);
      const patchBody = await patchRes.json();
      expect(patchBody.schedule.active).toBe(false);
      expect(patchBody.schedule.frequency).toBe('quarterly');

      // Org A owner DELETE -> 200
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(orgA);
      const delRes = await RECURRING_DELETE(
        new Request(`http://localhost:3000/api/v1/recurring/${schedule.id}`, {
          method: 'DELETE',
          headers: { origin: 'http://localhost:3000' },
        }),
        { params: Promise.resolve({ id: schedule.id }) }
      );
      expect(delRes.status).toBe(200);

      const audits = await dbHandle.db
        .select()
        .from(schema.auditLogs)
        .where(eq(schema.auditLogs.entityId, schedule.id));
      expect(audits.map((a) => a.action)).toEqual([
        'recurring.schedule_created',
        'recurring.schedule_updated',
        'recurring.schedule_deleted',
      ]);
    });

    it('allows a downgraded Free org to pause an active autoSend: true schedule while blocking autoSend/frequency edits', async () => {
      dbHandle = await createTestDb();
      const freeOrg = await seedWorkspace(dbHandle.db, {
        email: 'downgraded-pause@test.local',
        plan: 'free',
      });

      const [srcInv] = await dbHandle.db
        .insert(schema.invoices)
        .values({
          organizationId: freeOrg.organization.id,
          createdByUserId: freeOrg.user.id,
          invoiceNumber: 'INV-DOWN-PAUSE-1',
          publicToken: 'tok_down_pause_00001',
          status: 'Sent',
          issueDate: '2026-12-01',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Down Client', email: 'down@client.test', address: '' },
          grandTotalMu: 15000,
          balanceDueMu: 15000,
        })
        .returning();

      const [sched] = await dbHandle.db
        .insert(schema.recurringSchedules)
        .values({
          organizationId: freeOrg.organization.id,
          sourceInvoiceId: srcInv.id,
          frequency: 'monthly',
          nextRunDate: '2027-01-01',
          autoSend: true,
          active: true,
          createdByUserId: freeOrg.user.id,
        })
        .returning();

      // Still blocks autoSend: true on Free
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(freeOrg);
      const autoSendRes = await RECURRING_PATCH(
        new Request(`http://localhost:3000/api/v1/recurring/${sched.id}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
          body: JSON.stringify({ autoSend: true }),
        }),
        { params: Promise.resolve({ id: sched.id }) }
      );
      expect(autoSendRes.status).toBe(403);

      // Still blocks frequency changes on an active autoSend: true Free schedule
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(freeOrg);
      const freqRes = await RECURRING_PATCH(
        new Request(`http://localhost:3000/api/v1/recurring/${sched.id}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
          body: JSON.stringify({ frequency: 'weekly' }),
        }),
        { params: Promise.resolve({ id: sched.id }) }
      );
      expect(freqRes.status).toBe(403);

      // Allows pausing { active: false } without passing autoSend: false
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(freeOrg);
      const pauseRes = await RECURRING_PATCH(
        new Request(`http://localhost:3000/api/v1/recurring/${sched.id}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
          body: JSON.stringify({ active: false }),
        }),
        { params: Promise.resolve({ id: sched.id }) }
      );
      expect(pauseRes.status).toBe(200);
      const pauseBody = await pauseRes.json();
      expect(pauseBody.schedule.active).toBe(false);
    });
  });
});
