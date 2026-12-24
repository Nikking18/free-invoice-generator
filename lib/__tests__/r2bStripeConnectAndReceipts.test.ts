import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as PUBLIC_CHECKOUT_POST } from '../../app/api/i/[token]/checkout/route';
import { POST as PAYMENTS_POST } from '../../app/api/v1/invoices/[id]/payments/route';
import {
  GET as CONNECT_GET,
  POST as CONNECT_POST,
} from '../../app/api/v1/payments/connect/route';
import { POST as STRIPE_CONNECT_WEBHOOK_POST } from '../../app/api/webhooks/stripe-connect/route';
import { StripeConnectProvider } from '../adapters/paymentProvider';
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

function signStripeWebhook(rawBody: string, secret: string, tsSec = Math.floor(Date.now() / 1000)): string {
  const sig = createHmac('sha256', secret).update(`${tsSec}.${rawBody}`, 'utf8').digest('hex');
  return `t=${tsSec},v1=${sig}`;
}

describe('R2b Milestone 4: Migration 0007, Stripe Connect & Auto-Emailed Payment Receipts', () => {
  let dbHandle: TestDbHandle | null = null;
  const origStripeKey = process.env.STRIPE_SECRET_KEY;
  const origStripeWebhook = process.env.STRIPE_WEBHOOK_SECRET;
  const origAppUrl = process.env.NEXT_PUBLIC_APP_URL;

  const TEST_STRIPE_KEY = 'sk_test_mock_connect_12345';
  const TEST_WEBHOOK_SECRET = 'whsec_test_connect_secret_98765';

  beforeEach(() => {
    resetRateLimitStoreForTests();
    setStripeFetchForTests(null);
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_WEBHOOK_SECRET;
    delete process.env.NEXT_PUBLIC_APP_URL;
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

  it('applies migration 0007, rolls back via 0007.down.sql preserving existing data, and re-applies cleanly', async () => {
    dbHandle = await createTestDb();
    const org = await seedWorkspace(dbHandle.db, { email: 'mig0007@test.local', plan: 'pro' });
    const [client] = await dbHandle.db
      .insert(schema.clients)
      .values({
        organizationId: org.organization.id,
        name: 'Keep Client 0007',
        statementToken: 'stmt_keep_0007_abcdefg',
      })
      .returning();

    const [inv1, inv2] = await dbHandle.db
      .insert(schema.invoices)
      .values([
        {
          organizationId: org.organization.id,
          createdByUserId: org.user.id,
          clientId: client.id,
          invoiceNumber: 'INV-0007-A',
          publicToken: 'tok_0007_a_abcdefghij',
          status: 'Sent',
          issueDate: '2026-12-24',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Keep Client 0007', address: '' },
          grandTotalMu: 20000,
          balanceDueMu: 20000,
        },
        {
          organizationId: org.organization.id,
          createdByUserId: org.user.id,
          clientId: client.id,
          invoiceNumber: 'INV-0007-B',
          publicToken: 'tok_0007_b_abcdefghij',
          status: 'Sent',
          issueDate: '2026-12-24',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'Keep Client 0007', address: '' },
          grandTotalMu: 30000,
          balanceDueMu: 30000,
        },
      ])
      .returning();

    // Verify 3-column partial unique index allows same (provider, providerPaymentId) across multiple invoices
    await dbHandle.db.insert(schema.payments).values([
      {
        organizationId: org.organization.id,
        invoiceId: inv1.id,
        provider: 'stripe_connect',
        providerPaymentId: 'pi_shared_stmt_0007',
        idempotencyKey: 'k_stmt_a',
        amountMu: 20000,
        currencyCode: 'USD',
      },
      {
        organizationId: org.organization.id,
        invoiceId: inv2.id,
        provider: 'stripe_connect',
        providerPaymentId: 'pi_shared_stmt_0007',
        idempotencyKey: 'k_stmt_b',
        amountMu: 30000,
        currencyCode: 'USD',
      },
    ]);

    const downSql = fs.readFileSync(
      path.resolve(process.cwd(), 'drizzle/rollback/0007_r2b_invoice2go_parity.down.sql'),
      'utf8'
    );
    // Clean duplicate providerPaymentId rows before restoring 2-col unique index (simulating pre-0007 data)
    await dbHandle.db.delete(schema.payments).where(eq(schema.payments.invoiceId, inv2.id));
    await dbHandle.client.exec(downSql);

    const droppedTable = await dbHandle.client.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename = 'invoice_attachments'`
    );
    expect(droppedTable.rows).toHaveLength(0);

    const droppedCols = await dbHandle.client.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE column_name IN ('stripe_connect_account_id', 'statement_token', 'estimate_signature_type', 'estimate_signed_ip_hash')`
    );
    expect(droppedCols.rows).toHaveLength(0);

    // Existing client & invoice data preserved cleanly
    const keptInvoices = await dbHandle.client.query<{ invoice_number: string }>(
      `SELECT invoice_number FROM invoices WHERE client_id = $1 ORDER BY invoice_number`,
      [client.id]
    );
    expect(keptInvoices.rows.map((r) => r.invoice_number)).toEqual(['INV-0007-A', 'INV-0007-B']);

    // Re-apply 0007 up cleanly
    const upSql = fs.readFileSync(
      path.resolve(process.cwd(), 'drizzle/0007_r2b_invoice2go_parity.sql'),
      'utf8'
    );
    for (const stmt of upSql.split('--> statement-breakpoint')) {
      const trimmed = stmt.trim();
      if (trimmed) await dbHandle.client.exec(trimmed);
    }

    const restoredTable = await dbHandle.client.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename = 'invoice_attachments'`
    );
    expect(restoredTable.rows).toHaveLength(1);
  });

  it('fails closed with 503 billing_unavailable when StripeConnectProvider is unconfigured', async () => {
    const provider = new StripeConnectProvider();
    expect(provider.isConfigured()).toBe(false);

    await expect(
      provider.createCheckoutSession({
        invoiceId: 'inv_1',
        invoiceNumber: 'INV-1',
        amountMu: 5000,
        currencyCode: 'USD',
        connectedAccountId: 'acct_123',
        successUrl: 'https://www.freeinvoice.live/i/tok?pay=success',
        cancelUrl: 'https://www.freeinvoice.live/i/tok?pay=cancel',
      })
    ).rejects.toMatchObject({ status: 503, code: 'billing_unavailable' });

    await expect(provider.fetchPaymentStatus('pi_123')).rejects.toMatchObject({
      status: 503,
      code: 'billing_unavailable',
    });
  });

  it('enforces RBAC, Pro/Business plan gate, resolveAppOrigin URLs, sync, and disconnect on /api/v1/payments/connect', async () => {
    dbHandle = await createTestDb();
    process.env.STRIPE_SECRET_KEY = TEST_STRIPE_KEY;
    process.env.STRIPE_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
    process.env.NEXT_PUBLIC_APP_URL = 'https://app.freeinvoice.test';

    const freeOwner = await seedWorkspace(dbHandle.db, { email: 'free-conn@test.local', plan: 'free' });
    const proOwner = await seedWorkspace(dbHandle.db, { email: 'pro-conn@test.local', plan: 'pro' });
    const proAdmin: OrgContext = { ...proOwner, role: 'admin' };
    const proMember: OrgContext = { ...proOwner, role: 'member' };

    // GET allows Owner & Admin (profile:write), blocks Member (403)
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(proAdmin);
    const adminGet = await CONNECT_GET(new Request('http://localhost:3000/api/v1/payments/connect'));
    expect(adminGet.status).toBe(200);
    expect(await adminGet.json()).toMatchObject({
      configured: true,
      eligiblePlan: true,
      connected: false,
      accountId: null,
    });

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(proMember);
    expect(
      (await CONNECT_GET(new Request('http://localhost:3000/api/v1/payments/connect'))).status
    ).toBe(403);

    // POST enforces billing:manage (Owner-only -> 403 for Admin & Member)
    for (const denied of [proAdmin, proMember]) {
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(denied);
      const res = await CONNECT_POST(
        jsonReq('http://localhost:3000/api/v1/payments/connect', 'POST', { action: 'onboard' })
      );
      expect(res.status).toBe(403);
    }

    // POST enforces Pro/Business plan gate (403 plan_required on Free)
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(freeOwner);
    const freeRes = await CONNECT_POST(
      jsonReq('http://localhost:3000/api/v1/payments/connect', 'POST', { action: 'onboard' })
    );
    expect(freeRes.status).toBe(403);
    expect((await freeRes.json()).error).toBe('plan_required');

    // Mock Stripe REST for onboard + sync
    const capturedRequests: Array<{ url: string; body: string }> = [];
    setStripeFetchForTests(async (input, init) => {
      const url = String(input);
      const body = typeof init?.body === 'string' ? init.body : '';
      capturedRequests.push({ url, body });

      if (url.endsWith('/v1/accounts')) {
        return new Response(
          JSON.stringify({
            id: 'acct_connect_999',
            charges_enabled: false,
            payouts_enabled: false,
            details_submitted: false,
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/v1/account_links')) {
        return new Response(
          JSON.stringify({ url: 'https://connect.stripe.com/setup/e/acct_connect_999' }),
          { status: 200 }
        );
      }
      if (url.endsWith('/v1/accounts/acct_connect_999')) {
        return new Response(
          JSON.stringify({
            id: 'acct_connect_999',
            charges_enabled: true,
            payouts_enabled: true,
            details_submitted: true,
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ error: { message: 'unexpected' } }), { status: 404 });
    });

    // Onboard uses resolveAppOrigin(req) for refresh_url & return_url (ignores spoofed headers)
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(proOwner);
    const onboardRes = await CONNECT_POST(
      jsonReq(
        'http://localhost:3000/api/v1/payments/connect',
        'POST',
        { action: 'onboard', returnUrl: 'https://evil.example/steal' },
        { 'x-forwarded-host': 'evil.example' }
      )
    );
    expect(onboardRes.status).toBe(200);
    const onboardBody = await onboardRes.json();
    expect(onboardBody.accountId).toBe('acct_connect_999');
    expect(onboardBody.onboardingUrl).toBe('https://connect.stripe.com/setup/e/acct_connect_999');

    const linkCall = capturedRequests.find((r) => r.url.endsWith('/v1/account_links'));
    expect(linkCall).toBeTruthy();
    const linkParams = new URLSearchParams(linkCall!.body);
    expect(linkParams.get('refresh_url')).toBe(
      'https://app.freeinvoice.test/builder?tab=settings&connect=refresh'
    );
    expect(linkParams.get('return_url')).toBe(
      'https://app.freeinvoice.test/builder?tab=settings&connect=return'
    );

    // Sync updates org flags
    const [reloadedOrg] = await dbHandle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, proOwner.organization.id));

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce({
      ...proOwner,
      organization: reloadedOrg,
    });
    const syncRes = await CONNECT_POST(
      jsonReq('http://localhost:3000/api/v1/payments/connect', 'POST', { action: 'sync' })
    );
    expect(syncRes.status).toBe(200);
    expect(await syncRes.json()).toMatchObject({
      connected: true,
      accountId: 'acct_connect_999',
      chargesEnabled: true,
      payoutsEnabled: true,
      detailsSubmitted: true,
    });

    // Disconnect clears account & flags
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce({
      ...proOwner,
      organization: { ...reloadedOrg, stripeConnectChargesEnabled: true },
    });
    const discRes = await CONNECT_POST(
      jsonReq('http://localhost:3000/api/v1/payments/connect', 'POST', { action: 'disconnect' })
    );
    expect(discRes.status).toBe(200);
    expect(await discRes.json()).toMatchObject({
      connected: false,
      accountId: null,
      chargesEnabled: false,
    });
  });

  it('creates 0%-fee Direct Charge checkout sessions (USD card+ACH vs non-USD card) and coexists with byo_link', async () => {
    dbHandle = await createTestDb();
    process.env.STRIPE_SECRET_KEY = TEST_STRIPE_KEY;
    process.env.STRIPE_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;

    const org = await seedWorkspace(dbHandle.db, { email: 'chk@test.local', plan: 'pro' });
    await dbHandle.db
      .update(schema.organization)
      .set({
        stripeConnectAccountId: 'acct_seller_usd',
        stripeConnectChargesEnabled: true,
        stripeConnectPayoutsEnabled: true,
        stripeConnectDetailsSubmitted: true,
      })
      .where(eq(schema.organization.id, org.organization.id));

    const [usdInv, eurInv] = await dbHandle.db
      .insert(schema.invoices)
      .values([
        {
          organizationId: org.organization.id,
          createdByUserId: org.user.id,
          invoiceNumber: 'INV-CHK-USD',
          publicToken: 'tok_chk_usd_abcdefghij',
          status: 'Sent',
          sentAt: new Date(),
          issueDate: '2026-12-24',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'US Buyer', email: 'us@buyer.test', address: '' },
          grandTotalMu: 15000,
          depositRequiredMu: 5000,
          amountPaidMu: 0,
          balanceDueMu: 15000,
          paymentLink: 'https://paypal.me/seller/150',
        },
        {
          organizationId: org.organization.id,
          createdByUserId: org.user.id,
          invoiceNumber: 'INV-CHK-EUR',
          publicToken: 'tok_chk_eur_abcdefghij',
          status: 'Sent',
          sentAt: new Date(),
          issueDate: '2026-12-24',
          currencyCode: 'EUR',
          currencySymbol: '€',
          clientSnapshot: { name: 'EU Buyer', email: 'eu@buyer.test', address: '' },
          grandTotalMu: 20000,
          amountPaidMu: 0,
          balanceDueMu: 20000,
        },
      ])
      .returning();

    const stripeCalls: Array<{ headers: Record<string, string>; body: string }> = [];
    setStripeFetchForTests(async (_input, init) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const body = typeof init?.body === 'string' ? init.body : '';
      stripeCalls.push({ headers, body });
      return new Response(
        JSON.stringify({
          id: `cs_test_${stripeCalls.length}`,
          url: `https://checkout.stripe.com/c/pay/cs_test_${stripeCalls.length}`,
        }),
        { status: 200 }
      );
    });

    // 1. USD full checkout -> card + us_bank_account, Stripe-Account header, ZERO application_fee_amount
    const usdRes = await PUBLIC_CHECKOUT_POST(
      jsonReq(`http://localhost:3000/api/i/${usdInv.publicToken}/checkout`, 'POST', {}),
      { params: Promise.resolve({ token: usdInv.publicToken }) }
    );
    expect(usdRes.status).toBe(200);
    const usdJson = await usdRes.json();
    expect(usdJson).toMatchObject({
      provider: 'stripe_connect',
      feePercent: 0,
      sessionId: 'cs_test_1',
    });
    expect(stripeCalls[0].headers['Stripe-Account']).toBe('acct_seller_usd');
    const usdParams = new URLSearchParams(stripeCalls[0].body);
    expect(usdParams.get('payment_method_types[0]')).toBe('card');
    expect(usdParams.get('payment_method_types[1]')).toBe('us_bank_account');
    expect(usdParams.get('line_items[0][price_data][unit_amount]')).toBe('15000');
    expect(stripeCalls[0].body).not.toContain('application_fee_amount');

    // 2. Deposit-only checkout ($50 of $150)
    const depRes = await PUBLIC_CHECKOUT_POST(
      jsonReq(`http://localhost:3000/api/i/${usdInv.publicToken}/checkout`, 'POST', {
        payDeposit: true,
      }),
      { params: Promise.resolve({ token: usdInv.publicToken }) }
    );
    expect(depRes.status).toBe(200);
    const depParams = new URLSearchParams(stripeCalls[1].body);
    expect(depParams.get('line_items[0][price_data][unit_amount]')).toBe('5000');

    // 3. Non-USD (EUR) -> ['card'] only
    const eurRes = await PUBLIC_CHECKOUT_POST(
      jsonReq(`http://localhost:3000/api/i/${eurInv.publicToken}/checkout`, 'POST', {}),
      { params: Promise.resolve({ token: eurInv.publicToken }) }
    );
    expect(eurRes.status).toBe(200);
    const eurParams = new URLSearchParams(stripeCalls[2].body);
    expect(eurParams.get('payment_method_types[0]')).toBe('card');
    expect(eurParams.get('payment_method_types[1]')).toBeNull();
    expect(stripeCalls[2].body).not.toContain('application_fee_amount');

    // 4. BYO link coexistence on same invoice
    const byoRes = await PUBLIC_CHECKOUT_POST(
      jsonReq(`http://localhost:3000/api/i/${usdInv.publicToken}/checkout`, 'POST', {
        provider: 'byo_link',
      }),
      { params: Promise.resolve({ token: usdInv.publicToken }) }
    );
    expect(byoRes.status).toBe(200);
    expect(await byoRes.json()).toEqual({
      provider: 'byo_link',
      url: 'https://paypal.me/seller/150',
      sessionId: null,
      feePercent: 0,
    });
  });

  it('verifies Stripe Connect webhooks: HMAC, replay/stale, account mismatch, async ACH, multi-invoice sorted-UUID & overpayment, refunds, account.updated, and auto-receipts', async () => {
    dbHandle = await createTestDb();
    process.env.STRIPE_SECRET_KEY = TEST_STRIPE_KEY;
    process.env.STRIPE_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;

    const org = await seedWorkspace(dbHandle.db, { email: 'wh@test.local', plan: 'pro' });
    await dbHandle.db
      .update(schema.organization)
      .set({
        stripeConnectAccountId: 'acct_wh_1',
        stripeConnectChargesEnabled: false,
      })
      .where(eq(schema.organization.id, org.organization.id));

    const [invA, invB] = await dbHandle.db
      .insert(schema.invoices)
      .values([
        {
          organizationId: org.organization.id,
          createdByUserId: org.user.id,
          invoiceNumber: 'INV-WH-A',
          publicToken: 'tok_wh_a_abcdefghijkl',
          status: 'Sent',
          sentAt: new Date(),
          issueDate: '2026-12-24',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'WH Client', email: 'client@wh.test', address: '' },
          grandTotalMu: 10000,
          balanceDueMu: 10000,
        },
        {
          organizationId: org.organization.id,
          createdByUserId: org.user.id,
          invoiceNumber: 'INV-WH-B',
          publicToken: 'tok_wh_b_abcdefghijkl',
          status: 'Sent',
          sentAt: new Date(),
          issueDate: '2026-12-24',
          currencyCode: 'USD',
          currencySymbol: '$',
          clientSnapshot: { name: 'WH Client', email: 'client@wh.test', address: '' },
          grandTotalMu: 15000,
          balanceDueMu: 15000,
        },
      ])
      .returning();

    const receiptSpy = vi
      .spyOn(emailMod, 'sendPaymentReceiptEmail')
      .mockResolvedValue({ delivered: true, skipped: false, id: 'rcpt_wh_1' });

    const postWebhook = (payload: unknown, sigOverride?: string) => {
      const raw = JSON.stringify(payload);
      const sig = sigOverride ?? signStripeWebhook(raw, TEST_WEBHOOK_SECRET);
      return STRIPE_CONNECT_WEBHOOK_POST(
        new Request('http://localhost:3000/api/webhooks/stripe-connect', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(sig ? { 'stripe-signature': sig } : {}),
          },
          body: raw,
        })
      );
    };

    // 1. Invalid & stale signatures return 400
    expect((await postWebhook({ id: 'evt_bad' }, 't=123,v1=deadbeef')).status).toBe(400);
    const staleRaw = JSON.stringify({ id: 'evt_stale', type: 'account.updated', data: { object: {} } });
    const staleSig = signStripeWebhook(staleRaw, TEST_WEBHOOK_SECRET, Math.floor(Date.now() / 1000) - 600);
    expect((await postWebhook(JSON.parse(staleRaw), staleSig)).status).toBe(400);

    // 2. account.updated syncs org capabilities
    const acctRes = await postWebhook({
      id: 'evt_acct_1',
      type: 'account.updated',
      account: 'acct_wh_1',
      data: {
        object: {
          id: 'acct_wh_1',
          charges_enabled: true,
          payouts_enabled: true,
          details_submitted: true,
        },
      },
    });
    expect(acctRes.status).toBe(200);
    const [orgAfterAcct] = await dbHandle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, org.organization.id));
    expect(orgAfterAcct.stripeConnectChargesEnabled).toBe(true);
    expect(orgAfterAcct.stripeConnectPayoutsEnabled).toBe(true);

    // 3. event.account mismatch rejected with 400
    const mismatchRes = await postWebhook({
      id: 'evt_mismatch',
      type: 'checkout.session.completed',
      account: 'acct_wrong_other_org',
      data: {
        object: {
          id: 'cs_mismatch',
          payment_status: 'paid',
          amount_total: 10000,
          currency: 'usd',
          metadata: { organizationId: org.organization.id, invoiceId: invA.id },
        },
      },
    });
    expect(mismatchRes.status).toBe(400);

    // 4. Async ACH checkout.session.completed (payment_status: 'unpaid') -> logs payment.async_pending, does NOT settle or send receipt
    const achPendingRes = await postWebhook({
      id: 'evt_ach_pending',
      type: 'checkout.session.completed',
      account: 'acct_wh_1',
      data: {
        object: {
          id: 'cs_ach_1',
          payment_intent: 'pi_ach_1',
          payment_status: 'unpaid',
          payment_method_types: ['us_bank_account'],
          amount_total: 10000,
          currency: 'usd',
          metadata: { organizationId: org.organization.id, invoiceId: invA.id },
        },
      },
    });
    expect(achPendingRes.status).toBe(200);
    expect(await achPendingRes.json()).toMatchObject({ received: true, pending: true });
    expect(receiptSpy).not.toHaveBeenCalled();

    const [invAAfterPending] = await dbHandle.db
      .select()
      .from(schema.invoices)
      .where(eq(schema.invoices.id, invA.id));
    expect(invAAfterPending.status).toBe('Sent');
    expect(invAAfterPending.balanceDueMu).toBe(10000);

    // 5. Async ACH failure logs without settling
    const achFailRes = await postWebhook({
      id: 'evt_ach_fail',
      type: 'checkout.session.async_payment_failed',
      account: 'acct_wh_1',
      data: {
        object: {
          id: 'cs_ach_1',
          payment_intent: 'pi_ach_1',
          amount_total: 10000,
          currency: 'usd',
          metadata: { organizationId: org.organization.id, invoiceId: invA.id },
        },
      },
    });
    expect(achFailRes.status).toBe(200);
    expect(receiptSpy).not.toHaveBeenCalled();

    // 6. Multi-invoice sorted-UUID settlement with overpayment remainder (10000 + 15000 = 25000 due, 27500 paid -> 2500 unallocated)
    const sortedIds = [invA.id, invB.id].sort();
    const multiPayload = {
      id: 'evt_multi_paid',
      type: 'checkout.session.async_payment_succeeded',
      account: 'acct_wh_1',
      data: {
        object: {
          id: 'cs_multi_1',
          payment_intent: 'pi_multi_1',
          payment_status: 'paid',
          amount_total: 27500,
          currency: 'usd',
          metadata: {
            organizationId: org.organization.id,
            invoiceId: sortedIds[0],
            invoiceIdsCsv: `${sortedIds[1]},${sortedIds[0]}`,
          },
        },
      },
    };
    const multiRes = await postWebhook(multiPayload);
    expect(multiRes.status).toBe(200);
    expect(await multiRes.json()).toMatchObject({ received: true, settledCount: 2 });

    // Duplicate event replay idempotently ignored
    const dupRes = await postWebhook(multiPayload);
    expect(dupRes.status).toBe(200);
    expect(await dupRes.json()).toMatchObject({ received: true, duplicate: true });

    // Both invoices settled to Paid, 2 receipt emails with PDF attachments dispatched
    const [invAAfter] = await dbHandle.db.select().from(schema.invoices).where(eq(schema.invoices.id, invA.id));
    const [invBAfter] = await dbHandle.db.select().from(schema.invoices).where(eq(schema.invoices.id, invB.id));
    expect(invAAfter.status).toBe('Paid');
    expect(invAAfter.balanceDueMu).toBe(0);
    expect(invBAfter.status).toBe('Paid');
    expect(invBAfter.balanceDueMu).toBe(0);

    expect(receiptSpy).toHaveBeenCalledTimes(2);
    for (const call of receiptSpy.mock.calls) {
      expect(call[0].pdfFilename).toMatch(/^Receipt-INV-WH-[AB]\.pdf$/);
      expect(call[0].pdfBuffer?.subarray(0, 5).toString()).toBe('%PDF-');
    }

    // Overpayment remainder audit log + async_pending + async_failed logged
    const audits = await dbHandle.db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.organizationId, org.organization.id));
    const actions = audits.map((a) => a.action);
    expect(actions).toContain('payment.async_pending');
    expect(actions).toContain('payment.async_failed');
    expect(actions).toContain('payment.overpayment_unallocated');

    // 7. charge.refunded updates refundedMu & reopens invoice balance
    const refundRes = await postWebhook({
      id: 'evt_refund_1',
      type: 'charge.refunded',
      account: 'acct_wh_1',
      data: {
        object: {
          id: 'ch_1',
          payment_intent: 'pi_multi_1',
          amount: 27500,
          amount_refunded: 25000,
          currency: 'usd',
          metadata: { organizationId: org.organization.id },
        },
      },
    });
    expect(refundRes.status).toBe(200);
    const [invAAfterRefund] = await dbHandle.db
      .select()
      .from(schema.invoices)
      .where(eq(schema.invoices.id, invA.id));
    expect(invAAfterRefund.balanceDueMu).toBe(10000);
    expect(invAAfterRefund.status).not.toBe('Paid');
  });

  it('triggers auto-emailed receipts on manual payments, falls back gracefully to HTML when PDF fails, dedupes via notifications, and preserves receiptSkippedReason', async () => {
    dbHandle = await createTestDb();
    const proOrg = await seedWorkspace(dbHandle.db, { email: 'rcpt-pro@test.local', plan: 'pro' });
    const freeOrg = await seedWorkspace(dbHandle.db, { email: 'rcpt-free@test.local', plan: 'free' });

    const [proInv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: proOrg.organization.id,
        createdByUserId: proOrg.user.id,
        invoiceNumber: 'INV-RCPT-1',
        publicToken: 'tok_rcpt_1_abcdefghij',
        status: 'Sent',
        sentAt: new Date(),
        issueDate: '2026-12-24',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Receipt Client', email: 'rcpt@client.test', address: '' },
        grandTotalMu: 40000,
        balanceDueMu: 40000,
      })
      .returning();

    const [freeInv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: freeOrg.organization.id,
        createdByUserId: freeOrg.user.id,
        invoiceNumber: 'INV-RCPT-FREE',
        publicToken: 'tok_rcpt_free_abcdefgh',
        status: 'Sent',
        sentAt: new Date(),
        issueDate: '2026-12-24',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Free Client', email: 'free@client.test', address: '' },
        grandTotalMu: 10000,
        balanceDueMu: 10000,
      })
      .returning();

    // Free plan preserves receiptSkippedReason = 'plan_required'
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(freeOrg);
    const freePay = await (
      await PAYMENTS_POST(
        jsonReq(`http://localhost:3000/api/v1/invoices/${freeInv.id}/payments`, 'POST', {
          amount: 50,
          idempotencyKey: 'rcpt-free-1',
        }),
        { params: Promise.resolve({ id: freeInv.id }) }
      )
    ).json();
    expect(freePay.receiptSent).toBe(false);
    expect(freePay.receiptSkippedReason).toBe('plan_required');

    // Mock Receipt PDF failure -> falls back cleanly to HTML-only receipt!
    const receiptPdfMod = await import('../pdf/ReceiptDocument');
    vi.spyOn(receiptPdfMod, 'renderPaymentReceiptPdf').mockRejectedValueOnce(
      new Error('Simulated font failure')
    );
    const emailSpy = vi
      .spyOn(emailMod, 'sendPaymentReceiptEmail')
      .mockResolvedValue({ delivered: true, skipped: false, id: 'rcpt_html_fallback' });

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(proOrg);
    const payRes = await PAYMENTS_POST(
      jsonReq(`http://localhost:3000/api/v1/invoices/${proInv.id}/payments`, 'POST', {
        amount: 200,
        idempotencyKey: 'rcpt-fallback-1',
      }),
      { params: Promise.resolve({ id: proInv.id }) }
    );
    expect(payRes.status).toBe(201);
    const payBody = await payRes.json();
    expect(payBody.receiptSent).toBe(true);
    expect(payBody.receiptSkippedReason).toBeNull();
    expect(emailSpy).toHaveBeenCalledTimes(1);
    expect(emailSpy.mock.calls[0][0].pdfBuffer).toBeUndefined();

    // Atomic notifications dedupe (`pay_receipt:<paymentId>`) blocks double-send even if receiptSentAt were cleared
    const paymentId = payBody.payment.id as string;
    const [notif] = await dbHandle.db
      .select()
      .from(schema.notifications)
      .where(eq(schema.notifications.dedupeKey, `pay_receipt:${paymentId}`));
    expect(notif).toBeTruthy();
    expect(notif.status).toBe('sent');

    await dbHandle.db
      .update(schema.payments)
      .set({ receiptSentAt: null })
      .where(eq(schema.payments.id, paymentId));

    const replayDispatch = await dispatchPaymentReceiptEmail({
      organizationId: proOrg.organization.id,
      invoiceId: proInv.id,
      paymentId,
      origin: 'http://localhost:3000',
      db: dbHandle.db,
    });
    expect(replayDispatch.receiptSent).toBe(false);
    expect(replayDispatch.receiptSkippedReason).toBe('already_claimed');
    expect(emailSpy).toHaveBeenCalledTimes(1);
  });
});
