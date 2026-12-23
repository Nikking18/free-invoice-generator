import type { BillingInterval, PaidPlan } from './plans';

export type BillingProviderName = 'dodo' | 'paddle';

export interface CreateCheckoutInput {
  organizationId: string;
  plan: PaidPlan;
  interval: BillingInterval;
  seats?: number;
  customerEmail: string;
  existingCustomerId?: string | null;
  discountCode?: string | null;
  promoSource?: string | null;
  trialPeriodDays?: number;
  trialUserId?: string | null;
  trialIpHash?: string | null;
  successUrl: string;
  cancelUrl: string;
}

export interface CreateCheckoutOutput {
  url: string;
  sessionId: string;
}

export interface CreatePortalInput {
  customerId: string;
  returnUrl: string;
}

export interface UpdateSeatsInput {
  subscriptionId: string;
  interval: BillingInterval;
  totalSeats: number;
  existingSeatItemId?: string | null;
}

export interface UpdateSeatsOutput {
  seatsPurchased: number;
  seatItemId: string | null;
}

export interface NormalizedSubscriptionSnapshot {
  provider: BillingProviderName;
  organizationId: string | null;
  customerId: string | null;
  subscriptionId: string | null;
  /** Original provider subscription ID preserved even on canceled/expired snapshots for stale-event guards. */
  sourceSubscriptionId?: string | null;
  plan: 'free' | 'pro' | 'business';
  subscriptionStatus: 'active' | 'trialing' | 'past_due' | 'canceled' | 'pending';
  billingInterval: BillingInterval | null;
  seatsPurchased: number;
  seatItemId: string | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  /** Non-null while a card-upfront Dodo free trial is still in its unpaid window. */
  trialEndsAt?: Date | null;
  /** Preserved from checkout metadata when a 7-day card-upfront trial activates. */
  trialApplied?: boolean;
  trialUserId?: string | null;
  trialIpHash?: string | null;
}

export type NormalizedBillingEvent =
  | {
      id: string;
      provider: BillingProviderName;
      type: string;
      kind: 'subscription_sync';
      snapshot: NormalizedSubscriptionSnapshot;
      eventTimestamp?: Date | null;
      rawSummary?: Record<string, unknown>;
    }
  | {
      id: string;
      provider: BillingProviderName;
      type: string;
      kind: 'payment_failed';
      organizationId: string | null;
      customerId: string | null;
      subscriptionId: string | null;
      eventTimestamp?: Date | null;
      rawSummary?: Record<string, unknown>;
    }
  | {
      id: string;
      provider: BillingProviderName;
      type: string;
      kind: 'payment_succeeded';
      organizationId: string | null;
      customerId: string | null;
      subscriptionId: string | null;
      eventTimestamp?: Date | null;
      rawSummary?: Record<string, unknown>;
    }
  | {
      id: string;
      provider: BillingProviderName;
      type: string;
      kind: 'ignored';
      organizationId?: string | null;
      eventTimestamp?: Date | null;
      rawSummary?: Record<string, unknown>;
    };

export interface CancelSubscriptionInput {
  subscriptionId: string;
  cancelAtPeriodEnd: boolean;
  feedback?: string;
  comment?: string;
}

export interface ApplyDiscountInput {
  subscriptionId: string;
  discountCode: string;
}

export interface BillingProvider {
  readonly providerName: BillingProviderName;
  isConfigured(): boolean;
  createCheckoutSession(input: CreateCheckoutInput): Promise<CreateCheckoutOutput>;
  createPortalSession(input: CreatePortalInput): Promise<{ url: string }>;
  updateSubscriptionSeats(input: UpdateSeatsInput): Promise<UpdateSeatsOutput>;
  cancelSubscriptionAtPeriodEnd(
    input: CancelSubscriptionInput
  ): Promise<NormalizedSubscriptionSnapshot>;
  applySubscriptionDiscount(input: ApplyDiscountInput): Promise<void>;
  retrieveCheckoutSession(sessionId: string): Promise<NormalizedSubscriptionSnapshot | null>;
  verifyAndParseWebhook(
    rawBody: string,
    headers: Headers | Record<string, string>
  ): Promise<NormalizedBillingEvent>;
}
