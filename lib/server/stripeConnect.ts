import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Plan } from '../entitlements';
import { ApiError } from './http';

export type StripeFetchImpl = typeof fetch;

let customFetchForTests: StripeFetchImpl | null = null;

/** Test-only hook to intercept Stripe REST API calls without live network access. */
export function setStripeFetchForTests(fn: StripeFetchImpl | null): void {
  customFetchForTests = fn;
}

function getStripeFetch(): StripeFetchImpl {
  return customFetchForTests ?? fetch;
}

export function isStripeConnectConfigured(): boolean {
  return Boolean(
    process.env.STRIPE_SECRET_KEY?.trim() && process.env.STRIPE_WEBHOOK_SECRET?.trim()
  );
}

export function isStripeConnectPlanEligible(plan: Plan): boolean {
  return plan === 'pro' || plan === 'business';
}

function requireStripeSecretKey(): string {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) {
    throw new ApiError(
      503,
      'billing_unavailable',
      'Stripe Connect is not configured. Use your own payment link or record manual payments.'
    );
  }
  return key;
}

function requireStripeWebhookSecret(): string {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!secret) {
    throw new ApiError(
      503,
      'billing_unavailable',
      'Stripe Connect webhook secret is not configured.'
    );
  }
  return secret;
}

function appendFormValue(params: URLSearchParams, prefix: string, value: unknown): void {
  if (value === undefined || value === null) return;
  if (Array.isArray(value)) {
    value.forEach((item, idx) => {
      appendFormValue(params, `${prefix}[${idx}]`, item);
    });
    return;
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      appendFormValue(params, `${prefix}[${k}]`, v);
    }
    return;
  }
  params.append(prefix, String(value));
}

function encodeFormBody(data: Record<string, unknown>): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(data)) {
    appendFormValue(params, k, v);
  }
  return params.toString();
}

export async function stripeRequest<T>(
  path: string,
  opts: {
    method?: 'GET' | 'POST' | 'DELETE';
    body?: Record<string, unknown>;
    connectedAccountId?: string | null;
    idempotencyKey?: string;
  } = {}
): Promise<T> {
  const secretKey = requireStripeSecretKey();
  const method = opts.method ?? 'GET';
  const headers: Record<string, string> = {
    Authorization: `Bearer ${secretKey}`,
  };

  if (opts.connectedAccountId?.trim()) {
    headers['Stripe-Account'] = opts.connectedAccountId.trim();
  }
  if (opts.idempotencyKey?.trim()) {
    headers['Idempotency-Key'] = opts.idempotencyKey.trim().slice(0, 255);
  }

  let bodyStr: string | undefined;
  if (opts.body && method !== 'GET') {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    bodyStr = encodeFormBody(opts.body);
  }

  const url = `https://api.stripe.com/v1${path.startsWith('/') ? path : `/${path}`}`;
  let res: Response;
  try {
    res = await getStripeFetch()(url, {
      method,
      headers,
      ...(bodyStr !== undefined ? { body: bodyStr } : {}),
    });
  } catch (err) {
    console.error('[stripe-connect] network error:', err);
    throw new ApiError(
      503,
      'billing_unavailable',
      'Unable to reach Stripe right now. Please try again.'
    );
  }

  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }

  if (!res.ok) {
    const stripeMsg =
      (parsed as { error?: { message?: string; code?: string } } | null)?.error?.message ||
      `Stripe request failed (${res.status}).`;
    const status = res.status >= 400 && res.status < 500 ? 400 : 503;
    const code = status === 503 ? 'billing_unavailable' : 'validation_error';
    throw new ApiError(status, code, stripeMsg);
  }

  return parsed as T;
}

export interface StripeConnectAccount {
  id: string;
  charges_enabled?: boolean;
  payouts_enabled?: boolean;
  details_submitted?: boolean;
  email?: string | null;
}

export async function createConnectAccount(
  organizationId: string,
  email?: string | null
): Promise<StripeConnectAccount> {
  return stripeRequest<StripeConnectAccount>('/accounts', {
    method: 'POST',
    body: {
      type: 'express',
      ...(email?.trim() ? { email: email.trim() } : {}),
      capabilities: {
        card_payments: { requested: true },
        transfers: { requested: true },
      },
      metadata: {
        organizationId,
        source: 'freeinvoice_connect',
      },
    },
  });
}

export async function createConnectAccountLink(
  accountId: string,
  refreshUrl: string,
  returnUrl: string
): Promise<{ url: string; expires_at?: number }> {
  return stripeRequest<{ url: string; expires_at?: number }>('/account_links', {
    method: 'POST',
    body: {
      account: accountId,
      refresh_url: refreshUrl,
      return_url: returnUrl,
      type: 'account_onboarding',
    },
  });
}

export async function fetchConnectAccountStatus(
  accountId: string
): Promise<StripeConnectAccount> {
  return stripeRequest<StripeConnectAccount>(`/accounts/${encodeURIComponent(accountId)}`, {
    method: 'GET',
  });
}

export interface StripeCheckoutSessionInput {
  connectedAccountId: string;
  organizationId?: string;
  invoiceId: string;
  invoiceIds?: string[];
  invoiceNumber: string;
  amountMu: number;
  currencyCode: string;
  customerEmail?: string;
  successUrl: string;
  cancelUrl: string;
  paymentMethodTypes?: readonly string[];
}

export interface StripeCheckoutSessionResponse {
  id: string;
  url: string | null;
  payment_status?: string;
  payment_intent?: string | { id?: string } | null;
}

export async function createStripeCheckoutSession(
  input: StripeCheckoutSessionInput
): Promise<StripeCheckoutSessionResponse> {
  const connectedAccountId = input.connectedAccountId?.trim();
  if (!connectedAccountId) {
    throw new ApiError(
      503,
      'billing_unavailable',
      'Seller Stripe account is not connected yet.'
    );
  }

  const currencyLower = (input.currencyCode || 'USD').trim().toLowerCase();
  const paymentMethodTypes =
    input.paymentMethodTypes && input.paymentMethodTypes.length > 0
      ? [...input.paymentMethodTypes]
      : currencyLower === 'usd'
        ? ['card', 'us_bank_account']
        : ['card'];

  const invoiceIds =
    input.invoiceIds && input.invoiceIds.length > 0
      ? Array.from(new Set(input.invoiceIds))
      : [input.invoiceId];

  const metadata: Record<string, string> = {
    invoiceId: input.invoiceId,
    invoiceIdsCsv: invoiceIds.join(','),
    source: 'freeinvoice_connect',
  };
  if (input.organizationId) {
    metadata.organizationId = input.organizationId;
  }

  // Direct Charge on connected account: Stripe-Account header, OMIT application_fee_amount (0% FreeInvoice platform fee).
  return stripeRequest<StripeCheckoutSessionResponse>('/checkout/sessions', {
    method: 'POST',
    connectedAccountId,
    body: {
      mode: 'payment',
      payment_method_types: paymentMethodTypes,
      line_items: [
        {
          price_data: {
            currency: currencyLower,
            unit_amount: Math.max(1, Math.round(input.amountMu)),
            product_data: {
              name: `Invoice ${input.invoiceNumber}`,
            },
          },
          quantity: 1,
        },
      ],
      ...(input.customerEmail?.trim() ? { customer_email: input.customerEmail.trim() } : {}),
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      metadata,
    },
  });
}

export async function createStripeRefund(input: {
  providerPaymentId: string;
  amountMu: number;
  reason?: string;
  connectedAccountId?: string | null;
}): Promise<{ id: string; status?: string }> {
  return stripeRequest<{ id: string; status?: string }>('/refunds', {
    method: 'POST',
    connectedAccountId: input.connectedAccountId,
    body: {
      payment_intent: input.providerPaymentId,
      amount: Math.max(1, Math.round(input.amountMu)),
      ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}),
    },
  });
}

export async function fetchStripePaymentIntent(
  paymentIntentId: string,
  connectedAccountId?: string | null
): Promise<{ id: string; status?: string }> {
  return stripeRequest<{ id: string; status?: string }>(
    `/payment_intents/${encodeURIComponent(paymentIntentId)}`,
    {
      method: 'GET',
      connectedAccountId,
    }
  );
}

/**
 * Verifies Stripe `Stripe-Signature` header (`t=<unix_sec>,v1=<hex_hmac_sha256>`)
 * over `${t}.${rawBody}` within a +/-300s replay window.
 */
export function verifyStripeWebhookSignature(params: {
  rawBody: string;
  signatureHeader: string | null | undefined;
  secret?: string;
  nowSeconds?: number;
  toleranceSeconds?: number;
}): { valid: boolean; timestampSeconds: number | null } {
  const secret = params.secret ?? requireStripeWebhookSecret();
  const header = params.signatureHeader?.trim();
  if (!header) {
    return { valid: false, timestampSeconds: null };
  }

  let timestampStr: string | null = null;
  const v1Sigs: string[] = [];

  for (const part of header.split(',')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key === 't' && !timestampStr) {
      timestampStr = val;
    } else if (key === 'v1' && val) {
      v1Sigs.push(val);
    }
  }

  if (!timestampStr || !/^\d+$/.test(timestampStr) || v1Sigs.length === 0) {
    return { valid: false, timestampSeconds: null };
  }

  const ts = Number(timestampStr);
  const nowSec = params.nowSeconds ?? Math.floor(Date.now() / 1000);
  const tolerance = params.toleranceSeconds ?? 300;
  if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > tolerance) {
    return { valid: false, timestampSeconds: Number.isFinite(ts) ? ts : null };
  }

  const signedPayload = `${timestampStr}.${params.rawBody}`;
  const expectedHex = createHmac('sha256', secret).update(signedPayload, 'utf8').digest('hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');

  for (const cand of v1Sigs) {
    if (!/^[0-9a-f]+$/i.test(cand) || cand.length !== expectedHex.length) continue;
    const candBuf = Buffer.from(cand, 'hex');
    if (candBuf.length === expectedBuf.length && timingSafeEqual(candBuf, expectedBuf)) {
      return { valid: true, timestampSeconds: ts };
    }
  }

  return { valid: false, timestampSeconds: ts };
}
