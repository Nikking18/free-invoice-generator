export type PaidPlan = 'pro' | 'business';
export type BillingInterval = 'month' | 'year';
export type DodoEnvironment = 'live_mode' | 'test_mode';

export const BUSINESS_INCLUDED_SEATS = 3;
export const BUSINESS_EXTRA_SEAT_MONTHLY_CENTS = 700; // $7.00 / extra seat / mo
export const BUSINESS_EXTRA_SEAT_YEARLY_CENTS = 6000; // $60.00 / extra seat / yr ($5/mo)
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
    monthlyCents: 1500, // $15.00 / mo
    yearlyCents: 14400, // $144.00 / yr ($12/mo, 20% off)
    includedSeats: 1,
  },
  business: {
    monthlyCents: 3500, // $35.00 / mo (includes 3 seats)
    yearlyCents: 33600, // $336.00 / yr ($28/mo, 20% off, includes 3 seats)
    includedSeats: BUSINESS_INCLUDED_SEATS,
    extraSeatMonthlyCents: BUSINESS_EXTRA_SEAT_MONTHLY_CENTS,
    extraSeatYearlyCents: BUSINESS_EXTRA_SEAT_YEARLY_CENTS,
  },
};

export interface DodoProductCatalog {
  proMonthly: string;
  proYearly: string;
  businessBaseMonthly: string;
  businessBaseYearly: string;
  businessSeatMonthly: string;
  businessSeatYearly: string;
}

export function getDodoEnvironment(): DodoEnvironment {
  const isVercelProd = process.env.VERCEL_ENV?.trim().toLowerCase() === 'production';
  const raw = process.env.DODO_PAYMENTS_ENVIRONMENT?.trim().toLowerCase();
  if (raw === 'test_mode' || raw === 'test') {
    if (isVercelProd) {
      throw new Error(
        'DODO_PAYMENTS_ENVIRONMENT cannot be test_mode in production (VERCEL_ENV=production).'
      );
    }
    return 'test_mode';
  }
  if (raw === 'live_mode' || raw === 'live') return 'live_mode';
  return process.env.NODE_ENV === 'production' || isVercelProd ? 'live_mode' : 'test_mode';
}

export function getDodoProductCatalog(): DodoProductCatalog {
  return {
    proMonthly: process.env.DODO_PRODUCT_PRO_MONTHLY?.trim() || '',
    proYearly: process.env.DODO_PRODUCT_PRO_YEARLY?.trim() || '',
    businessBaseMonthly: process.env.DODO_PRODUCT_BUSINESS_BASE_MONTHLY?.trim() || '',
    businessBaseYearly: process.env.DODO_PRODUCT_BUSINESS_BASE_YEARLY?.trim() || '',
    businessSeatMonthly: process.env.DODO_ADDON_BUSINESS_SEAT_MONTHLY?.trim() || '',
    businessSeatYearly: process.env.DODO_ADDON_BUSINESS_SEAT_YEARLY?.trim() || '',
  };
}

export function isDodoCatalogConfigured(): boolean {
  const c = getDodoProductCatalog();
  return Boolean(
    process.env.DODO_PAYMENTS_API_KEY?.trim() &&
      c.proMonthly &&
      c.proYearly &&
      c.businessBaseMonthly &&
      c.businessBaseYearly &&
      c.businessSeatMonthly &&
      c.businessSeatYearly
  );
}

export function getBaseProductId(plan: PaidPlan, interval: BillingInterval): string {
  const c = getDodoProductCatalog();
  if (plan === 'pro') {
    return interval === 'year' ? c.proYearly : c.proMonthly;
  }
  return interval === 'year' ? c.businessBaseYearly : c.businessBaseMonthly;
}

export function getExtraSeatAddonId(interval: BillingInterval): string {
  const c = getDodoProductCatalog();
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

export function identifyDodoProductId(
  id: string | null | undefined
):
  | { kind: 'pro'; interval: BillingInterval }
  | { kind: 'business_base'; interval: BillingInterval }
  | { kind: 'business_seat'; interval: BillingInterval }
  | null {
  if (!id) return null;
  const c = getDodoProductCatalog();
  if (id === c.proMonthly) return { kind: 'pro', interval: 'month' };
  if (id === c.proYearly) return { kind: 'pro', interval: 'year' };
  if (id === c.businessBaseMonthly) return { kind: 'business_base', interval: 'month' };
  if (id === c.businessBaseYearly) return { kind: 'business_base', interval: 'year' };
  if (id === c.businessSeatMonthly) return { kind: 'business_seat', interval: 'month' };
  if (id === c.businessSeatYearly) return { kind: 'business_seat', interval: 'year' };
  return null;
}
