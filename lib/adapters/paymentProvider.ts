import { ApiError } from '../server/http';
import { sanitizeSafeUrl } from '../server/schemas';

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
  fetchPaymentStatus(providerPaymentId: string): Promise<PaymentStatusResult>;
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

/**
 * Optional Stripe Connect adapter (NEVER default-on, zero card storage, zero custody).
 * Fails closed with 503 billing_unavailable whenever unconfigured or before live SDK wiring.
 */
export class StripeConnectProvider implements PaymentProvider {
  readonly providerName = 'stripe_connect' as const;

  isConfigured(): boolean {
    return Boolean(
      process.env.STRIPE_SECRET_KEY?.trim() && process.env.STRIPE_WEBHOOK_SECRET?.trim()
    );
  }

  private assertAvailable(): never {
    if (!this.isConfigured()) {
      throw new ApiError(
        503,
        'billing_unavailable',
        'Stripe Connect is not configured. Use your own payment link or record manual payments.'
      );
    }
    throw new ApiError(
      503,
      'billing_unavailable',
      'Stripe Connect live checkout is not enabled in this deployment yet.'
    );
  }

  async createCheckoutSession(input: PaymentCheckoutInput): Promise<PaymentCheckoutOutput> {
    void input;
    return this.assertAvailable();
  }

  async createRefund(input: PaymentRefundInput): Promise<PaymentRefundOutput> {
    void input;
    return this.assertAvailable();
  }

  async verifyWebhook(
    rawBody: string,
    headers: Headers | Record<string, string>
  ): Promise<VerifiedPaymentWebhookEvent> {
    void rawBody;
    void headers;
    return this.assertAvailable();
  }

  async fetchPaymentStatus(providerPaymentId: string): Promise<PaymentStatusResult> {
    void providerPaymentId;
    return this.assertAvailable();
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
