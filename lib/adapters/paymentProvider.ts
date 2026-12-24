import { ApiError } from '../server/http';
import { sanitizeSafeUrl } from '../server/schemas';
import {
  createStripeCheckoutSession,
  createStripeRefund,
  fetchStripePaymentIntent,
  isStripeConnectConfigured,
  verifyStripeWebhookSignature,
} from '../server/stripeConnect';

export type PaymentProviderKind = 'byo_link' | 'stripe_connect';

export interface PaymentCheckoutInput {
  invoiceId: string;
  invoiceNumber: string;
  amountMu: number;
  currencyCode: string;
  paymentLink?: string;
  customerEmail?: string;
  successUrl?: string;
  cancelUrl?: string;
  connectedAccountId?: string;
  organizationId?: string;
  invoiceIds?: string[];
  paymentMethodTypes?: readonly string[];
}

export interface PaymentCheckoutOutput {
  provider: PaymentProviderKind;
  url: string;
  sessionId: string | null;
  feePercent: number;
}

export interface PaymentRefundInput {
  providerPaymentId: string;
  amountMu: number;
  currencyCode: string;
  reason?: string;
  connectedAccountId?: string;
}

export interface PaymentRefundOutput {
  provider: PaymentProviderKind;
  refundId: string;
  status: 'pending' | 'succeeded' | 'failed';
}

export interface VerifiedPaymentWebhookEvent {
  provider: PaymentProviderKind;
  providerEventId: string;
  eventType: string;
  providerPaymentId: string | null;
  invoiceId: string | null;
  amountMu: number | null;
  currencyCode: string | null;
  status: 'pending' | 'succeeded' | 'failed' | 'refunded' | 'disputed';
  connectedAccountId?: string | null;
  organizationId?: string | null;
  invoiceIds?: string[];
  paymentStatus?: string | null;
  paymentMethodType?: 'card' | 'ach' | null;
  refundAmountMu?: number | null;
  accountUpdated?: {
    accountId: string;
    chargesEnabled: boolean;
    payoutsEnabled: boolean;
    detailsSubmitted: boolean;
  } | null;
}

export interface PaymentStatusResult {
  providerPaymentId: string;
  status: 'pending' | 'succeeded' | 'failed' | 'refunded' | 'disputed';
  evidenceType: 'webhook_verified' | 'manual_recorded';
}

export interface PaymentProvider {
  readonly providerName: PaymentProviderKind;
  isConfigured(): boolean;
  createCheckoutSession(input: PaymentCheckoutInput): Promise<PaymentCheckoutOutput>;
  createRefund(input: PaymentRefundInput): Promise<PaymentRefundOutput>;
  verifyWebhook(
    rawBody: string,
    headers: Headers | Record<string, string>
  ): Promise<VerifiedPaymentWebhookEvent>;
  fetchPaymentStatus(
    providerPaymentId: string,
    connectedAccountId?: string
  ): Promise<PaymentStatusResult>;
}

/**
 * Day-1 bring-your-own payment link provider (0% platform fee, zero card custody).
 */
export class ByoLinkProvider implements PaymentProvider {
  readonly providerName = 'byo_link' as const;

  isConfigured(): boolean {
    return true;
  }

  async createCheckoutSession(input: PaymentCheckoutInput): Promise<PaymentCheckoutOutput> {
    const safeUrl = sanitizeSafeUrl(input.paymentLink, ['https:', 'http:', 'upi:']);
    if (!safeUrl) {
      throw new ApiError(
        400,
        'validation_error',
        'A valid https://, http://, or upi:// payment link is required.'
      );
    }
    return {
      provider: 'byo_link',
      url: safeUrl,
      sessionId: null,
      feePercent: 0,
    };
  }

  async createRefund(input: PaymentRefundInput): Promise<PaymentRefundOutput> {
    void input;
    throw new ApiError(
      400,
      'invalid_action',
      'BYO payment links settle outside FreeInvoice. Issue the refund in your payment provider and record a credit note or refund here.'
    );
  }

  async verifyWebhook(
    rawBody: string,
    headers: Headers | Record<string, string>
  ): Promise<VerifiedPaymentWebhookEvent> {
    void rawBody;
    void headers;
    throw new ApiError(
      400,
      'invalid_action',
      'BYO payment links do not send platform webhooks.'
    );
  }

  async fetchPaymentStatus(providerPaymentId: string): Promise<PaymentStatusResult> {
    return {
      providerPaymentId,
      status: 'pending',
      evidenceType: 'manual_recorded',
    };
  }
}

function readHeader(
  headers: Headers | Record<string, string>,
  name: string
): string | null {
  if (typeof (headers as Headers).get === 'function') {
    return (headers as Headers).get(name);
  }
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers as Record<string, string>)) {
    if (k.toLowerCase() === lower) return v;
  }
  return null;
}

function mapStripeRefundStatus(raw: string | undefined): 'pending' | 'succeeded' | 'failed' {
  if (raw === 'succeeded') return 'succeeded';
  if (raw === 'failed' || raw === 'canceled') return 'failed';
  return 'pending';
}

function mapStripeIntentStatus(
  raw: string | undefined
): 'pending' | 'succeeded' | 'failed' | 'refunded' | 'disputed' {
  if (raw === 'succeeded') return 'succeeded';
  if (raw === 'canceled') return 'failed';
  return 'pending';
}

interface RawStripeEvent {
  id?: string;
  type?: string;
  account?: string;
  data?: {
    object?: Record<string, unknown>;
  };
}

function parsePaymentIntentId(val: unknown): string | null {
  if (typeof val === 'string' && val.trim()) return val.trim();
  if (val && typeof val === 'object' && typeof (val as { id?: unknown }).id === 'string') {
    return String((val as { id: string }).id).trim() || null;
  }
  return null;
}

function inferPaymentMethodType(obj: Record<string, unknown>): 'card' | 'ach' | null {
  const types = obj.payment_method_types;
  if (Array.isArray(types)) {
    const normalized = types.map((t) => String(t).toLowerCase());
    if (normalized.length === 1 && normalized[0] === 'us_bank_account') return 'ach';
    if (normalized.includes('us_bank_account') && obj.payment_status === 'unpaid') return 'ach';
    if (normalized.includes('card')) return 'card';
    if (normalized.includes('us_bank_account')) return 'ach';
  }
  return null;
}

/**
 * Stripe Connect Direct Charge adapter (0% FreeInvoice platform fee, zero card storage, zero custody).
 * Fails closed with 503 billing_unavailable whenever unconfigured or missing connectedAccountId.
 */
export class StripeConnectProvider implements PaymentProvider {
  readonly providerName = 'stripe_connect' as const;

  isConfigured(): boolean {
    return isStripeConnectConfigured();
  }

  private assertConfigured(): void {
    if (!this.isConfigured()) {
      throw new ApiError(
        503,
        'billing_unavailable',
        'Stripe Connect is not configured. Use your own payment link or record manual payments.'
      );
    }
  }

  async createCheckoutSession(input: PaymentCheckoutInput): Promise<PaymentCheckoutOutput> {
    this.assertConfigured();
    const connectedAccountId = input.connectedAccountId?.trim();
    if (!connectedAccountId) {
      throw new ApiError(
        503,
        'billing_unavailable',
        'Seller Stripe Connect account is not connected yet.'
      );
    }
    if (!input.successUrl || !input.cancelUrl) {
      throw new ApiError(400, 'validation_error', 'Checkout success and cancel URLs are required.');
    }

    const session = await createStripeCheckoutSession({
      connectedAccountId,
      organizationId: input.organizationId,
      invoiceId: input.invoiceId,
      invoiceIds: input.invoiceIds,
      invoiceNumber: input.invoiceNumber,
      amountMu: input.amountMu,
      currencyCode: input.currencyCode,
      customerEmail: input.customerEmail,
      successUrl: input.successUrl,
      cancelUrl: input.cancelUrl,
      paymentMethodTypes: input.paymentMethodTypes,
    });

    if (!session.url) {
      throw new ApiError(503, 'billing_unavailable', 'Stripe Checkout URL was not returned.');
    }

    return {
      provider: 'stripe_connect',
      url: session.url,
      sessionId: session.id,
      feePercent: 0,
    };
  }

  async createRefund(input: PaymentRefundInput): Promise<PaymentRefundOutput> {
    this.assertConfigured();
    const refund = await createStripeRefund({
      providerPaymentId: input.providerPaymentId,
      amountMu: input.amountMu,
      reason: input.reason,
      connectedAccountId: input.connectedAccountId,
    });
    return {
      provider: 'stripe_connect',
      refundId: refund.id,
      status: mapStripeRefundStatus(refund.status),
    };
  }

  async verifyWebhook(
    rawBody: string,
    headers: Headers | Record<string, string>
  ): Promise<VerifiedPaymentWebhookEvent> {
    this.assertConfigured();
    const sigHeader = readHeader(headers, 'stripe-signature');
    const verified = verifyStripeWebhookSignature({
      rawBody,
      signatureHeader: sigHeader,
    });
    if (!verified.valid) {
      throw new ApiError(400, 'validation_error', 'Invalid Stripe webhook signature.');
    }

    let event: RawStripeEvent;
    try {
      event = JSON.parse(rawBody) as RawStripeEvent;
    } catch {
      throw new ApiError(400, 'validation_error', 'Invalid Stripe webhook JSON payload.');
    }

    const eventId = event.id?.trim();
    const eventType = event.type?.trim();
    if (!eventId || !eventType || !event.data?.object) {
      throw new ApiError(400, 'validation_error', 'Malformed Stripe webhook event.');
    }

    const obj = event.data.object;
    const connectedAccountId = event.account?.trim() || null;
    const metadata =
      obj.metadata && typeof obj.metadata === 'object'
        ? (obj.metadata as Record<string, unknown>)
        : {};
    const organizationId =
      typeof metadata.organizationId === 'string' && metadata.organizationId.trim()
        ? metadata.organizationId.trim()
        : null;
    const invoiceId =
      typeof metadata.invoiceId === 'string' && metadata.invoiceId.trim()
        ? metadata.invoiceId.trim()
        : null;
    const invoiceIdsCsv =
      typeof metadata.invoiceIdsCsv === 'string' && metadata.invoiceIdsCsv.trim()
        ? metadata.invoiceIdsCsv
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : [];
    const invoiceIds =
      invoiceIdsCsv.length > 0 ? invoiceIdsCsv : invoiceId ? [invoiceId] : [];

    if (
      eventType === 'checkout.session.completed' ||
      eventType === 'checkout.session.async_payment_succeeded' ||
      eventType === 'checkout.session.async_payment_failed'
    ) {
      const paymentStatus =
        typeof obj.payment_status === 'string' ? obj.payment_status.trim() : null;
      const amountTotal =
        typeof obj.amount_total === 'number' && Number.isFinite(obj.amount_total)
          ? Math.round(obj.amount_total)
          : null;
      const currencyCode =
        typeof obj.currency === 'string' && obj.currency.trim()
          ? obj.currency.trim().toUpperCase()
          : null;
      const providerPaymentId =
        parsePaymentIntentId(obj.payment_intent) ||
        (typeof obj.id === 'string' ? obj.id : null);

      const status: VerifiedPaymentWebhookEvent['status'] =
        eventType === 'checkout.session.async_payment_failed'
          ? 'failed'
          : eventType === 'checkout.session.async_payment_succeeded'
            ? 'succeeded'
            : paymentStatus === 'paid'
              ? 'succeeded'
              : 'pending';

      const paymentMethodType: 'card' | 'ach' | null =
        eventType === 'checkout.session.async_payment_succeeded' ||
        eventType === 'checkout.session.async_payment_failed'
          ? 'ach'
          : inferPaymentMethodType(obj);

      return {
        provider: 'stripe_connect',
        providerEventId: eventId,
        eventType,
        providerPaymentId,
        invoiceId: invoiceIds[0] ?? invoiceId,
        invoiceIds,
        amountMu: amountTotal,
        currencyCode,
        status,
        connectedAccountId,
        organizationId,
        paymentStatus,
        paymentMethodType,
      };
    }

    if (eventType === 'charge.refunded') {
      const providerPaymentId = parsePaymentIntentId(obj.payment_intent);
      const refundAmountMu =
        typeof obj.amount_refunded === 'number' && Number.isFinite(obj.amount_refunded)
          ? Math.round(obj.amount_refunded)
          : null;
      const currencyCode =
        typeof obj.currency === 'string' && obj.currency.trim()
          ? obj.currency.trim().toUpperCase()
          : null;

      return {
        provider: 'stripe_connect',
        providerEventId: eventId,
        eventType,
        providerPaymentId,
        invoiceId,
        invoiceIds,
        amountMu:
          typeof obj.amount === 'number' && Number.isFinite(obj.amount)
            ? Math.round(obj.amount)
            : null,
        refundAmountMu,
        currencyCode,
        status: 'refunded',
        connectedAccountId,
        organizationId,
      };
    }

    if (eventType === 'charge.dispute.created') {
      const providerPaymentId = parsePaymentIntentId(obj.payment_intent);
      const amountMu =
        typeof obj.amount === 'number' && Number.isFinite(obj.amount)
          ? Math.round(obj.amount)
          : null;
      const currencyCode =
        typeof obj.currency === 'string' && obj.currency.trim()
          ? obj.currency.trim().toUpperCase()
          : null;

      return {
        provider: 'stripe_connect',
        providerEventId: eventId,
        eventType,
        providerPaymentId,
        invoiceId,
        invoiceIds,
        amountMu,
        currencyCode,
        status: 'disputed',
        connectedAccountId,
        organizationId,
      };
    }

    if (eventType === 'account.updated') {
      const accountId =
        (typeof obj.id === 'string' && obj.id.trim()) || connectedAccountId || '';
      return {
        provider: 'stripe_connect',
        providerEventId: eventId,
        eventType,
        providerPaymentId: null,
        invoiceId: null,
        amountMu: null,
        currencyCode: null,
        status: 'succeeded',
        connectedAccountId: connectedAccountId ?? (accountId || null),
        organizationId,
        accountUpdated: accountId
          ? {
              accountId,
              chargesEnabled: Boolean(obj.charges_enabled),
              payoutsEnabled: Boolean(obj.payouts_enabled),
              detailsSubmitted: Boolean(obj.details_submitted),
            }
          : null,
      };
    }

    return {
      provider: 'stripe_connect',
      providerEventId: eventId,
      eventType,
      providerPaymentId: parsePaymentIntentId(obj.payment_intent),
      invoiceId,
      invoiceIds,
      amountMu: null,
      currencyCode: null,
      status: 'pending',
      connectedAccountId,
      organizationId,
    };
  }

  async fetchPaymentStatus(
    providerPaymentId: string,
    connectedAccountId?: string
  ): Promise<PaymentStatusResult> {
    this.assertConfigured();
    const pi = await fetchStripePaymentIntent(providerPaymentId, connectedAccountId);
    return {
      providerPaymentId: pi.id || providerPaymentId,
      status: mapStripeIntentStatus(pi.status),
      evidenceType: 'webhook_verified',
    };
  }
}

/**
 * Defaults strictly to `byo_link` (0% fee, works Day 1).
 * `stripe_connect` is strictly opt-in and fails closed when unconfigured.
 */
export function getPaymentProvider(mode: PaymentProviderKind = 'byo_link'): PaymentProvider {
  if (mode === 'stripe_connect') {
    return new StripeConnectProvider();
  }
  return new ByoLinkProvider();
}
