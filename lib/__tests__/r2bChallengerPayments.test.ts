import { createHmac } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as PUBLIC_CHECKOUT_POST } from '../../app/api/i/[token]/checkout/route';
import { POST as STATEMENT_CHECKOUT_POST } from '../../app/api/s/[token]/checkout/route';
import { POST as PAYMENTS_POST } from '../../app/api/v1/invoices/[id]/payments/route';
import {
  GET as CONNECT_GET,
  POST as CONNECT_POST,
} from '../../app/api/v1/payments/connect/route';
import { POST as STRIPE_CONNECT_WEBHOOK_POST } from '../../app/api/webhooks/stripe-connect/route';
import * as schema from '../server/db/schema';
import * as emailMod from '../server/email';
import { resetRateLimitStoreForTests } from '../server/rateLimit';
import { dispatchPaymentReceiptEmail } from '../server/receipts';
import * as sessionMod from '../server/session';
import type { OrgContext } from '../server/session';
import { setStripeFetchForTests } from '../server/stripeConnect';
import { createTestDb, seedWorkspace, type TestDbHandle } from './helpers/testDb';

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

function signStripeWebhook(
  rawBody: string,
  secret: string,
  tsSec = Math.floor(Date.now() / 1000)
): string {
  const sig = createHmac('sha256', secret)
    .update(`${tsSec}.${rawBody}`, 'utf8')
    .digest('hex');
  return `t=${tsSec},v1=${sig}`;
}

function postSignedWebhook(rawBody: string, sigHeader?: string | null) {
  return STRIPE_CONNECT_WEBHOOK_POST(
    new Request('http://localhost:3000/api/webhooks/stripe-connect', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(sigHeader !== undefined && sigHeader !== null
          ? { 'stripe-signature': sigHeader }
          : {}),
      },
      body: rawBody,
    })
  );
}

describe('R2b Challenger Probes: Stripe Connect, Webhooks, Multi-Invoice Settlement & Receipts', () => {
  let dbHandle: TestDbHandle | null = null;
  const origStripeKey = process.env.STRIPE_SECRET_KEY;
  const origStripeWebhook = process.env.STRIPE_WEBHOOK_SECRET;
  const origAppUrl = process.env.NEXT_PUBLIC_APP_URL;

  const TEST_STRIPE_KEY = 'sk_test_challenger_12345';
  const TEST_WEBHOOK_SECRET = 'whsec_test_challenger_98765';

  beforeEach(() => {
    resetRateLimitStoreForTests();
    setStripeFetchForTests(null);
    process.env.STRIPE_SECRET_KEY = TEST_STRIPE_KEY;
    process.env.STRIPE_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
    process.env.NEXT_PUBLIC_APP_URL = 'https://www.freeinvoice.live';
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    setStripeFetchForTests(null);
    resetRateLimitStoreForTests();
    if (origStripeKey === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = origStripeKey;
    if (origStripeWebhook === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
    else process.env.STRIPE_WEBHOOK_SECRET = origStripeWebhook;
    if (origAppUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = origAppUrl;
    if (dbHandle) {
      await dbHandle.close();
      dbHandle = null;
    }
  });

  it('rejects spoofed/missing event.account and cross-org metadata.invoiceIds injection', async () => {
    dbHandle = await createTestDb();
    const orgA = await seedWorkspace(dbHandle.db, { email: 'org-a@chal.test', plan: 'pro' });
    const orgB = await seedWorkspace(dbHandle.db, { email: 'org-b@chal.test', plan: 'pro' });

    await dbHandle.db
      .update(schema.organization)
      .set({ stripeConnectAccountId: 'acct_org_a', stripeConnectChargesEnabled: true })
      .where(eq(schema.organization.id, orgA.organization.id));
    await dbHandle.db
      .update(schema.organization)
      .set({ stripeConnectAccountId: 'acct_org_b', stripeConnectChargesEnabled: true })
      .where(eq(schema.organization.id, orgB.organization.id));

    const [invA] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: orgA.organization.id,
        createdByUserId: orgA.user.id,
        invoiceNumber: 'INV-CHAL-A',
        publicToken: 'tok_chal_a_1234567890',
        status: 'Sent',
        sentAt: new Date(),
        issueDate: '2026-12-24',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Client A', email: 'a@client.test', address: '' },
        grandTotalMu: 10000,
        balanceDueMu: 10000,
      })
      .returning();

    const [invB] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: orgB.organization.id,
        createdByUserId: orgB.user.id,
        invoiceNumber: 'INV-CHAL-B',
        publicToken: 'tok_chal_b_1234567890',
        status: 'Sent',
        sentAt: new Date(),
        issueDate: '2026-12-24',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Client B', email: 'b@client.test', address: '' },
        grandTotalMu: 20000,
        balanceDueMu: 20000,
      })
      .returning();

    const missingAcctPayload = JSON.stringify({
      id: 'evt_missing_acct',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_missing_acct',
          payment_intent: 'pi_missing_acct',
          payment_status: 'paid',
          amount_total: 10000,
          currency: 'usd',
          metadata: { organizationId: orgA.organization.id, invoiceId: invA.id },
        },
      },
    });
    expect(
      (await postSignedWebhook(missingAcctPayload, signStripeWebhook(missingAcctPayload, TEST_WEBHOOK_SECRET))).status
    ).toBe(400);

    const spoofNoOrgPayload = JSON.stringify({
      id: 'evt_spoof_no_org',
      type: 'checkout.session.completed',
      account: 'acct_org_b',
      data: {
        object: {
          id: 'cs_spoof_no_org',
          payment_intent: 'pi_spoof_no_org',
          payment_status: 'paid',
          amount_total: 10000,
          currency: 'usd',
          metadata: { invoiceId: invA.id },
        },
      },
    });
    expect(
      (await postSignedWebhook(spoofNoOrgPayload, signStripeWebhook(spoofNoOrgPayload, TEST_WEBHOOK_SECRET))).status
    ).toBe(400);

    const crossOrgInjectPayload = JSON.stringify({
      id: 'evt_cross_org_inject',
      type: 'checkout.session.completed',
      account: 'acct_org_a',
      data: {
        object: {
          id: 'cs_cross_org_inject',
          payment_intent: 'pi_cross_org_inject',
          payment_status: 'paid',
          amount_total: 30000,
          currency: 'usd',
          metadata: {
            organizationId: orgA.organization.id,
            invoiceId: invA.id,
            invoiceIdsCsv: `${invA.id},${invB.id}`,
          },
        },
      },
    });
    expect(
      (
        await postSignedWebhook(
          crossOrgInjectPayload,
          signStripeWebhook(crossOrgInjectPayload, TEST_WEBHOOK_SECRET)
        )
      ).status
    ).toBe(400);

    const acctUpdatedMismatch = JSON.stringify({
      id: 'evt_acct_upd_mismatch',
      type: 'account.updated',
      account: 'acct_org_b',
      data: {
        object: {
          id: 'acct_org_a',
          charges_enabled: false,
          payouts_enabled: false,
          details_submitted: false,
        },
      },
    });
    expect(
      (
        await postSignedWebhook(
          acctUpdatedMismatch,
          signStripeWebhook(acctUpdatedMismatch, TEST_WEBHOOK_SECRET)
        )
      ).status
    ).toBe(400);

    const [invAAfter] = await dbHandle.db
      .select()
      .from(schema.invoices)
      .where(eq(schema.invoices.id, invA.id));
    const [invBAfter] = await dbHandle.db
      .select()
      .from(schema.invoices)
      .where(eq(schema.invoices.id, invB.id));
    expect(invAAfter.status).toBe('Sent');
    expect(invAAfter.balanceDueMu).toBe(10000);
    expect(invBAfter.status).toBe('Sent');
    expect(invBAfter.balanceDueMu).toBe(20000);
  });

  it('rejects replay/stale (>300s), future (>+300s), malformed Stripe-Signature headers, and dedupes concurrent duplicate webhooks via Promise.all', async () => {
    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'sig-chal@test.local', plan: 'pro' });
    await dbHandle.db
      .update(schema.organization)
      .set({ stripeConnectAccountId: 'acct_sig_chal', stripeConnectChargesEnabled: true })
      .where(eq(schema.organization.id, org.organization.id));

    const [inv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: org.organization.id,
        createdByUserId: org.user.id,
        invoiceNumber: 'INV-SIG-CHAL',
        publicToken: 'tok_sig_chal_12345678',
        status: 'Sent',
        sentAt: new Date(),
        issueDate: '2026-12-24',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Sig Client', email: 'sig@client.test', address: '' },
        grandTotalMu: 12000,
        balanceDueMu: 12000,
      })
      .returning();

    const receiptSpy = vi
      .spyOn(emailMod, 'sendPaymentReceiptEmail')
      .mockResolvedValue({ delivered: true, skipped: false, id: 'rcpt_chal_1' });

    const nowSec = Math.floor(Date.now() / 1000);
    const raw = JSON.stringify({
      id: 'evt_sig_probe_1',
      type: 'checkout.session.completed',
      account: 'acct_sig_chal',
      data: {
        object: {
          id: 'cs_sig_probe_1',
          payment_intent: 'pi_sig_probe_1',
          payment_status: 'paid',
          amount_total: 12000,
          currency: 'usd',
          metadata: { organizationId: org.organization.id, invoiceId: inv.id },
        },
      },
    });

    expect((await postSignedWebhook(raw, null)).status).toBe(400);
    expect((await postSignedWebhook(raw, '')).status).toBe(400);
    expect((await postSignedWebhook(raw, 'v1=abcdef')).status).toBe(400);
    expect((await postSignedWebhook(raw, 't=notanumber,v1=abcdef')).status).toBe(400);
    expect((await postSignedWebhook(raw, `t=${nowSec},v1=oddlengthhex`)).status).toBe(400);
    expect((await postSignedWebhook(raw, `t=${nowSec},v1=zzzz`)).status).toBe(400);
    expect(
      (await postSignedWebhook(raw, signStripeWebhook(raw, TEST_WEBHOOK_SECRET, nowSec - 305))).status
    ).toBe(400);
    expect(
      (await postSignedWebhook(raw, signStripeWebhook(raw, TEST_WEBHOOK_SECRET, nowSec + 305))).status
    ).toBe(400);

    const validSig = signStripeWebhook(raw, TEST_WEBHOOK_SECRET, nowSec);
    expect((await postSignedWebhook(raw.replace('12000', '100'), validSig)).status).toBe(400);

    const rotatedHeader = `t=${nowSec},v1=${'0'.repeat(64)},v1=${validSig.split('v1=')[1]}`;
    const concurrentResponses = await Promise.all(
      Array.from({ length: 5 }, () => postSignedWebhook(raw, rotatedHeader))
    );
    expect(concurrentResponses.every((r) => r.status === 200)).toBe(true);
    const bodies = await Promise.all(concurrentResponses.map((r) => r.json()));
    expect(bodies.filter((b) => b.settledCount === 1)).toHaveLength(1);
    expect(bodies.filter((b) => b.duplicate === true && b.status === 'ignored_dup')).toHaveLength(4);

    const payRows = await dbHandle.db
      .select()
      .from(schema.payments)
      .where(eq(schema.payments.invoiceId, inv.id));
    expect(payRows).toHaveLength(1);
    expect(receiptSpy).toHaveBeenCalledTimes(1);
  });

  it('handles async ACH states (unpaid, no_payment_required, async_payment_failed, async_payment_succeeded)', async () => {
    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'ach-chal@test.local', plan: 'pro' });
    await dbHandle.db
      .update(schema.organization)
      .set({ stripeConnectAccountId: 'acct_ach_chal', stripeConnectChargesEnabled: true })
      .where(eq(schema.organization.id, org.organization.id));

    const [inv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: org.organization.id,
        createdByUserId: org.user.id,
        invoiceNumber: 'INV-ACH-CHAL',
        publicToken: 'tok_ach_chal_12345678',
        status: 'Sent',
        sentAt: new Date(),
        issueDate: '2026-12-24',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'ACH Client', email: 'ach@client.test', address: '' },
        grandTotalMu: 45000,
        balanceDueMu: 45000,
      })
      .returning();

    const receiptSpy = vi
      .spyOn(emailMod, 'sendPaymentReceiptEmail')
      .mockResolvedValue({ delivered: true, skipped: false, id: 'rcpt_ach_1' });

    const sendEvt = async (payload: unknown) => {
      const raw = JSON.stringify(payload);
      return postSignedWebhook(raw, signStripeWebhook(raw, TEST_WEBHOOK_SECRET));
    };

    const unpaidRes = await sendEvt({
      id: 'evt_ach_unpaid',
      type: 'checkout.session.completed',
      account: 'acct_ach_chal',
      data: {
        object: {
          id: 'cs_ach_chal',
          payment_intent: 'pi_ach_chal',
          payment_status: 'unpaid',
          payment_method_types: ['us_bank_account'],
          amount_total: 45000,
          currency: 'usd',
          metadata: { organizationId: org.organization.id, invoiceId: inv.id },
        },
      },
    });
    expect(unpaidRes.status).toBe(200);
    expect(await unpaidRes.json()).toMatchObject({ received: true, pending: true });

    const nprRes = await sendEvt({
      id: 'evt_ach_npr',
      type: 'checkout.session.completed',
      account: 'acct_ach_chal',
      data: {
        object: {
          id: 'cs_ach_npr',
          payment_intent: null,
          payment_status: 'no_payment_required',
          amount_total: 0,
          currency: 'usd',
          metadata: { organizationId: org.organization.id, invoiceId: inv.id },
        },
      },
    });
    expect(nprRes.status).toBe(200);
    expect(await nprRes.json()).toMatchObject({ received: true, pending: true });

    const failRes = await sendEvt({
      id: 'evt_ach_failed_1',
      type: 'checkout.session.async_payment_failed',
      account: 'acct_ach_chal',
      data: {
        object: {
          id: 'cs_ach_chal',
          payment_intent: 'pi_ach_chal',
          amount_total: 45000,
          currency: 'usd',
          metadata: { organizationId: org.organization.id, invoiceId: inv.id },
        },
      },
    });
    expect(failRes.status).toBe(200);
    expect(receiptSpy).not.toHaveBeenCalled();

    const okRes = await sendEvt({
      id: 'evt_ach_ok_1',
      type: 'checkout.session.async_payment_succeeded',
      account: 'acct_ach_chal',
      data: {
        object: {
          id: 'cs_ach_chal_2',
          payment_intent: 'pi_ach_chal_2',
          payment_status: 'paid',
          amount_total: 45000,
          currency: 'usd',
          metadata: { organizationId: org.organization.id, invoiceId: inv.id },
        },
      },
    });
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toMatchObject({ received: true, settledCount: 1 });

    const [invAfterOk] = await dbHandle.db
      .select()
      .from(schema.invoices)
      .where(eq(schema.invoices.id, inv.id));
    expect(invAfterOk.status).toBe('Paid');
    expect(invAfterOk.balanceDueMu).toBe(0);

    const [payRow] = await dbHandle.db
      .select()
      .from(schema.payments)
      .where(eq(schema.payments.invoiceId, inv.id));
    expect(payRow.method).toBe('ach');
    expect(receiptSpy).toHaveBeenCalledTimes(1);
  });

  it('handles concurrent manual payment & currency mismatch in multi-invoice statement settlement', async () => {
    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'multi-ok@test.local', plan: 'pro' });
    await dbHandle.db
      .update(schema.organization)
      .set({ stripeConnectAccountId: 'acct_multi_ok', stripeConnectChargesEnabled: true })
      .where(eq(schema.organization.id, org.organization.id));

    const [invPaidManual, invOpenA, invEur] = await dbHandle.db
      .insert(schema.invoices)
      .values([
        {
          organizationId: org.organization.id,
          createdByUserId: org.user.id,
          invoiceNumber: 'INV-MOK-1',
          publicToken: 'tok_mok_1_12345678901',
          status: 'Paid',
          sentAt: new Date(),
          issueDate: '2026-12-24',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'MC Client', email: 'mc@client.test', address: '' },
          grandTotalMu: 10000,
          amountPaidMu: 10000,
          balanceDueMu: 0,
        },
        {
          organizationId: org.organization.id,
          createdByUserId: org.user.id,
          invoiceNumber: 'INV-MOK-2',
          publicToken: 'tok_mok_2_12345678901',
          status: 'Sent',
          sentAt: new Date(),
          issueDate: '2026-12-24',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'MC Client', email: 'mc@client.test', address: '' },
          grandTotalMu: 15000,
          balanceDueMu: 15000,
        },
        {
          organizationId: org.organization.id,
          createdByUserId: org.user.id,
          invoiceNumber: 'INV-MOK-EUR',
          publicToken: 'tok_mok_eur_123456789',
          status: 'Sent',
          sentAt: new Date(),
          issueDate: '2026-12-24',
          currencyCode: 'EUR',
          currencySymbol: '€',
          clientSnapshot: { name: 'MC Client', email: 'mc@client.test', address: '' },
          grandTotalMu: 15000,
          balanceDueMu: 15000,
        },
      ])
      .returning();

    vi.spyOn(emailMod, 'sendPaymentReceiptEmail').mockResolvedValue({
      delivered: true,
      skipped: false,
      id: 'rcpt_mok',
    });

    const sendEvt = (payload: unknown) => {
      const raw = JSON.stringify(payload);
      return postSignedWebhook(raw, signStripeWebhook(raw, TEST_WEBHOOK_SECRET));
    };

    const currMismatchRes = await sendEvt({
      id: 'evt_mok_curr_mismatch',
      type: 'checkout.session.completed',
      account: 'acct_multi_ok',
      data: {
        object: {
          id: 'cs_mok_curr',
          payment_intent: 'pi_mok_curr',
          payment_status: 'paid',
          amount_total: 30000,
          currency: 'usd',
          metadata: {
            organizationId: org.organization.id,
            invoiceId: invOpenA.id,
            invoiceIdsCsv: `${invOpenA.id},${invEur.id}`,
          },
        },
      },
    });
    expect(currMismatchRes.status).toBe(400);

    const manualPaidRes = await sendEvt({
      id: 'evt_mok_manual_paid',
      type: 'checkout.session.completed',
      account: 'acct_multi_ok',
      data: {
        object: {
          id: 'cs_mok_manual',
          payment_intent: 'pi_mok_manual',
          payment_status: 'paid',
          amount_total: 25000,
          currency: 'usd',
          metadata: {
            organizationId: org.organization.id,
            invoiceId: invPaidManual.id,
            invoiceIdsCsv: `${invPaidManual.id},${invOpenA.id}`,
          },
        },
      },
    });
    expect(manualPaidRes.status).toBe(200);
    expect(await manualPaidRes.json()).toMatchObject({ received: true, settledCount: 1 });
    const [invOpenAAfter] = await dbHandle.db
      .select()
      .from(schema.invoices)
      .where(eq(schema.invoices.id, invOpenA.id));
    expect(invOpenAAfter.status).toBe('Paid');
    expect(invOpenAAfter.balanceDueMu).toBe(0);
  });

  // REGRESSION 1: Multi-invoice statement settlement when one invoice was concurrently voided
  it('REGRESSION: settles remaining open invoices in a multi-invoice statement checkout even if one invoice was concurrently voided', async () => {
    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'multi-void@test.local', plan: 'pro' });
    await dbHandle.db
      .update(schema.organization)
      .set({ stripeConnectAccountId: 'acct_multi_void', stripeConnectChargesEnabled: true })
      .where(eq(schema.organization.id, org.organization.id));

    const [invVoided, invOpenB] = await dbHandle.db
      .insert(schema.invoices)
      .values([
        {
          organizationId: org.organization.id,
          createdByUserId: org.user.id,
          invoiceNumber: 'INV-MV-VOID',
          publicToken: 'tok_mv_void_1234567890',
          status: 'Cancelled',
          voidedAt: new Date(),
          sentAt: new Date(),
          issueDate: '2026-12-24',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'MV Client', email: 'mv@client.test', address: '' },
          grandTotalMu: 10000,
          balanceDueMu: 0,
        },
        {
          organizationId: org.organization.id,
          createdByUserId: org.user.id,
          invoiceNumber: 'INV-MV-OPEN',
          publicToken: 'tok_mv_open_1234567890',
          status: 'Sent',
          sentAt: new Date(),
          issueDate: '2026-12-24',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'MV Client', email: 'mv@client.test', address: '' },
          grandTotalMu: 15000,
          balanceDueMu: 15000,
        },
      ])
      .returning();

    vi.spyOn(emailMod, 'sendPaymentReceiptEmail').mockResolvedValue({
      delivered: true,
      skipped: false,
      id: 'rcpt_mv',
    });

    const raw = JSON.stringify({
      id: 'evt_mv_voided_mix',
      type: 'checkout.session.async_payment_succeeded',
      account: 'acct_multi_void',
      data: {
        object: {
          id: 'cs_mv_void',
          payment_intent: 'pi_mv_void',
          payment_status: 'paid',
          amount_total: 25000,
          currency: 'usd',
          metadata: {
            organizationId: org.organization.id,
            invoiceId: invVoided.id,
            invoiceIdsCsv: `${invVoided.id},${invOpenB.id}`,
          },
        },
      },
    });
    const res = await postSignedWebhook(raw, signStripeWebhook(raw, TEST_WEBHOOK_SECRET));
    expect(res.status).toBe(200);
    const [invOpenBAfter] = await dbHandle.db
      .select()
      .from(schema.invoices)
      .where(eq(schema.invoices.id, invOpenB.id));
    expect(invOpenBAfter.status).toBe('Paid');
    expect(invOpenBAfter.balanceDueMu).toBe(0);
  });

  // REGRESSION 2: Public checkout endpoint allows paying estimates/quotes directly
  it('REGRESSION: blocks online Stripe Checkout on quote/estimate public tokens consistent with PublicInvoicePage', async () => {
    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'est-chk@test.local', plan: 'pro' });
    await dbHandle.db
      .update(schema.organization)
      .set({ stripeConnectAccountId: 'acct_est_chk', stripeConnectChargesEnabled: true })
      .where(eq(schema.organization.id, org.organization.id));

    const [est] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: org.organization.id,
        createdByUserId: org.user.id,
        invoiceNumber: 'EST-CHK-1',
        publicToken: 'tok_est_chk_1234567890',
        status: 'Sent',
        sentAt: new Date(),
        issueDate: '2026-12-24',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Est Client', email: 'est@client.test', address: '' },
        issuerSnapshot: {
          name: 'Studio',
          ownerName: 'Owner',
          email: 'est-chk@test.local',
          phone: '',
          website: '',
          address: '',
          documentType: 'estimate',
        },
        grandTotalMu: 10000,
        balanceDueMu: 10000,
      })
      .returning();

    setStripeFetchForTests(async () => {
      return new Response(
        JSON.stringify({ id: 'cs_est_bad', url: 'https://checkout.stripe.com/c/pay/cs_est_bad' }),
        { status: 200 }
      );
    });

    const res = await PUBLIC_CHECKOUT_POST(
      jsonReq(`http://localhost:3000/api/i/${est.publicToken}/checkout`, 'POST', {
        provider: 'stripe_connect',
      }),
      { params: Promise.resolve({ token: est.publicToken }) }
    );
    expect(res.status).toBe(409);
  });

  it('enforces RBAC across all 6 roles, plan gating (incl. expired trial), and 0% application_fee_amount on invoice & statement checkouts', async () => {
    dbHandle = await createTestDb();
    const expiredTrialOrg = await seedWorkspace(dbHandle.db, {
      email: 'trial-exp@chal.test',
      plan: 'pro',
    });
    await dbHandle.db
      .update(schema.organization)
      .set({
        subscriptionStatus: 'trialing',
        trialEndsAt: new Date(Date.now() - 60_000),
      })
      .where(eq(schema.organization.id, expiredTrialOrg.organization.id));

    const [reloadedExpired] = await dbHandle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, expiredTrialOrg.organization.id));

    const bizOwner = await seedWorkspace(dbHandle.db, {
      email: 'biz-conn@chal.test',
      plan: 'business',
    });
    await dbHandle.db
      .update(schema.organization)
      .set({ stripeConnectAccountId: 'acct_biz_0fee', stripeConnectChargesEnabled: true })
      .where(eq(schema.organization.id, bizOwner.organization.id));

    const [client] = await dbHandle.db
      .insert(schema.clients)
      .values({
        organizationId: bizOwner.organization.id,
        name: 'Zero Fee Client',
        email: 'zerofee@client.test',
        statementToken: 'stmt_zero_fee_1234567890',
      })
      .returning();

    const [inv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: bizOwner.organization.id,
        createdByUserId: bizOwner.user.id,
        clientId: client.id,
        invoiceNumber: 'INV-ZERO-FEE',
        publicToken: 'tok_zero_fee_123456789',
        status: 'Sent',
        sentAt: new Date(),
        issueDate: '2026-12-24',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Zero Fee Client', email: 'zerofee@client.test', address: '' },
        grandTotalMu: 20000,
        balanceDueMu: 20000,
      })
      .returning();

    const bizAdmin: OrgContext = { ...bizOwner, role: 'admin' };
    const bizAccountant: OrgContext = { ...bizOwner, role: 'accountant' };
    const bizApprover: OrgContext = { ...bizOwner, role: 'approver' };
    const bizMember: OrgContext = { ...bizOwner, role: 'member' };
    const bizViewer: OrgContext = { ...bizOwner, role: 'viewer' };

    for (const allowed of [bizOwner, bizAdmin]) {
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(allowed);
      expect(
        (await CONNECT_GET(new Request('http://localhost:3000/api/v1/payments/connect'))).status
      ).toBe(200);
    }
    for (const denied of [bizAccountant, bizApprover, bizMember, bizViewer]) {
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(denied);
      expect(
        (await CONNECT_GET(new Request('http://localhost:3000/api/v1/payments/connect'))).status
      ).toBe(403);
    }
    for (const denied of [bizAdmin, bizAccountant, bizApprover, bizMember, bizViewer]) {
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(denied);
      expect(
        (
          await CONNECT_POST(
            jsonReq('http://localhost:3000/api/v1/payments/connect', 'POST', { action: 'onboard' })
          )
        ).status
      ).toBe(403);
    }

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce({
      ...expiredTrialOrg,
      organization: reloadedExpired,
      effectivePlan: 'free',
    });
    const expRes = await CONNECT_POST(
      jsonReq('http://localhost:3000/api/v1/payments/connect', 'POST', { action: 'onboard' })
    );
    expect(expRes.status).toBe(403);
    expect((await expRes.json()).error).toBe('plan_required');

    const capturedBodies: string[] = [];
    setStripeFetchForTests(async (_url, init) => {
      capturedBodies.push(typeof init?.body === 'string' ? init.body : '');
      return new Response(
        JSON.stringify({
          id: `cs_0fee_${capturedBodies.length}`,
          url: `https://checkout.stripe.com/c/pay/cs_0fee_${capturedBodies.length}`,
        }),
        { status: 200 }
      );
    });

    const invChk = await PUBLIC_CHECKOUT_POST(
      jsonReq(`http://localhost:3000/api/i/${inv.publicToken}/checkout`, 'POST', {}),
      { params: Promise.resolve({ token: inv.publicToken }) }
    );
    expect(invChk.status).toBe(200);
    expect((await invChk.json()).feePercent).toBe(0);

    const stmtChk = await STATEMENT_CHECKOUT_POST(
      jsonReq(`http://localhost:3000/api/s/${client.statementToken}/checkout`, 'POST', {
        currencyCode: 'USD',
      }),
      { params: Promise.resolve({ token: client.statementToken! }) }
    );
    expect(stmtChk.status).toBe(200);
    expect((await stmtChk.json()).feePercent).toBe(0);
    expect(capturedBodies).toHaveLength(2);
    for (const body of capturedBodies) {
      expect(body).not.toContain('application_fee');
    }
  });

  it('dedupes concurrent dispatchPaymentReceiptEmail (incl. failed-reclaim), falls back to HTML on PDF error, and honors sendReceipt:false', async () => {
    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'rcpt-chal@test.local', plan: 'pro' });
    const [inv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: org.organization.id,
        createdByUserId: org.user.id,
        invoiceNumber: 'INV-RCPT-CHAL',
        publicToken: 'tok_rcpt_chal_12345678',
        status: 'Sent',
        sentAt: new Date(),
        issueDate: '2026-12-24',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Rcpt Client', email: 'rcpt@client.test', address: '' },
        grandTotalMu: 30000,
        balanceDueMu: 30000,
      })
      .returning();

    const emailSpy = vi
      .spyOn(emailMod, 'sendPaymentReceiptEmail')
      .mockResolvedValue({ delivered: true, skipped: false, id: 'rcpt_conc_1' });

    // sendReceipt: false -> no email & no notifications row; idempotent replay with sendReceipt: true -> still no duplicate
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const noRcptRes = await PAYMENTS_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${inv.id}/payments`, 'POST', {
        amount: 100,
        sendReceipt: false,
        idempotencyKey: 'chal-no-rcpt-1',
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(noRcptRes.status).toBe(201);
    const noRcptBody = await noRcptRes.json();
    expect(noRcptBody.receiptSent).toBe(false);
    expect(noRcptBody.payment.receiptSentAt).toBeNull();

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    const replayRes = await PAYMENTS_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${inv.id}/payments`, 'POST', {
        amount: 100,
        sendReceipt: true,
        idempotencyKey: 'chal-no-rcpt-1',
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(replayRes.status).toBe(200);
    expect((await replayRes.json()).replayed).toBe(true);
    expect(emailSpy).not.toHaveBeenCalled();

    // Concurrent 5x Promise.all dispatch for unsent payment -> strictly 1 email sent
    const paymentId = noRcptBody.payment.id as string;
    const concResults = await Promise.all(
      Array.from({ length: 5 }, () =>
        dispatchPaymentReceiptEmail({
          organizationId: org.organization.id,
          invoiceId: inv.id,
          paymentId,
          origin: 'http://localhost:3000',
          db: dbHandle!.db,
        })
      )
    );
    expect(concResults.filter((r) => r.receiptSent)).toHaveLength(1);
    expect(
      concResults.filter((r) => !r.receiptSent && r.receiptSkippedReason === 'already_claimed')
    ).toHaveLength(4);
    expect(emailSpy).toHaveBeenCalledTimes(1);

    // Failed notification reclaim under concurrency + PDF error fallback
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(org);
    emailSpy.mockResolvedValueOnce({ delivered: false, skipped: false, id: null });
    const failPayRes = await PAYMENTS_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${inv.id}/payments`, 'POST', {
        amount: 100,
        sendReceipt: true,
        idempotencyKey: 'chal-fail-retry-1',
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    const failPayId = (await failPayRes.json()).payment.id as string;

    const receiptPdfMod = await import('../pdf/ReceiptDocument');
    vi.spyOn(receiptPdfMod, 'renderPaymentReceiptPdf').mockRejectedValueOnce(
      new Error('Simulated PDF failure')
    );
    emailSpy.mockResolvedValue({ delivered: true, skipped: false, id: 'rcpt_retry_ok' });

    const retryConc = await Promise.all(
      Array.from({ length: 3 }, () =>
        dispatchPaymentReceiptEmail({
          organizationId: org.organization.id,
          invoiceId: inv.id,
          paymentId: failPayId,
          origin: 'http://localhost:3000',
          db: dbHandle!.db,
        })
      )
    );
    expect(retryConc.filter((r) => r.receiptSent)).toHaveLength(1);
    expect(
      retryConc.filter((r) => !r.receiptSent && r.receiptSkippedReason === 'already_claimed')
    ).toHaveLength(2);
    expect(emailSpy.mock.calls.at(-1)?.[0].pdfBuffer).toBeUndefined();
  });

  // REGRESSION 3: dispatchPaymentReceiptEmail sends receipts for unpaid (pending/failed) payments
  it('REGRESSION: dispatchPaymentReceiptEmail skips payments whose status is not succeeded', async () => {
    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'rcpt-unpaid@test.local', plan: 'pro' });
    const [inv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: org.organization.id,
        createdByUserId: org.user.id,
        invoiceNumber: 'INV-RCPT-UNPAID',
        publicToken: 'tok_rcpt_unpaid_123456',
        status: 'Sent',
        sentAt: new Date(),
        issueDate: '2026-12-24',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Unpaid Client', email: 'unpaid@client.test', address: '' },
        grandTotalMu: 20000,
        balanceDueMu: 20000,
      })
      .returning();

    const emailSpy = vi
      .spyOn(emailMod, 'sendPaymentReceiptEmail')
      .mockResolvedValue({ delivered: true, skipped: false, id: 'rcpt_bad' });

    const [pendingPay] = await dbHandle.db
      .insert(schema.payments)
      .values({
        organizationId: org.organization.id,
        direction: 'inbound',
        invoiceId: inv.id,
        provider: 'stripe_connect',
        providerPaymentId: 'pi_pending_no_rcpt',
        idempotencyKey: 'chal-pending-1',
        amountMu: 10000,
        currencyCode: 'USD',
        method: 'ach',
        status: 'pending',
        evidenceType: 'webhook_verified',
      })
      .returning();

    const res = await dispatchPaymentReceiptEmail({
      organizationId: org.organization.id,
      invoiceId: inv.id,
      paymentId: pendingPay.id,
      origin: 'http://localhost:3000',
      db: dbHandle.db,
    });
    expect(res.receiptSent).toBe(false);
    expect(emailSpy).not.toHaveBeenCalled();
  });
});
