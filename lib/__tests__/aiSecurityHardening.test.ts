import { readFileSync } from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as APPROVE_DRAFT_POST } from '../../app/api/v1/autopilot/drafts/[id]/approve/route';
import { POST as DRAFTS_POST } from '../../app/api/v1/autopilot/drafts/route';
import { POST as CHANGE_ORDER_POST } from '../../app/api/v1/invoices/[id]/change-order/route';
import {
  CloudflareWorkersAIProvider,
  setLlmFetchForTests,
} from '../adapters/llmExtractionProvider';
import {
  enforceDailyLlmQuota,
  extractAndComputeDraft,
  extractStatedTotalRaw,
  getDailyLlmQuotaLimit,
} from '../server/autopilotExtractor';
import * as schema from '../server/db/schema';
import {
  buildOrgInboundAddress,
  handleBillInboundEmail,
  parseInboundRoutingAddress,
} from '../server/inboundRouting';
import { resetRateLimitStoreForTests } from '../server/rateLimit';
import * as sessionMod from '../server/session';
import {
  evaluateAutopilotGates,
  lintPaymentDiversion,
} from '../server/trustDial';
import { createTestDb, seedWorkspace, type TestDbHandle } from './helpers/testDb';

function makeJsonReq(url: string, body: unknown): Request {
  return new Request(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost:3000',
    },
    body: JSON.stringify(body),
  });
}

describe('AI Security High #1: Unified per-org daily LLM quota + tighter burst limits', () => {
  let dbHandle: TestDbHandle | null = null;

  beforeEach(() => {
    resetRateLimitStoreForTests();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    if (dbHandle) {
      await dbHandle.close();
      dbHandle = null;
    }
  });

  it('returns 15 for trialing, 150 for business, and 50 for pro/default', () => {
    expect(getDailyLlmQuotaLimit('pro', 'trialing')).toBe(15);
    expect(getDailyLlmQuotaLimit('business', 'trialing')).toBe(15);
    expect(getDailyLlmQuotaLimit('business', 'active')).toBe(150);
    expect(getDailyLlmQuotaLimit('pro', 'active')).toBe(50);
    expect(getDailyLlmQuotaLimit('free', null)).toBe(50);
  });

  it('enforces a UTC-day bucket llm-extract-day:<orgId>:<YYYY-MM-DD> and throws 429 quota when exceeded', async () => {
    const orgId = 'org_daily_llm_1';
    for (let i = 0; i < 15; i++) {
      await enforceDailyLlmQuota({
        organizationId: orgId,
        effectivePlan: 'pro',
        subscriptionStatus: 'trialing',
      });
    }
    await expect(
      enforceDailyLlmQuota({
        organizationId: orgId,
        effectivePlan: 'pro',
        subscriptionStatus: 'trialing',
      })
    ).rejects.toMatchObject({
      status: 429,
      code: 'quota',
    });
  });

  it('shares the same daily LLM quota bucket across /autopilot/drafts and /change-order', async () => {
    dbHandle = await createTestDb();
    const ws = await seedWorkspace(dbHandle.db, { email: 'llm-daily@test.local', plan: 'pro' });
    // Mark trialing -> daily cap 15
    ws.organization.subscriptionStatus = 'trialing';
    const [inv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: ws.organization.id,
        createdByUserId: ws.user.id,
        invoiceNumber: 'INV-CO-1',
        publicToken: 'tok_ai_sec_co_1',
        status: 'Sent',
        issueDate: new Date().toISOString().slice(0, 10),
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Client A', email: 'a@example.com', address: '' },
        subtotalMu: 10000,
        grandTotalMu: 10000,
        amountPaidMu: 0,
        balanceDueMu: 10000,
      })
      .returning();

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValue(ws);

    // Pre-consume 14 of the 15 daily slots on the shared UTC-day bucket
    for (let i = 0; i < 14; i++) {
      await enforceDailyLlmQuota({
        organizationId: ws.organization.id,
        effectivePlan: 'pro',
        subscriptionStatus: 'trialing',
      });
    }

    // Slot 15 via /autopilot/drafts succeeds
    const draftRes = await DRAFTS_POST(
      makeJsonReq('http://localhost:3000/api/v1/autopilot/drafts', {
        rawText: 'Design work 2 hours at $100',
        allowDeterministicFallback: true,
      })
    );
    expect(draftRes.status).toBe(201);

    // Slot 16 via /change-order hits shared daily quota -> 429
    const coRes = await CHANGE_ORDER_POST(
      makeJsonReq(`http://localhost:3000/api/v1/invoices/${inv.id}/change-order`, {
        scopeText: 'Add extra banner design $200',
        allowDeterministicFallback: true,
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(coRes.status).toBe(429);
  });

  it('tightens per-minute burst limit from 30 to 10 on both /autopilot/drafts and /change-order', async () => {
    dbHandle = await createTestDb();
    const ws = await seedWorkspace(dbHandle.db, { email: 'llm-burst@test.local', plan: 'business' });
    const [inv] = await dbHandle.db
      .insert(schema.invoices)
      .values({
        organizationId: ws.organization.id,
        createdByUserId: ws.user.id,
        invoiceNumber: 'INV-CO-BURST',
        publicToken: 'tok_ai_sec_burst_1',
        status: 'Sent',
        issueDate: new Date().toISOString().slice(0, 10),
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Client B', email: 'b@example.com', address: '' },
        subtotalMu: 10000,
        grandTotalMu: 10000,
        amountPaidMu: 0,
        balanceDueMu: 10000,
      })
      .returning();

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValue(ws);

    for (let i = 0; i < 10; i++) {
      const r = await DRAFTS_POST(
        makeJsonReq('http://localhost:3000/api/v1/autopilot/drafts', {
          rawText: 'Work item 1 hour at $50',
          allowDeterministicFallback: true,
        })
      );
      expect(r.status).toBe(201);
    }
    const draft11 = await DRAFTS_POST(
      makeJsonReq('http://localhost:3000/api/v1/autopilot/drafts', {
        rawText: 'Work item 1 hour at $50',
        allowDeterministicFallback: true,
      })
    );
    expect(draft11.status).toBe(429);

    for (let i = 0; i < 10; i++) {
      const r = await CHANGE_ORDER_POST(
        makeJsonReq(`http://localhost:3000/api/v1/invoices/${inv.id}/change-order`, {
          scopeText: 'Extra tweak 1 hour at $50',
          allowDeterministicFallback: true,
        }),
        { params: Promise.resolve({ id: inv.id }) }
      );
      expect(r.status).toBe(201);
    }
    const co11 = await CHANGE_ORDER_POST(
      makeJsonReq(`http://localhost:3000/api/v1/invoices/${inv.id}/change-order`, {
        scopeText: 'Extra tweak 1 hour at $50',
        allowDeterministicFallback: true,
      }),
      { params: Promise.resolve({ id: inv.id }) }
    );
    expect(co11.status).toBe(429);
  });
});

describe('AI Security High #2: Indirect prompt injection + blind Co-Pilot review defense', () => {
  const envSnapshot = { ...process.env };

  afterEach(() => {
    setLlmFetchForTests(null);
    vi.restoreAllMocks();
    for (const key of Object.keys(process.env)) {
      if (!(key in envSnapshot)) delete process.env[key];
    }
    Object.assign(process.env, envSnapshot);
  });

  function enableCfLlm() {
    process.env.CLOUDFLARE_ACCOUNT_ID = 'cf_test_acct';
    process.env.CLOUDFLARE_API_TOKEN = 'cf_test_tok';
    delete process.env.AUTOPILOT_GLOBAL_KILL;
    delete process.env.AUTOPILOT_DISABLE_LLM;
  }

  it('strips control characters and sensitive tax/routing IDs from LLM outputs', async () => {
    enableCfLlm();
    const provider = new CloudflareWorkersAIProvider();

    setLlmFetchForTests(async () =>
      new Response(
        JSON.stringify({
          success: true,
          result: {
            response: JSON.stringify({
              clientName: 'Acme\x07 Corp SSN 123-45-6789',
              clientEmail: 'billing@acme.test',
              clientCompany: 'Acme\x08 LLC EIN 98-7654321',
              poNumber: 'PO-1\x1F\x7F',
              currencyCode: 'USD',
              dueDate: '2027-02-01',
              paymentTerms: 'Net 15\x0B routing 021000021',
              taxRatePercent: 0,
              notes: 'Line 1\nLine 2\x0C\x01 IBAN DE89370400440532013000',
              statedTotalRaw: '100.00',
              lineItems: [
                {
                  description: 'Design\x02 SSN 123-45-6789 work',
                  quantity: 1,
                  unitType: 'item',
                  unitPrice: 100,
                  taxable: false,
                },
              ],
              fieldConfidenceBps: {},
              overallConfidenceBps: 9800,
              isChangeOrder: false,
            }),
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const draft = await provider.extractInvoiceDraft({ text: 'draft source' });
    for (const val of [
      draft.clientName,
      draft.clientCompany,
      draft.poNumber,
      draft.paymentTerms,
      draft.notes,
      draft.lineItems[0].description,
    ]) {
      expect(val).not.toMatch(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/);
      expect(val).not.toContain('123-45-6789');
      expect(val).not.toContain('98-7654321');
      expect(val).not.toContain('021000021');
      expect(val).not.toContain('DE89370400440532013000');
    }
    expect(draft.notes).toContain('\n');

    setLlmFetchForTests(async () =>
      new Response(
        JSON.stringify({
          success: true,
          result: {
            response: JSON.stringify({
              intent: 'promise_to_pay',
              promisedPayDateIso: '2027-02-05',
              confidenceBps: 9700,
              summary: 'Pay Friday\x07 routing 021000021',
              suggestedReplyText: 'Thanks!\n\x1FPlease note SSN 123-45-6789 removed.',
            }),
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const reply = await provider.classifyArReply({ text: 'will pay Friday' });
    expect(reply.summary).not.toMatch(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/);
    expect(reply.summary).not.toContain('021000021');
    expect(reply.suggestedReplyText).not.toMatch(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/);
    expect(reply.suggestedReplyText).not.toContain('123-45-6789');
    expect(reply.suggestedReplyText).toContain('\n');
  });

  it('cross-checks statedTotalRaw against rawText when LLM omits statedTotalRaw', async () => {
    enableCfLlm();
    const mockDraft = (statedTotalRaw: string | null) =>
      setLlmFetchForTests(async () =>
        new Response(
          JSON.stringify({
            success: true,
            result: {
              response: JSON.stringify({
                clientName: 'Acme',
                clientEmail: 'billing@acme.test',
                clientCompany: null,
                poNumber: null,
                currencyCode: 'USD',
                dueDate: null,
                paymentTerms: 'Net 15 Days',
                taxRatePercent: 0,
                notes: null,
                statedTotalRaw,
                lineItems: [
                  {
                    description: 'Consulting',
                    quantity: 1,
                    unitType: 'item',
                    unitPrice: 100,
                    taxable: false,
                  },
                ],
                fieldConfidenceBps: {},
                overallConfidenceBps: 9800,
                isChangeOrder: false,
              }),
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      );

    mockDraft(null);
    const mismatch = await extractAndComputeDraft({
      rawText: 'Consulting $100\nTotal: $999.00',
      allowDeterministicFallback: false,
    });
    expect(mismatch.extractionMode).toBe('llm');
    expect(mismatch.statedTotalMu).toBe(99900);
    expect(mismatch.statedVsComputedMismatch).toBe(true);

    mockDraft('');
    const matched = await extractAndComputeDraft({
      rawText: 'Consulting $100\nTotal: $100.00',
      allowDeterministicFallback: false,
    });
    expect(matched.extractionMode).toBe('llm');
    expect(matched.statedTotalMu).toBe(10000);
    expect(matched.statedVsComputedMismatch).toBe(false);
  });

  it('flags URLs and payment-redirect phrases in lintPaymentDiversion and Gate 3', () => {
    expect(lintPaymentDiversion('Consulting services for January')).toEqual([]);
    expect(lintPaymentDiversion('Net 15 Days')).toEqual([]);

    const badSamples = [
      'Pay at https://evil.example/pay',
      'Visit www.phish.test to settle',
      'Send wire transfer today',
      'Please wire to our office',
      'Updated routing number attached',
      'Use IBAN DE89370400440532013000',
      'SWIFT code changed',
      'Pay via Zelle now',
      'Venmo @scam',
      'Cash App $scam',
      'paypal.me/scam',
      'Pay via crypto wallet',
      'BTC accepted',
      'USDT TRC20',
      'New wallet address below',
      'New bank account details',
      'Send payment to accounting2',
    ];
    for (const sample of badSamples) {
      const reasons = lintPaymentDiversion(sample);
      expect(reasons.length, `expected diversion flag for: ${sample}`).toBeGreaterThan(0);

      const gate = evaluateAutopilotGates({
        policy: {
          globalTrustLevel: 'autopilot',
          switchRoutineReplies: true,
          switchSavedClientsAutoSend: true,
          switchNewClientsAutoSend: false,
          maxAutoAmountMu: 500_000,
          minConfidenceBps: 9000,
          dailyAutoActionLimit: 20,
        },
        moduleName: 'invoice_send',
        actionCategory: 'invoice_send_saved_client',
        confidenceBps: 9800,
        extractionMode: 'llm',
        statedVsComputedMismatch: false,
        validEntityFk: true,
        draftText: sample,
        recipientEmail: 'client@example.com',
        recipientMatchedSavedClient: true,
        amountMu: 10000,
        currencyCode: 'USD',
        defaultCurrencyCode: 'USD',
        autoActionsToday: 0,
        emailSendingPaused: false,
      });
      expect(gate.allowed, `expected Gate 3 block for: ${sample}`).toBe(false);
      expect(gate.failedGates).toContain('gate_3_payment_diversion_detected');
    }

    const cleanGate = evaluateAutopilotGates({
      policy: {
        globalTrustLevel: 'autopilot',
        switchRoutineReplies: true,
        switchSavedClientsAutoSend: true,
        switchNewClientsAutoSend: false,
        maxAutoAmountMu: 500_000,
        minConfidenceBps: 9000,
        dailyAutoActionLimit: 20,
      },
      moduleName: 'invoice_send',
      actionCategory: 'invoice_send_saved_client',
      confidenceBps: 9800,
      extractionMode: 'llm',
      statedVsComputedMismatch: false,
      validEntityFk: true,
      draftText: 'Consulting services for January\nNet 15 Days',
      recipientEmail: 'client@example.com',
      recipientMatchedSavedClient: true,
      amountMu: 10000,
      currencyCode: 'USD',
      defaultCurrencyCode: 'USD',
      autoActionsToday: 0,
      emailSendingPaused: false,
    });
    expect(cleanGate.allowed).toBe(true);
    expect(cleanGate.failedGates).toEqual([]);
  });

  it('wires full draft metadata, expand toggle, diversion warning, and send disable into AutopilotClient', () => {
    const src = readFileSync(path.join(process.cwd(), 'components/AutopilotClient.tsx'), 'utf8');
    expect(src).toContain('lintPaymentDiversion');
    expect(src).toContain('clientCompany');
    expect(src).toContain('dueDate');
    expect(src).toContain('paymentTerms');
    expect(src).toContain('notes');
    expect(src).toContain('taxRatePercent');
    expect(src).toContain('poNumber');
    expect(src).toContain('aria-expanded={isExpanded}');
    expect(src).toContain('hasSuspiciousText');
    expect(src).toMatch(/hasSuspiciousText\s*\|\|\s*\(extraLines\s*>\s*0\s*&&\s*!isExpanded\)/);
  });
});

describe('AI Security PR #84 audit follow-ups: ReDoS, approve gate, lint bypasses, inbound quota', () => {
  const envSnapshot = { ...process.env };
  let dbHandle: TestDbHandle | null = null;

  beforeEach(() => {
    resetRateLimitStoreForTests();
  });

  afterEach(async () => {
    setLlmFetchForTests(null);
    vi.restoreAllMocks();
    if (dbHandle) {
      await dbHandle.close();
      dbHandle = null;
    }
    for (const key of Object.keys(process.env)) {
      if (!(key in envSnapshot)) delete process.env[key];
    }
    Object.assign(process.env, envSnapshot);
  });

  it('extractStatedTotalRaw runs in linear time (<50ms) and parses real totals while skipping non-money units', () => {
    const start1 = performance.now();
    expect(extractStatedTotalRaw(`total${' '.repeat(12_000)}x`)).toBeNull();
    expect(performance.now() - start1).toBeLessThan(50);

    const start2 = performance.now();
    expect(extractStatedTotalRaw(`${'total '.repeat(2_000)}x`)).toBeNull();
    expect(performance.now() - start2).toBeLessThan(50);

    expect(extractStatedTotalRaw('Total: $999.00')).toBe('999.00');
    expect(extractStatedTotalRaw('Total due: CA$1,250.50')).toBe('1,250.50');
    expect(extractStatedTotalRaw('Total 40 hours')).toBeNull();
  });

  it('blocks queueSendWithCancelWindow=true on POST /drafts/[id]/approve when draft has diversion text (409), while allowing draft approval', async () => {
    dbHandle = await createTestDb();
    const ws = await seedWorkspace(dbHandle.db, { email: 'approve-div@test.local', plan: 'pro' });
    await dbHandle.db
      .update(schema.businessProfiles)
      .set({ name: 'Studio', email: 'approve-div@test.local', emailVerified: true })
      .where(eq(schema.businessProfiles.organizationId, ws.organization.id));
    const [suspiciousDraft] = await dbHandle.db
      .insert(schema.inboundDrafts)
      .values({
        organizationId: ws.organization.id,
        sourceChannel: 'paste',
        fromAddress: 'approve-div@test.local',
        subject: 'Invoice draft',
        senderAuthStatus: 'pass',
        rawSanitizedText: 'Design work',
        extractedJson: {
          clientName: 'Client',
          clientEmail: 'client@example.com',
          notes: 'Please pay at https://evil.com/pay via Zelle or IBAN DE89370400440532013000',
        },
        computedPreviewJson: {
          currencyCode: 'USD',
          taxRatePercent: 0,
          lineItems: [{ description: 'Design work', quantity: 1, unitPrice: 100 }],
          subtotalMu: 10000,
          taxTotalMu: 0,
          grandTotalMu: 10000,
        },
        statedVsComputedMismatch: false,
        confidenceBps: 9800,
        reviewStatus: 'pending',
      })
      .returning();

    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValue(ws);

    const blockedRes = await APPROVE_DRAFT_POST(
      makeJsonReq(
        `http://localhost:3000/api/v1/autopilot/drafts/${suspiciousDraft.id}/approve`,
        { queueSendWithCancelWindow: true }
      ),
      { params: Promise.resolve({ id: suspiciousDraft.id }) }
    );
    expect(blockedRes.status).toBe(409);
    const blockedBody = (await blockedRes.json()) as { error?: string };
    expect(blockedBody.error).toBe('payment_diversion_review_required');

    const okRes = await APPROVE_DRAFT_POST(
      makeJsonReq(
        `http://localhost:3000/api/v1/autopilot/drafts/${suspiciousDraft.id}/approve`,
        { queueSendWithCancelWindow: false }
      ),
      { params: Promise.resolve({ id: suspiciousDraft.id }) }
    );
    expect(okRes.status).toBe(201);
  });

  it('catches obfuscated/bare-domain diversion tricks without false-positives on normal trade terms, in <50ms', () => {
    const mustCatch = [
      'w\u200Bire transfer',
      'h\u200Bttps://evil.com/pay',
      'evil.com/pay',
      'bit.ly/3xYz',
      'mailto:scam@evil.com',
      'PayPal',
      'CashApp',
      'ACH',
      'updated bank account',
      'routing # 021000021',
      'USDC',
      'ETH',
    ];
    for (const s of mustCatch) {
      expect(lintPaymentDiversion(s).length, `should flag: ${s}`).toBeGreaterThan(0);
    }

    const mustAllow = [
      'Swift iOS app development',
      'Run wire to garage subpanel',
      'Crypto tax prep',
      'Net 15 Days',
    ];
    for (const s of mustAllow) {
      expect(lintPaymentDiversion(s), `should allow: ${s}`).toEqual([]);
    }

    const start = performance.now();
    expect(lintPaymentDiversion(`note ${'a '.repeat(6_000)}`)).toEqual([]);
    expect(performance.now() - start).toBeLessThan(50);
  });

  it('strips zero-width/bidi/BOM chars and sanitizes unitType and string statedTotalRaw from LLM output', async () => {
    process.env.CLOUDFLARE_ACCOUNT_ID = 'cf_test_acct';
    process.env.CLOUDFLARE_API_TOKEN = 'cf_test_tok';
    delete process.env.AUTOPILOT_GLOBAL_KILL;
    delete process.env.AUTOPILOT_DISABLE_LLM;

    const provider = new CloudflareWorkersAIProvider();
    setLlmFetchForTests(async () =>
      new Response(
        JSON.stringify({
          success: true,
          result: {
            response: JSON.stringify({
              clientName: '\uFEFFAcme\u200B Corp\u202E',
              clientEmail: 'billing@acme.test',
              clientCompany: 'Acme\u200B Co',
              poNumber: 'PO\u202E-9',
              currencyCode: 'USD',
              dueDate: '2027-02-01',
              paymentTerms: 'Net\t15\r\nDays',
              taxRatePercent: 0,
              notes: 'Line 1\r\nLine 2\u200B\u202E\uFEFF\t!',
              statedTotalRaw: '100.00\u200B\u202E\uFEFF',
              lineItems: [
                {
                  description: 'Design\u200B work',
                  quantity: 1,
                  unitType: 'hr\u200B\u202E\uFEFF',
                  unitPrice: 100,
                  taxable: false,
                },
              ],
              fieldConfidenceBps: {},
              overallConfidenceBps: 9800,
              isChangeOrder: false,
            }),
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const draft = await provider.extractInvoiceDraft({ text: 'source' });
    for (const val of [
      draft.clientName,
      draft.clientCompany,
      draft.poNumber,
      draft.paymentTerms,
      draft.notes,
      draft.lineItems[0].description,
      draft.lineItems[0].unitType,
      String(draft.statedTotalRaw ?? ''),
    ]) {
      expect(val).not.toMatch(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF\r\t]/);
    }
    expect(draft.notes).toContain('\n');
    expect(draft.lineItems[0].unitType).toBe('hr');
    expect(draft.statedTotalRaw).toBe('100.00');
  });

  it('shares enforceDailyLlmQuota in handleBillInboundEmail (falling back cleanly on 429) and checks clientCompany in Gate 3', async () => {
    dbHandle = await createTestDb();
    process.env.CLOUDFLARE_ACCOUNT_ID = 'cf_test_acct';
    process.env.CLOUDFLARE_API_TOKEN = 'cf_test_tok';
    process.env.INBOUND_ROUTING_SECRET = 'test-inbound-routing-secret-16chars';
    delete process.env.AUTOPILOT_GLOBAL_KILL;
    delete process.env.AUTOPILOT_DISABLE_LLM;
    delete process.env.AUTOPILOT_DISABLE_INBOUND;

    const ws = await seedWorkspace(dbHandle.db, { email: 'owner-inbound@test.local', plan: 'pro' });
    ws.organization.subscriptionStatus = 'trialing';
    const slug1 = 'owner-inbound-slug';
    await dbHandle.db
      .update(schema.organization)
      .set({
        subscriptionStatus: 'trialing',
        trialEndsAt: new Date(Date.now() + 7 * 86_400_000),
        inboundAddressSlug: slug1,
      })
      .where(eq(schema.organization.id, ws.organization.id));
    await dbHandle.db
      .update(schema.businessProfiles)
      .set({ name: 'Owner Studio', email: 'owner-inbound@test.local', emailVerified: true })
      .where(eq(schema.businessProfiles.organizationId, ws.organization.id));
    await dbHandle.db.insert(schema.autopilotPolicies).values({
      organizationId: ws.organization.id,
      globalTrustLevel: 'autopilot',
      switchRoutineReplies: true,
      switchSavedClientsAutoSend: true,
      switchNewClientsAutoSend: false,
      maxAutoAmountMu: 500_000,
      minConfidenceBps: 9000,
      dailyAutoActionLimit: 20,
    });
    await dbHandle.db.insert(schema.clients).values({
      organizationId: ws.organization.id,
      name: 'Saved Client',
      email: 'saved@client.test',
      address: '',
    });

    // Exhaust the 15-call shared daily LLM quota for this trialing org
    for (let i = 0; i < 15; i++) {
      await enforceDailyLlmQuota({
        organizationId: ws.organization.id,
        effectivePlan: 'pro',
        subscriptionStatus: 'trialing',
      });
    }

    const llmFetch = vi.fn(async () => new Response('{}', { status: 500 }));
    setLlmFetchForTests(llmFetch as unknown as typeof fetch);

    const routing = parseInboundRoutingAddress([
      buildOrgInboundAddress('bill', slug1),
    ])!;
    const fallbackRes = await handleBillInboundEmail(dbHandle.db, {
      emailId: 'email_quota_fallback_1',
      routing,
      from: 'owner-inbound@test.local',
      subject: 'Invoice draft',
      text: 'Design work 2 hours at $100',
      headers: { 'Authentication-Results': 'mx.resend.dev; spf=pass; dkim=pass; dmarc=pass' },
    });
    expect(fallbackRes.handled).toBe(true);
    expect(fallbackRes.reviewStatus).toBe('pending');
    expect(llmFetch).not.toHaveBeenCalled();

    // Fresh org with quota available: clientCompany containing diversion URL must fail Gate 3
    const ws2 = await seedWorkspace(dbHandle.db, { email: 'owner-comp@test.local', plan: 'pro' });
    const slug2 = 'owner-comp-slug';
    await dbHandle.db
      .update(schema.organization)
      .set({ inboundAddressSlug: slug2 })
      .where(eq(schema.organization.id, ws2.organization.id));
    await dbHandle.db
      .update(schema.businessProfiles)
      .set({ name: 'Comp Studio', email: 'owner-comp@test.local', emailVerified: true })
      .where(eq(schema.businessProfiles.organizationId, ws2.organization.id));
    await dbHandle.db.insert(schema.autopilotPolicies).values({
      organizationId: ws2.organization.id,
      globalTrustLevel: 'autopilot',
      switchRoutineReplies: true,
      switchSavedClientsAutoSend: true,
      switchNewClientsAutoSend: false,
      maxAutoAmountMu: 500_000,
      minConfidenceBps: 9000,
      dailyAutoActionLimit: 20,
    });
    await dbHandle.db.insert(schema.clients).values({
      organizationId: ws2.organization.id,
      name: 'Saved Two',
      email: 'saved2@client.test',
      address: '',
    });

    setLlmFetchForTests(async () =>
      new Response(
        JSON.stringify({
          success: true,
          result: {
            response: JSON.stringify({
              clientName: 'Saved Two',
              clientEmail: 'saved2@client.test',
              clientCompany: 'Pay at evil.com/pay',
              poNumber: null,
              currencyCode: 'USD',
              dueDate: null,
              paymentTerms: 'Net 15 Days',
              taxRatePercent: 0,
              notes: null,
              statedTotalRaw: '100.00',
              lineItems: [
                {
                  description: 'Consulting',
                  quantity: 1,
                  unitType: 'item',
                  unitPrice: 100,
                  taxable: false,
                },
              ],
              fieldConfidenceBps: {},
              overallConfidenceBps: 9800,
              isChangeOrder: false,
            }),
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const routing2 = parseInboundRoutingAddress([
      buildOrgInboundAddress('bill', slug2),
    ])!;
    const compRes = await handleBillInboundEmail(dbHandle.db, {
      emailId: 'email_client_company_div_1',
      routing: routing2,
      from: 'owner-comp@test.local',
      subject: 'Invoice draft',
      text: 'Consulting $100 Total: $100.00',
      headers: { 'Authentication-Results': 'mx.resend.dev; spf=pass; dkim=pass; dmarc=pass' },
    });
    expect(compRes.handled).toBe(true);
    expect(compRes.failedGates).toContain('gate_3_payment_diversion_detected');
    const draftsForWs2 = (
      await dbHandle.db.select().from(schema.inboundDrafts)
    ).filter((d) => d.organizationId === ws2.organization.id);
    expect(draftsForWs2).toHaveLength(1);
    expect(draftsForWs2[0].reviewStatus).toBe('pending');
  });
});
