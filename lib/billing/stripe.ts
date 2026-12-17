import Stripe from 'stripe';
import {
  BUSINESS_INCLUDED_SEATS,
  clampBusinessSeats,
  getBasePriceId,
  getExtraSeatPriceId,
  identifyStripePriceId,
  isStripeCatalogConfigured,
  type BillingInterval,
} from './plans';
import type {
  BillingProvider,
  CreateCheckoutInput,
  CreateCheckoutOutput,
  CreatePortalInput,
  NormalizedBillingEvent,
  NormalizedSubscriptionSnapshot,
  UpdateSeatsInput,
  UpdateSeatsOutput,
} from './provider';

declare global {
  var __figStripeClient: Stripe | undefined;
}

export function getStripeClient(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) {
    throw new Error('STRIPE_SECRET_KEY is not configured.');
  }
  if (!globalThis.__figStripeClient) {
    globalThis.__figStripeClient = new Stripe(key);
  }
  return globalThis.__figStripeClient;
}

function asStringId(
  value: string | { id: string } | null | undefined
): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value;
  return value.id || null;
}

function mapStripeStatus(
  status: Stripe.Subscription.Status
): 'active' | 'trialing' | 'past_due' | 'canceled' {
  switch (status) {
    case 'active':
      return 'active';
    case 'trialing':
      return 'trialing';
    case 'past_due':
    case 'unpaid':
      return 'past_due';
    case 'canceled':
    case 'incomplete_expired':
    case 'paused':
    case 'incomplete':
    default:
      return 'canceled';
  }
}

function extractCurrentPeriodEnd(sub: Stripe.Subscription): Date | null {
  // Stripe API 2025-03-31+ stores current_period_end on subscription items; older APIs stored it on subscription
  const itemEnds = sub.items.data
    .map((item) => item.current_period_end)
    .filter((v): v is number => typeof v === 'number' && v > 0);
  if (itemEnds.length > 0) {
    return new Date(Math.max(...itemEnds) * 1000);
  }
  const legacyEnd = (sub as unknown as { current_period_end?: number }).current_period_end;
  if (typeof legacyEnd === 'number' && legacyEnd > 0) {
    return new Date(legacyEnd * 1000);
  }
  return null;
}

export function normalizeStripeSubscription(
  sub: Stripe.Subscription,
  fallbackOrgId?: string | null
): NormalizedSubscriptionSnapshot {
  const status = mapStripeStatus(sub.status);
  const organizationId = sub.metadata?.organizationId || fallbackOrgId || null;
  const customerId = asStringId(sub.customer);

  let detectedPlan: 'free' | 'pro' | 'business' = 'free';
  let detectedInterval: BillingInterval | null = null;
  let extraSeats = 0;
  let seatItemId: string | null = null;

  for (const item of sub.items.data) {
    const priceId = item.price?.id;
    const match = identifyStripePriceId(priceId);
    if (match) {
      if (match.kind === 'pro') {
        detectedPlan = 'pro';
        detectedInterval = match.interval;
      } else if (match.kind === 'business_base') {
        detectedPlan = 'business';
        detectedInterval = match.interval;
      } else if (match.kind === 'business_seat') {
        detectedPlan = 'business';
        detectedInterval = detectedInterval ?? match.interval;
        extraSeats += Math.max(0, item.quantity ?? 0);
        seatItemId = item.id;
      }
    } else {
      const recInterval = item.price?.recurring?.interval;
      if (recInterval === 'year') {
        detectedInterval = detectedInterval ?? 'year';
      } else if (recInterval === 'month') {
        detectedInterval = detectedInterval ?? 'month';
      }
    }
  }

  // Fallback to subscription metadata if price IDs were rotated/custom
  if (detectedPlan === 'free') {
    const metaPlan = sub.metadata?.plan;
    if (metaPlan === 'pro' || metaPlan === 'business') {
      detectedPlan = metaPlan;
    }
  }
  if (!detectedInterval) {
    const metaInterval = sub.metadata?.interval;
    if (metaInterval === 'month' || metaInterval === 'year') {
      detectedInterval = metaInterval;
    }
  }

  if (status === 'canceled') {
    return {
      provider: 'stripe',
      organizationId,
      customerId,
      subscriptionId: null,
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
    detectedPlan === 'business'
      ? BUSINESS_INCLUDED_SEATS + extraSeats
      : 1;

  return {
    provider: 'stripe',
    organizationId,
    customerId,
    subscriptionId: sub.id,
    plan: detectedPlan,
    subscriptionStatus: status,
    billingInterval: detectedInterval,
    seatsPurchased,
    seatItemId,
    currentPeriodEnd: extractCurrentPeriodEnd(sub),
    cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end),
  };
}

function extractInvoiceSubscriptionInfo(invoice: Stripe.Invoice): {
  subscriptionId: string | null;
  organizationId: string | null;
} {
  const parentSub = invoice.parent?.subscription_details;
  const subscriptionId =
    asStringId(parentSub?.subscription) ||
    asStringId(
      (invoice as unknown as { subscription?: string | { id: string } | null }).subscription
    );
  const organizationId =
    parentSub?.metadata?.organizationId ||
    invoice.metadata?.organizationId ||
    null;

  return { subscriptionId, organizationId };
}

export class StripeBillingProvider implements BillingProvider {
  readonly providerName = 'stripe' as const;

  isConfigured(): boolean {
    return isStripeCatalogConfigured();
  }

  async createCheckoutSession(input: CreateCheckoutInput): Promise<CreateCheckoutOutput> {
    const stripe = getStripeClient();
    const basePriceId = getBasePriceId(input.plan, input.interval);
    if (!basePriceId) {
      throw new Error(`Stripe price ID not configured for ${input.plan} (${input.interval}).`);
    }

    const totalSeats =
      input.plan === 'business' ? clampBusinessSeats(input.seats) : 1;
    const extraSeats =
      input.plan === 'business'
        ? Math.max(0, totalSeats - BUSINESS_INCLUDED_SEATS)
        : 0;

    const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [
      { price: basePriceId, quantity: 1 },
    ];

    if (extraSeats > 0) {
      const seatPriceId = getExtraSeatPriceId(input.interval);
      if (!seatPriceId) {
        throw new Error(`Stripe extra-seat price ID not configured for ${input.interval}.`);
      }
      lineItems.push({ price: seatPriceId, quantity: extraSeats });
    }

    const metadata: Record<string, string> = {
      organizationId: input.organizationId,
      plan: input.plan,
      interval: input.interval,
      seats: String(totalSeats),
    };

    const params: Stripe.Checkout.SessionCreateParams = {
      mode: 'subscription',
      line_items: lineItems,
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      client_reference_id: input.organizationId,
      allow_promotion_codes: true,
      billing_address_collection: 'auto',
      metadata,
      subscription_data: {
        metadata,
      },
    };

    if (input.existingCustomerId) {
      params.customer = input.existingCustomerId;
    } else {
      params.customer_email = input.customerEmail;
    }

    const session = await stripe.checkout.sessions.create(params);
    if (!session.url) {
      throw new Error('Stripe did not return a checkout URL.');
    }

    return {
      url: session.url,
      sessionId: session.id,
    };
  }

  async createPortalSession(input: CreatePortalInput): Promise<{ url: string }> {
    const stripe = getStripeClient();
    const session = await stripe.billingPortal.sessions.create({
      customer: input.customerId,
      return_url: input.returnUrl,
    });
    return { url: session.url };
  }

  async updateSubscriptionSeats(input: UpdateSeatsInput): Promise<UpdateSeatsOutput> {
    const stripe = getStripeClient();
    const totalSeats = clampBusinessSeats(input.totalSeats);
    const extraSeats = Math.max(0, totalSeats - BUSINESS_INCLUDED_SEATS);

    const sub = await stripe.subscriptions.retrieve(input.subscriptionId);

    // Determine active billing interval from existing subscription items
    let activeInterval: BillingInterval = input.interval;
    let existingSeatItem = sub.items.data.find((it) => {
      if (input.existingSeatItemId && it.id === input.existingSeatItemId) return true;
      const match = identifyStripePriceId(it.price?.id);
      return match?.kind === 'business_seat';
    });

    for (const item of sub.items.data) {
      const match = identifyStripePriceId(item.price?.id);
      if (match?.kind === 'business_base') {
        activeInterval = match.interval;
      }
    }

    const seatPriceId = getExtraSeatPriceId(activeInterval);
    if (!seatPriceId && extraSeats > 0) {
      throw new Error(`Stripe extra-seat price ID not configured for ${activeInterval}.`);
    }

    if (extraSeats === 0) {
      if (existingSeatItem) {
        await stripe.subscriptionItems.del(existingSeatItem.id, {
          proration_behavior: 'create_prorations',
        });
      }
      return { seatsPurchased: BUSINESS_INCLUDED_SEATS, seatItemId: null };
    }

    if (existingSeatItem) {
      const updated = await stripe.subscriptionItems.update(existingSeatItem.id, {
        quantity: extraSeats,
        proration_behavior: 'create_prorations',
      });
      return { seatsPurchased: totalSeats, seatItemId: updated.id };
    }

    const created = await stripe.subscriptionItems.create({
      subscription: sub.id,
      price: seatPriceId,
      quantity: extraSeats,
      proration_behavior: 'create_prorations',
    });
    existingSeatItem = created;
    return { seatsPurchased: totalSeats, seatItemId: existingSeatItem.id };
  }

  async retrieveCheckoutSession(
    sessionId: string
  ): Promise<NormalizedSubscriptionSnapshot | null> {
    const stripe = getStripeClient();
    const session = await stripe.checkout.sessions.retrieve(sessionId, {
      expand: ['subscription'],
    });
    if (session.mode !== 'subscription' || !session.subscription) {
      return null;
    }

    const sub =
      typeof session.subscription === 'string'
        ? await stripe.subscriptions.retrieve(session.subscription)
        : session.subscription;

    const orgId =
      session.metadata?.organizationId ||
      session.client_reference_id ||
      sub.metadata?.organizationId ||
      null;

    return normalizeStripeSubscription(sub, orgId);
  }

  async verifyAndParseWebhook(
    rawBody: string,
    signature: string
  ): Promise<NormalizedBillingEvent> {
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!webhookSecret) {
      throw new Error('STRIPE_WEBHOOK_SECRET is not configured.');
    }

    const stripe = getStripeClient();
    const event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);

    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session;
        const subId = asStringId(session.subscription);
        const orgId =
          session.metadata?.organizationId || session.client_reference_id || null;

        if (!subId) {
          return {
            id: event.id,
            provider: 'stripe',
            type: event.type,
            kind: 'ignored',
            organizationId: orgId,
          };
        }

        const sub = await stripe.subscriptions.retrieve(subId);
        const snapshot = normalizeStripeSubscription(sub, orgId);
        return {
          id: event.id,
          provider: 'stripe',
          type: event.type,
          kind: 'subscription_sync',
          snapshot,
          rawSummary: { sessionId: session.id, subscriptionId: subId },
        };
      }

      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted': {
        const sub = event.data.object as Stripe.Subscription;
        const snapshot = normalizeStripeSubscription(sub);
        return {
          id: event.id,
          provider: 'stripe',
          type: event.type,
          kind: 'subscription_sync',
          snapshot,
          rawSummary: {
            subscriptionId: sub.id,
            status: sub.status,
            cancelAtPeriodEnd: sub.cancel_at_period_end,
          },
        };
      }

      case 'invoice.payment_failed': {
        const inv = event.data.object as Stripe.Invoice;
        const { subscriptionId, organizationId } = extractInvoiceSubscriptionInfo(inv);
        return {
          id: event.id,
          provider: 'stripe',
          type: event.type,
          kind: 'payment_failed',
          organizationId,
          customerId: asStringId(inv.customer),
          subscriptionId,
          rawSummary: { invoiceId: inv.id, attemptCount: inv.attempt_count },
        };
      }

      case 'invoice.payment_succeeded':
      case 'invoice.paid': {
        const inv = event.data.object as Stripe.Invoice;
        const { subscriptionId, organizationId } = extractInvoiceSubscriptionInfo(inv);
        return {
          id: event.id,
          provider: 'stripe',
          type: event.type,
          kind: 'payment_succeeded',
          organizationId,
          customerId: asStringId(inv.customer),
          subscriptionId,
          rawSummary: { invoiceId: inv.id },
        };
      }

      default:
        return {
          id: event.id,
          provider: 'stripe',
          type: event.type,
          kind: 'ignored',
        };
    }
  }
}

let activeProvider: BillingProvider | null = null;

export function getBillingProvider(): BillingProvider {
  if (!activeProvider) {
    activeProvider = new StripeBillingProvider();
  }
  return activeProvider;
}

/** For tests (swappable billing adapter verification). */
export function setBillingProviderForTests(provider: BillingProvider | null): void {
  activeProvider = provider;
}
