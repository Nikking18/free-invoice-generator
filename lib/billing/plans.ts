export type PaidPlan = 'pro' | 'business';
export type BillingInterval = 'month' | 'year';

export const BUSINESS_INCLUDED_SEATS = 3;
export const MAX_BUSINESS_SEATS = 100;
export const BILLING_GRACE_PERIOD_DAYS = 7;

export interface PlanPricing {
  monthlyCents: number;
  yearlyCents: number;
  includedSeats: number;
  extraSeatMonthlyCents?: number;
  extraSeatYearlyCents?: number;
}

export const PLAN_PRICING: Record<PaidPlan, PlanPricing> = {
  pro: {
    monthlyCents: 1000, // $10.00 / mo
    yearlyCents: 9600, // $96.00 / yr ($8/mo, 20% off)
    includedSeats: 1,
  },
  business: {
    monthlyCents: 1999, // $19.99 / mo (includes 3 seats)
    yearlyCents: 19200, // $192.00 / yr ($16/mo, 20% off, includes 3 seats)
    includedSeats: BUSINESS_INCLUDED_SEATS,
    extraSeatMonthlyCents: 499, // $4.99 / extra seat / mo
    extraSeatYearlyCents: 4800, // $48.00 / extra seat / yr ($4/mo)
  },
};

export interface StripePriceCatalog {
  proMonthly: string;
  proYearly: string;
  businessBaseMonthly: string;
  businessBaseYearly: string;
  businessSeatMonthly: string;
  businessSeatYearly: string;
}

export function getStripePriceCatalog(): StripePriceCatalog {
  return {
    proMonthly: process.env.STRIPE_PRICE_PRO_MONTHLY?.trim() || '',
    proYearly: process.env.STRIPE_PRICE_PRO_YEARLY?.trim() || '',
    businessBaseMonthly: process.env.STRIPE_PRICE_BUSINESS_BASE_MONTHLY?.trim() || '',
    businessBaseYearly: process.env.STRIPE_PRICE_BUSINESS_BASE_YEARLY?.trim() || '',
    businessSeatMonthly: process.env.STRIPE_PRICE_BUSINESS_SEAT_MONTHLY?.trim() || '',
    businessSeatYearly: process.env.STRIPE_PRICE_BUSINESS_SEAT_YEARLY?.trim() || '',
  };
}

export function isStripeCatalogConfigured(): boolean {
  const c = getStripePriceCatalog();
  return Boolean(
    process.env.STRIPE_SECRET_KEY &&
      c.proMonthly &&
      c.proYearly &&
      c.businessBaseMonthly &&
      c.businessBaseYearly &&
      c.businessSeatMonthly &&
      c.businessSeatYearly
  );
}

export function getBasePriceId(plan: PaidPlan, interval: BillingInterval): string {
  const c = getStripePriceCatalog();
  if (plan === 'pro') {
    return interval === 'year' ? c.proYearly : c.proMonthly;
  }
  return interval === 'year' ? c.businessBaseYearly : c.businessBaseMonthly;
}

export function getExtraSeatPriceId(interval: BillingInterval): string {
  const c = getStripePriceCatalog();
  return interval === 'year' ? c.businessSeatYearly : c.businessSeatMonthly;
}

export function clampBusinessSeats(seats?: number): number {
  if (!Number.isFinite(seats)) return BUSINESS_INCLUDED_SEATS;
  const rounded = Math.floor(seats!);
  return Math.max(BUSINESS_INCLUDED_SEATS, Math.min(MAX_BUSINESS_SEATS, rounded));
}

export function computePlanCostCents(
  plan: PaidPlan,
  interval: BillingInterval,
  seats = BUSINESS_INCLUDED_SEATS
): {
  baseCents: number;
  extraSeats: number;
  extraSeatsCents: number;
  totalCents: number;
  effectiveMonthlyCents: number;
} {
  if (plan === 'pro') {
    const totalCents =
      interval === 'year' ? PLAN_PRICING.pro.yearlyCents : PLAN_PRICING.pro.monthlyCents;
    return {
      baseCents: totalCents,
      extraSeats: 0,
      extraSeatsCents: 0,
      totalCents,
      effectiveMonthlyCents: interval === 'year' ? Math.round(totalCents / 12) : totalCents,
    };
  }

  const normalizedSeats = clampBusinessSeats(seats);
  const extraSeats = Math.max(0, normalizedSeats - BUSINESS_INCLUDED_SEATS);
  const baseCents =
    interval === 'year'
      ? PLAN_PRICING.business.yearlyCents
      : PLAN_PRICING.business.monthlyCents;
  const unitExtraCents =
    interval === 'year'
      ? PLAN_PRICING.business.extraSeatYearlyCents!
      : PLAN_PRICING.business.extraSeatMonthlyCents!;
  const extraSeatsCents = extraSeats * unitExtraCents;
  const totalCents = baseCents + extraSeatsCents;

  return {
    baseCents,
    extraSeats,
    extraSeatsCents,
    totalCents,
    effectiveMonthlyCents: interval === 'year' ? Math.round(totalCents / 12) : totalCents,
  };
}

export function formatUsdCents(cents: number): string {
  const dollars = cents / 100;
  return Number.isInteger(dollars) ? `$${dollars}` : `$${dollars.toFixed(2)}`;
}

export function identifyStripePriceId(
  priceId: string | null | undefined
):
  | { kind: 'pro'; interval: BillingInterval }
  | { kind: 'business_base'; interval: BillingInterval }
  | { kind: 'business_seat'; interval: BillingInterval }
  | null {
  if (!priceId) return null;
  const c = getStripePriceCatalog();
  if (priceId === c.proMonthly) return { kind: 'pro', interval: 'month' };
  if (priceId === c.proYearly) return { kind: 'pro', interval: 'year' };
  if (priceId === c.businessBaseMonthly) return { kind: 'business_base', interval: 'month' };
  if (priceId === c.businessBaseYearly) return { kind: 'business_base', interval: 'year' };
  if (priceId === c.businessSeatMonthly) return { kind: 'business_seat', interval: 'month' };
  if (priceId === c.businessSeatYearly) return { kind: 'business_seat', interval: 'year' };
  return null;
}
