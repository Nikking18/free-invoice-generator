import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PATCH as INVOICE_PATCH } from '../../app/api/v1/invoices/[id]/route';
import { GET as AUDIT_LOGS_GET } from '../../app/api/v1/audit-logs/route';
import { POST as RESEND_WEBHOOK_POST } from '../../app/api/webhooks/resend/route';
import { processBillingEvent } from '../billing/sync';
import { redactAuditDiff } from '../server/audit';
import * as schema from '../server/db/schema';
import { validateInvoiceStatusAndPayment } from '../server/invoiceStatus';
import * as sessionMod from '../server/session';
import { TaxRateWriteSchema } from '../server/taxRates';
import { claimWebhookEvent, sanitizeWebhookSummary } from '../server/webhooks';
import { createTestDb, seedWorkspace, type TestDbHandle } from './helpers/testDb';

function signSvix(params: {
  svixId: string;
  timestampSec: number;
  rawBody: string;
  secretBase64: string;
}): string {
  const key = Buffer.from(params.secretBase64, 'base64');
  const sig = createHmac('sha256', key)
    .update(`${params.svixId}.${params.timestampSec}.${params.rawBody}`)
    .digest('base64');
  return `v1,${sig}`;
}

describe('R1b independent security & code review fixes (RED -> GREEN)', () => {
  let dbHandle: TestDbHandle | null = null;
  const origResendSecret = process.env.RESEND_WEBHOOK_SECRET;
  const testSecretB64 = Buffer.from('r1b_review_fixes_secret_32_bytes!').toString('base64');

  beforeEach(() => {
    process.env.RESEND_WEBHOOK_SECRET = `whsec_${testSecretB64}`;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    if (origResendSecret === undefined) {
      delete process.env.RESEND_WEBHOOK_SECRET;
    } else {
      process.env.RESEND_WEBHOOK_SECRET = origResendSecret;
    }
    if (dbHandle) {
      await dbHandle.close();
      dbHandle = null;
    }
  });

  it('C1: migration 0005 conditionally grants DML to app_runtime and runbook documents privilege verification', () => {
    const sql0005 = fs.readFileSync(
      path.join(process.cwd(), 'drizzle/0005_r1b_tax_rates_and_webhooks.sql'),
      'utf8'
    );
    expect(sql0005).toContain("rolname = 'app_runtime'");
    expect(sql0005).toContain('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "tax_rates", "webhook_events" TO app_runtime');

    const runbook = fs.readFileSync(
      path.join(process.cwd(), 'docs/runbooks/backup-restore.md'),
      'utf8'
    );
    expect(runbook).toContain('has_table_privilege');
    // I8: no live Neon endpoints or internal Vercel/Neon IDs leaked into docs
    expect(runbook).not.toMatch(/ep-shy-rice|ep-gentle-flower|aged-resonance-26997927|org-green-art-37794158|tN0KnHR349XUI78f|ltpbRsD0kGpRPLTY|OG8yOoRHpYSCkaMf/);
  });

  it('C2: hooks/useRepository.ts preserves accountant and approver roles and fails closed to viewer', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'hooks/useRepository.ts'), 'utf8');
    expect(src).toContain('isOrgRole');
    expect(src).toContain(": 'viewer'");
    expect(src).not.toContain(": 'member'");
  });

  it('I4: rejects leaving Paid status without reducing amountPaid below grandTotal', async () => {
    expect(() =>
      validateInvoiceStatusAndPayment({
        currentStatus: 'Paid',
        requestedStatus: 'Draft',
        grandTotalMu: 10000,
        currentAmountPaidMu: 10000,
      })
    ).toThrow(/amount paid/i);

    dbHandle = await createTestDb();
    const ctx = await seedWorkspace(dbHandle.db, { email: 'owner@i4.test', plan: 'business' });
    const [inv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: ctx.organization.id,
        createdByUserId: ctx.user.id,
        invoiceNumber: 'INV-I4-001',
        publicToken: 'tok_i4_001',
        status: 'Paid',
        issueDate: '2026-12-23',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Client', address: '1 Main St' },
        grandTotalMu: 10000,
        amountPaidMu: 10000,
        balanceDueMu: 0,
      })
      .returning();

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ctx);
    const res = await INVOICE_PATCH(
      new Request(`http://localhost:3000/api/v1/invoices/${inv.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ status: 'Draft' }),
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(res.status).toBe(400);
  });

  it('I5: reclaims stale received webhook claims, blocks stale payment_failed after newer payment_succeeded, and locks resend delivery rows in tx', async () => {
    dbHandle = await createTestDb();
    const ctx = await seedWorkspace(dbHandle.db, { email: 'owner@i5.test', plan: 'pro' });
    await dbHandle.db
      .update(schema.organization)
      .set({ subscriptionStatus: 'active', billingSubscriptionId: 'sub_i5_active' })
      .where(eq(schema.organization.id, ctx.organization.id));

    // Stale 'received' claim older than lease window (5 min) should reclaim
    const oldTime = new Date(Date.now() - 10 * 60_000);
    const first = await claimWebhookEvent(
      {
        provider: 'resend',
        providerEventId: 'evt_stale_received',
        eventType: 'email.delivered',
        now: oldTime,
      },
      dbHandle.db
    );
    expect(first.claimed).toBe(true);
    const reclaimed = await claimWebhookEvent(
      {
        provider: 'resend',
        providerEventId: 'evt_stale_received',
        eventType: 'email.delivered',
        now: new Date(),
      },
      dbHandle.db
    );
    expect(reclaimed.claimed).toBe(true);
    expect(reclaimed.retried).toBe(true);

    // Newer payment_succeeded at t=200 (intentionally omitting subscriptionId from rawSummary, like old callers),
    // then delayed payment_failed at t=100 -> must STILL be marked ignored_stale!
    const okRes = await processBillingEvent({
      id: 'dodo_pay_ok_200',
      provider: 'dodo',
      type: 'payment.succeeded',
      kind: 'payment_succeeded',
      organizationId: ctx.organization.id,
      subscriptionId: 'sub_i5_active',
      customerId: null,
      eventTimestamp: new Date('2026-12-23T10:02:00Z'),
      rawSummary: { paymentId: 'pay_200' },
    });
    expect(okRes.processed).toBe(true);

    const failRes = await processBillingEvent({
      id: 'dodo_pay_fail_100',
      provider: 'dodo',
      type: 'payment.failed',
      kind: 'payment_failed',
      organizationId: ctx.organization.id,
      subscriptionId: 'sub_i5_active',
      customerId: null,
      eventTimestamp: new Date('2026-12-23T10:01:00Z'),
      rawSummary: { paymentId: 'pay_100', retryAttempt: 1 },
    });
    expect(failRes.stale).toBe(true);
    expect(failRes.processed).toBe(false);

    // Ensure DodoBillingProvider emits subscriptionId in rawSummary for both payment.* events
    const dodoSrc = fs.readFileSync(path.join(process.cwd(), 'lib/billing/dodo.ts'), 'utf8');
    expect((dodoSrc.match(/\.\.\.\(subscriptionId \? \{ subscriptionId \} : \{\}\)/g) ?? []).length).toBeGreaterThanOrEqual(2);

    const [orgAfter] = await dbHandle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, ctx.organization.id));
    expect(orgAfter.subscriptionStatus).toBe('active');

    // Resend webhook locks delivery inside tx and prevents stale overwrite
    const [inv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: ctx.organization.id,
        createdByUserId: ctx.user.id,
        invoiceNumber: 'INV-I5-1',
        publicToken: 'tok_i5_1',
        status: 'Sent',
        issueDate: '2026-12-23',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Buyer', address: '1 Way' },
        grandTotalMu: 1000,
        balanceDueMu: 1000,
      })
      .returning();
    await dbHandle.db.insert(schema.invoiceDeliveries).values({
      organizationId: ctx.organization.id,
      invoiceId: inv.id,
      channel: 'email',
      recipient: 'buyer@example.com',
      providerMessageId: 're_i5_msg',
      status: 'sent',
    });

    const tOpen = Math.floor(Date.now() / 1000);
    const bodyOpen = JSON.stringify({ type: 'email.opened', data: { email_id: 're_i5_msg' } });
    expect(
      (
        await RESEND_WEBHOOK_POST(
          new Request('https://www.freeinvoice.live/api/webhooks/resend', {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'svix-id': 'svix_i5_open',
              'svix-timestamp': String(tOpen),
              'svix-signature': signSvix({
                svixId: 'svix_i5_open',
                timestampSec: tOpen,
                rawBody: bodyOpen,
                secretBase64: testSecretB64,
              }),
            },
            body: bodyOpen,
          })
        )
      ).status
    ).toBe(200);

    const bodyDel = JSON.stringify({ type: 'email.delivered', data: { email_id: 're_i5_msg' } });
    const delRes = await RESEND_WEBHOOK_POST(
      new Request('https://www.freeinvoice.live/api/webhooks/resend', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'svix-id': 'svix_i5_del',
          'svix-timestamp': String(tOpen - 10),
          'svix-signature': signSvix({
            svixId: 'svix_i5_del',
            timestampSec: tOpen - 10,
            rawBody: bodyDel,
            secretBase64: testSecretB64,
          }),
        },
        body: bodyDel,
      })
    );
    expect((await delRes.json()).ignoredOutOfOrder).toBe(true);
  });

  it('I6: redacts camelCase pan keys consistently in audit and webhook sanitizers without redacting company/japan/panel', () => {
    const out = redactAuditDiff({
      company: 'Acme',
      panel: 'main',
      japan: 'JP',
      expanded: true,
      pan: '4111',
      PAN: '4111',
      card_pan: '4111',
      'card-pan': '4111',
      panNumber: '4111',
      cardPan: '4111',
      primaryPan: '4111',
      cardPAN: '4111',
    }) as Record<string, unknown>;

    expect(out.company).toBe('Acme');
    expect(out.panel).toBe('main');
    expect(out.japan).toBe('JP');
    expect(out.expanded).toBe(true);
    for (const k of ['pan', 'PAN', 'card_pan', 'card-pan', 'panNumber', 'cardPan', 'primaryPan', 'cardPAN']) {
      expect(out[k]).toBe('[REDACTED]');
    }

    const wh = sanitizeWebhookSummary({
      company: 'Acme',
      panNumber: '4111',
      cardPan: '4111',
    }) as Record<string, unknown>;
    expect(wh.company).toBe('Acme');
    expect(wh.panNumber).toBe('[REDACTED]');
    expect(wh.cardPan).toBe('[REDACTED]');
  });

  it('I7: paginates audit_logs without skipping rows sharing the same millisecond', async () => {
    dbHandle = await createTestDb();
    const ctx = await seedWorkspace(dbHandle.db, { email: 'owner@i7.test', plan: 'business' });

    await dbHandle.db.insert(schema.auditLogs).values([
      {
        organizationId: ctx.organization.id,
        actorUserId: ctx.user.id,
        actorRole: 'owner',
        action: 'a.1',
        entityType: 'invoice',
        entityId: '1',
        createdAt: new Date('2026-12-23T12:00:00.123Z'),
      },
      {
        organizationId: ctx.organization.id,
        actorUserId: ctx.user.id,
        actorRole: 'owner',
        action: 'a.2',
        entityType: 'invoice',
        entityId: '2',
        createdAt: new Date('2026-12-23T12:00:00.123Z'),
      },
    ]);
    // Insert microsecond-distinct rows sharing millisecond .456
    const rawPool = (dbHandle.db as unknown as { execute: (q: unknown) => Promise<unknown> }).execute;
    expect(typeof rawPool).toBe('function');
    await dbHandle.db.execute(
      sql.raw(`INSERT INTO audit_logs (organization_id, actor_user_id, actor_role, action, entity_type, entity_id, created_at)
       VALUES
         ('${ctx.organization.id}', '${ctx.user.id}', 'owner', 'us.hi', 'invoice', '3', '2026-12-23T12:00:01.456789Z'),
         ('${ctx.organization.id}', '${ctx.user.id}', 'owner', 'us.lo', 'invoice', '4', '2026-12-23T12:00:01.456123Z')`)
    );

    const seen: string[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 6; i++) {
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ctx);
      const url = cursor
        ? `http://localhost:3000/api/v1/audit-logs?limit=1&cursor=${encodeURIComponent(cursor)}`
        : 'http://localhost:3000/api/v1/audit-logs?limit=1';
      const res = await AUDIT_LOGS_GET(new Request(url));
      expect(res.status).toBe(200);
      const body = await res.json();
      seen.push(...body.auditLogs.map((r: { action: string }) => r.action));
      cursor = body.nextCursor;
      if (!cursor) break;
    }
    expect(seen).toHaveLength(4);
    expect(seen.slice(0, 2)).toEqual(['us.hi', 'us.lo']);
    expect(new Set(seen.slice(2))).toEqual(new Set(['a.1', 'a.2']));
  });

  it('I9 & I11: llms.txt shows 12-tool count and TaxRateWriteSchema rejects mismatched rateBps/ratePpm/ratePercent', () => {
    const llms = fs.readFileSync(path.join(process.cwd(), 'app/llms.txt/route.ts'), 'utf8');
    expect(llms).toContain('12-tool');
    expect(llms).toContain('BILL');
    expect(llms).toContain('Invoice2go');

    expect(
      TaxRateWriteSchema.safeParse({ name: 'Bad Drift', rateBps: 999, ratePpm: 99800 }).success
    ).toBe(false);
    expect(
      TaxRateWriteSchema.safeParse({ name: 'Bad Pct', ratePercent: 5, ratePpm: 99750 }).success
    ).toBe(false);
    expect(
      TaxRateWriteSchema.safeParse({ name: 'Exact QST', rateBps: 998, ratePpm: 99750, ratePercent: 9.975 }).success
    ).toBe(true);
  });
});
