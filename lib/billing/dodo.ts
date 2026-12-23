import DodoPayments from 'dodopayments';
import type { Subscription, SubscriptionStatus, TimeInterval } from 'dodopayments/resources/subscriptions';
import type { Payment } from 'dodopayments/resources/payments';
import {
  BUSINESS_INCLUDED_SEATS,
  clampBusinessSeats,
  getBaseProductId,
  getDodoEnvironment,
  getExtraSeatAddonId,
  identifyDodoProductId,
  isDodoCatalogConfigured,
  type BillingInterval,
} from './plans';
import type {
  ApplyDiscountInput,
  BillingProvider,
  CancelSubscriptionInput,
  CreateCheckoutInput,
  CreateCheckoutOutput,
  CreatePortalInput,
  NormalizedBillingEvent,
  NormalizedSubscriptionSnapshot,
  UpdateSeatsInput,
  UpdateSeatsOutput,
} from './provider';

declare global {
  var __figDodoClient: { key: string; env: string; client: DodoPayments } | undefined;
}

export function getDodoClient(): DodoPayments {
  const key = process.env.DODO_PAYMENTS_API_KEY?.trim();
  if (!key) {
    throw new Error('DODO_PAYMENTS_API_KEY is not configured.');
  }
  const env = getDodoEnvironment();
  if (
    !globalThis.__figDodoClient ||
    globalThis.__figDodoClient.key !== key ||
    globalThis.__figDodoClient.env !== env
  ) {
    globalThis.__figDodoClient = {
      key,
      env,
      client: new DodoPayments({
        bearerToken: key,
        environment: env,
        webhookKey: process.env.DODO_PAYMENTS_WEBHOOK_KEY?.trim() || null,
      }),
    };
  }
  return globalThis.__figDodoClient.client;
}

function mapDodoStatus(
  status: SubscriptionStatus
): 'active' | 'trialing' | 'past_due' | 'canceled' | 'pending' {
  switch (status) {
    case 'active':
      return 'active';
    case 'pending':
      return 'pending';
    case 'past_due':
    case 'on_hold':
      return 'past_due';
    case 'cancelled':
    case 'expired':
    case 'failed':
    case 'paused':
    default:
      return 'canceled';
  }
}

function mapDodoInterval(interval: TimeInterval | null | undefined): BillingInterval | null {
  if (interval === 'Year') return 'year';
  if (interval === 'Month') return 'month';
  return null;
}

function parseIsoDate(raw: string | null | undefined): Date | null {
  if (!raw) return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function extractHeadersRecord(headers: Headers | Record<string, string>): Record<string, string> {
  if (headers instanceof Headers) {
    const out: Record<string, string> = {};
    headers.forEach((value, key) => {
      out[key.toLowerCase()] = value;
    });
    return out;
  }
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (typeof v === 'string') out[k.toLowerCase()] = v;
  }
  return out;
}

function metaString(
  metadata: Record<string, unknown> | null | undefined,
  key: string
): string | null {
  if (!metadata) return null;
  const val = metadata[key];
  if (typeof val === 'string' && val.trim().length > 0) return val.trim();
  return null;
}

export function normalizeDodoSubscription(
  sub: Subscription,
  fallbackOrgId?: string | null
): NormalizedSubscriptionSnapshot {
  const status = mapDodoStatus(sub.status);
  const organizationId = metaString(sub.metadata, 'organizationId') || fallbackOrgId || null;
  const customerId = sub.customer?.customer_id || null;

  let detectedPlan: 'free' | 'pro' | 'business' = 'free';
  let detectedInterval: BillingInterval | null = null;
  let extraSeats = 0;
  let seatItemId: string | null = null;

  const baseMatch = identifyDodoProductId(sub.product_id);
  if (baseMatch) {
    if (baseMatch.kind === 'pro') {
      detectedPlan = 'pro';
      detectedInterval = baseMatch.interval;
    } else if (baseMatch.kind === 'business_base') {
      detectedPlan = 'business';
      detectedInterval = baseMatch.interval;
    }
  }

  for (const addon of sub.addons || []) {
    const addonMatch = identifyDodoProductId(addon.addon_id);
    if (addonMatch?.kind === 'business_seat') {
      detectedPlan = 'business';
      detectedInterval = detectedInterval ?? addonMatch.interval;
      extraSeats += Math.max(0, addon.quantity ?? 0);
      seatItemId = addon.addon_id;
    } else if (detectedPlan === 'business' && addon.quantity > 0 && !seatItemId) {
      // Fallback if add-on ID was rotated while still attached to a Business subscription
      extraSeats += Math.max(0, addon.quantity);
      seatItemId = addon.addon_id;
    }
  }

  if (detectedPlan === 'free') {
    const metaPlan = metaString(sub.metadata, 'plan');
    if (metaPlan === 'pro' || metaPlan === 'business') {
      detectedPlan = metaPlan;
    }
  }

  if (!detectedInterval) {
    detectedInterval =
      mapDodoInterval(sub.payment_frequency_interval) ??
      mapDodoInterval(sub.subscription_period_interval);
  }
  if (!detectedInterval) {
    const metaInterval = metaString(sub.metadata, 'interval');
    if (metaInterval === 'month' || metaInterval === 'year') {
      detectedInterval = metaInterval;
    }
  }

  if (status === 'canceled') {
    return {
      provider: 'dodo',
      organizationId,
      customerId,
      subscriptionId: null,
      sourceSubscriptionId: sub.subscription_id || null,
      plan: 'free',
      subscriptionStatus: 'canceled',
      billingInterval: null,
      seatsPurchased: 1,
      seatItemId: null,
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
    };
  }

  const seatsPurchased =
    detectedPlan === 'business' ? BUSINESS_INCLUDED_SEATS + extraSeats : 1;

  const createdAt = parseIsoDate(sub.created_at);
  const trialDays = Math.max(0, sub.trial_period_days ?? 0);
  const computedTrialEnd =
    trialDays > 0 && createdAt
      ? new Date(createdAt.getTime() + trialDays * 86_400_000)
      : null;
  const inUnpaidTrial =
    status === 'active' &&
    computedTrialEnd !== null &&
    computedTrialEnd.getTime() > Date.now();

  return {
    provider: 'dodo',
    organizationId,
    customerId,
    subscriptionId: sub.subscription_id,
    sourceSubscriptionId: sub.subscription_id || null,
    plan: detectedPlan,
    subscriptionStatus: inUnpaidTrial ? 'trialing' : status,
    billingInterval: detectedInterval,
    seatsPurchased,
    seatItemId,
    currentPeriodEnd: parseIsoDate(sub.next_billing_date),
    cancelAtPeriodEnd: Boolean(sub.cancel_at_next_billing_date),
    trialEndsAt: inUnpaidTrial ? (parseIsoDate(sub.next_billing_date) ?? computedTrialEnd) : null,
    trialApplied: metaString(sub.metadata, 'trialApplied') === 'true' || trialDays > 0,
    trialUserId: metaString(sub.metadata, 'trialUserId'),
    trialIpHash: metaString(sub.metadata, 'trialIpHash'),
  };
}

function extractPaymentSubscriptionId(payment: Payment): string | null {
  if (Array.isArray(payment.subscription_ids) && payment.subscription_ids.length > 0) {
    return payment.subscription_ids[0] || null;
  }
  const legacySubId = (payment as unknown as { subscription_id?: string | null }).subscription_id;
  return typeof legacySubId === 'string' && legacySubId.length > 0 ? legacySubId : null;
}

export class DodoBillingProvider implements BillingProvider {
  readonly providerName = 'dodo' as const;

  isConfigured(): boolean {
    return isDodoCatalogConfigured();
  }

  async createCheckoutSession(input: CreateCheckoutInput): Promise<CreateCheckoutOutput> {
    const dodo = getDodoClient();
    const baseProductId = getBaseProductId(input.plan, input.interval);
    if (!baseProductId) {
      throw new Error(`Dodo product ID not configured for ${input.plan} (${input.interval}).`);
    }

    const totalSeats =
      input.plan === 'business' ? clampBusinessSeats(input.seats) : 1;
    const extraSeats =
      input.plan === 'business' ? Math.max(0, totalSeats - BUSINESS_INCLUDED_SEATS) : 0;

    let addons: Array<{ addon_id: string; quantity: number }> | undefined;
    if (extraSeats > 0) {
      const seatAddonId = getExtraSeatAddonId(input.interval);
      if (!seatAddonId) {
        throw new Error(`Dodo extra-seat add-on ID not configured for ${input.interval}.`);
      }
      addons = [{ addon_id: seatAddonId, quantity: extraSeats }];
    }

    const session = await dodo.checkoutSessions.create({
      product_cart: [
        {
          product_id: baseProductId,
          quantity: 1,
          ...(addons ? { addons } : {}),
        },
      ],
      customer: input.existingCustomerId
        ? { customer_id: input.existingCustomerId }
        : { email: input.customerEmail },
      billing_currency: 'USD',
      return_url: input.successUrl,
      cancel_url: input.cancelUrl,
      ...(input.discountCode ? { discount_codes: [input.discountCode] } : {}),
      ...(input.trialPeriodDays && input.trialPeriodDays > 0
        ? { subscription_data: { trial_period_days: Math.floor(input.trialPeriodDays) } }
        : {}),
      feature_flags: {
        allow_discount_code: true,
        redirect_immediately: true,
      },
      metadata: {
        organizationId: input.organizationId,
        plan: input.plan,
        interval: input.interval,
        seats: String(totalSeats),
        ...(input.discountCode ? { promoCode: input.discountCode } : {}),
        ...(input.promoSource ? { promoSource: input.promoSource } : {}),
        ...(input.trialPeriodDays && input.trialPeriodDays > 0
          ? {
              trialApplied: 'true',
              ...(input.trialUserId ? { trialUserId: input.trialUserId } : {}),
              ...(input.trialIpHash ? { trialIpHash: input.trialIpHash } : {}),
            }
          : {}),
      },
    });

    if (!session.checkout_url) {
      throw new Error('Dodo Payments did not return a checkout URL.');
    }

    return {
      url: session.checkout_url,
      sessionId: session.session_id,
    };
  }

  async createPortalSession(input: CreatePortalInput): Promise<{ url: string }> {
    const dodo = getDodoClient();
    const session = await dodo.customers.customerPortal.create(input.customerId, {
      return_url: input.returnUrl,
      send_email: false,
    });
    if (!session.link) {
      throw new Error('Dodo Payments did not return a customer portal link.');
    }
    return { url: session.link };
  }

  async updateSubscriptionSeats(input: UpdateSeatsInput): Promise<UpdateSeatsOutput> {
    const dodo = getDodoClient();
    const totalSeats = clampBusinessSeats(input.totalSeats);
    const extraSeats = Math.max(0, totalSeats - BUSINESS_INCLUDED_SEATS);

    const sub = await dodo.subscriptions.retrieve(input.subscriptionId);
    const baseMatch = identifyDodoProductId(sub.product_id);
    const activeInterval: BillingInterval =
      baseMatch?.interval ??
      mapDodoInterval(sub.payment_frequency_interval) ??
      input.interval;

    const baseProductId = sub.product_id || getBaseProductId('business', activeInterval);
    const seatAddonId = getExtraSeatAddonId(activeInterval);

    if (extraSeats > 0 && !seatAddonId) {
      throw new Error(`Dodo extra-seat add-on ID not configured for ${activeInterval}.`);
    }

    await dodo.subscriptions.changePlan(input.subscriptionId, {
      product_id: baseProductId,
      quantity: 1,
      proration_billing_mode: 'prorated_immediately_keep_cycle',
      addons: extraSeats > 0 ? [{ addon_id: seatAddonId, quantity: extraSeats }] : [],
    });

    return {
      seatsPurchased: totalSeats,
      seatItemId: extraSeats > 0 ? seatAddonId : null,
    };
  }

  async cancelSubscriptionAtPeriodEnd(
    input: CancelSubscriptionInput
  ): Promise<NormalizedSubscriptionSnapshot> {
    const dodo = getDodoClient();
    const updated = await dodo.subscriptions.update(input.subscriptionId, {
      cancel_at_next_billing_date: input.cancelAtPeriodEnd,
      ...(input.cancelAtPeriodEnd
        ? {
            cancel_reason: 'cancelled_by_customer',
            ...(input.feedback ? { cancellation_feedback: input.feedback as never } : {}),
            ...(input.comment ? { cancellation_comment: input.comment.slice(0, 500) } : {}),
          }
        : {}),
    });
    return normalizeDodoSubscription(updated);
  }

  async applySubscriptionDiscount(input: ApplyDiscountInput): Promise<void> {
    const dodo = getDodoClient();
    const sub = await dodo.subscriptions.retrieve(input.subscriptionId);
    const addons = (sub.addons || [])
      .filter((a) => a.addon_id && (a.quantity ?? 0) > 0)
      .map((a) => ({ addon_id: a.addon_id, quantity: a.quantity }));

    // Passing discount_codes replaces any existing discount (e.g. EARLY25) so discounts never stack.
    await dodo.subscriptions.changePlan(input.subscriptionId, {
      product_id: sub.product_id,
      quantity: 1,
      addons,
      proration_billing_mode: 'do_not_bill',
      discount_codes: [input.discountCode],
    });
  }

  async retrieveCheckoutSession(
    sessionId: string
  ): Promise<NormalizedSubscriptionSnapshot | null> {
    const dodo = getDodoClient();
    const trimmed = sessionId.trim();
    if (!trimmed) return null;

    // 1. Direct subscription ID from Dodo return_url (?subscription_id=sub_...)
    if (trimmed.startsWith('sub_')) {
      const sub = await dodo.subscriptions.retrieve(trimmed);
      return normalizeDodoSubscription(sub);
    }

    // 2. Direct payment ID from Dodo return_url (?payment_id=pay_...)
    if (trimmed.startsWith('pay_')) {
      const payment = await dodo.payments.retrieve(trimmed);
      const orgId = metaString(payment.metadata, 'organizationId');
      const subId = extractPaymentSubscriptionId(payment);
      if (!subId) {
        if (payment.status === 'processing' && orgId) {
          const metaPlan = metaString(payment.metadata, 'plan');
          const metaInterval = metaString(payment.metadata, 'interval');
          return {
            provider: 'dodo',
            organizationId: orgId,
            customerId: payment.customer?.customer_id || null,
            subscriptionId: null,
            plan: metaPlan === 'business' ? 'business' : 'pro',
            subscriptionStatus: 'pending',
            billingInterval: metaInterval === 'year' ? 'year' : 'month',
            seatsPurchased: 1,
            seatItemId: null,
            currentPeriodEnd: null,
            cancelAtPeriodEnd: false,
          };
        }
        return null;
      }
      const sub = await dodo.subscriptions.retrieve(subId);
      return normalizeDodoSubscription(sub, orgId);
    }

    // 3. Checkout Session ID (cks_...)
    const status = await dodo.checkoutSessions.retrieve(trimmed);
    if (!status.payment_id) {
      return null;
    }
    const payment = await dodo.payments.retrieve(status.payment_id);
    const orgId = metaString(payment.metadata, 'organizationId');
    const subId = extractPaymentSubscriptionId(payment);
    if (!subId) {
      if (payment.status === 'processing' && orgId) {
        const metaPlan = metaString(payment.metadata, 'plan');
        const metaInterval = metaString(payment.metadata, 'interval');
        return {
          provider: 'dodo',
          organizationId: orgId,
          customerId: payment.customer?.customer_id || null,
          subscriptionId: null,
          plan: metaPlan === 'business' ? 'business' : 'pro',
          subscriptionStatus: 'pending',
          billingInterval: metaInterval === 'year' ? 'year' : 'month',
          seatsPurchased: 1,
          seatItemId: null,
          currentPeriodEnd: null,
          cancelAtPeriodEnd: false,
        };
      }
      return null;
    }
    const sub = await dodo.subscriptions.retrieve(subId);
    return normalizeDodoSubscription(sub, orgId);
  }

  async verifyAndParseWebhook(
    rawBody: string,
    headers: Headers | Record<string, string>
  ): Promise<NormalizedBillingEvent> {
    const webhookKey = process.env.DODO_PAYMENTS_WEBHOOK_KEY?.trim();
    if (!webhookKey) {
      throw new Error('DODO_PAYMENTS_WEBHOOK_KEY is not configured.');
    }

    const normalizedHeaders = extractHeadersRecord(headers);
    const dodo = new DodoPayments({
      bearerToken: process.env.DODO_PAYMENTS_API_KEY?.trim() || 'webhook-verify-only',
      environment: getDodoEnvironment(),
      webhookKey,
    });

    const event = dodo.webhooks.unwrap(rawBody, {
      headers: normalizedHeaders,
      key: webhookKey,
    });

    const headerEventId = normalizedHeaders['webhook-id']?.trim();

    switch (event.type) {
      case 'subscription.active':
      case 'subscription.updated':
      case 'subscription.renewed':
      case 'subscription.plan_changed':
      case 'subscription.past_due':
      case 'subscription.on_hold':
      case 'subscription.paused':
      case 'subscription.unpaused':
      case 'subscription.cancelled':
      case 'subscription.expired':
      case 'subscription.failed': {
        const sub = event.data as Subscription;
        const snapshot = normalizeDodoSubscription(sub);
        const eventId =
          headerEventId ||
          `dodo:${event.type}:${sub.subscription_id}:${event.timestamp}`;
        return {
          id: eventId,
          provider: 'dodo',
          type: event.type,
          kind: 'subscription_sync',
          snapshot,
          eventTimestamp: parseIsoDate(event.timestamp),
          rawSummary: {
            subscriptionId: sub.subscription_id,
            status: sub.status,
            cancelAtPeriodEnd: sub.cancel_at_next_billing_date,
          },
        };
      }

      case 'payment.failed': {
        const payment = event.data as Payment;
        const subscriptionId = extractPaymentSubscriptionId(payment);
        const organizationId = metaString(payment.metadata, 'organizationId');
        const eventId =
          headerEventId ||
          `dodo:${event.type}:${payment.payment_id}:${event.timestamp}`;
        if (!subscriptionId && !organizationId) {
          return {
            id: eventId,
            provider: 'dodo',
            type: event.type,
            kind: 'ignored',
            eventTimestamp: parseIsoDate(event.timestamp),
            rawSummary: { paymentId: payment.payment_id },
          };
        }
        return {
          id: eventId,
          provider: 'dodo',
          type: event.type,
          kind: 'payment_failed',
          organizationId,
          customerId: payment.customer?.customer_id || null,
          subscriptionId,
          eventTimestamp: parseIsoDate(event.timestamp),
          rawSummary: {
            paymentId: payment.payment_id,
            retryAttempt: payment.retry_attempt,
            ...(subscriptionId ? { subscriptionId } : {}),
          },
        };
      }

      case 'payment.succeeded': {
        const payment = event.data as Payment;
        const subscriptionId = extractPaymentSubscriptionId(payment);
        const organizationId = metaString(payment.metadata, 'organizationId');
        const eventId =
          headerEventId ||
          `dodo:${event.type}:${payment.payment_id}:${event.timestamp}`;
        if (!subscriptionId && !organizationId) {
          return {
            id: eventId,
            provider: 'dodo',
            type: event.type,
            kind: 'ignored',
            eventTimestamp: parseIsoDate(event.timestamp),
            rawSummary: { paymentId: payment.payment_id },
          };
        }
        return {
          id: eventId,
          provider: 'dodo',
          type: event.type,
          kind: 'payment_succeeded',
          organizationId,
          customerId: payment.customer?.customer_id || null,
          subscriptionId,
          eventTimestamp: parseIsoDate(event.timestamp),
          rawSummary: {
            paymentId: payment.payment_id,
            ...(subscriptionId ? { subscriptionId } : {}),
          },
        };
      }

      default:
        return {
          id: headerEventId || `dodo:${event.type}:${event.timestamp}`,
          provider: 'dodo',
          type: event.type,
          kind: 'ignored',
          eventTimestamp: parseIsoDate(event.timestamp),
        };
    }
  }
}

let activeProvider: BillingProvider | null = null;

export function getBillingProvider(): BillingProvider {
  if (!activeProvider) {
    activeProvider = new DodoBillingProvider();
  }
  return activeProvider;
}

/** For tests (swappable billing adapter verification). */
export function setBillingProviderForTests(provider: BillingProvider | null): void {
  activeProvider = provider;
}
