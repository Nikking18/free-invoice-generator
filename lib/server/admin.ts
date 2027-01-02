import {
  BUSINESS_EXTRA_SEAT_MONTHLY_CENTS,
  BUSINESS_EXTRA_SEAT_YEARLY_CENTS,
  BUSINESS_INCLUDED_SEATS,
  PLAN_PRICING,
} from '../billing/plans';
import { getEffectivePlan, type OrgEntitlementInput } from '../entitlements';
import { ApiError } from './http';
import {
  getAuthenticatedIdentity,
  type AuthenticatedIdentity,
} from './session';

export const SUPER_ADMIN_EMAIL = 'nikhilkhanpara@gmail.com';

/**
 * Parses comma-separated allowlist of founder admin email addresses from ADMIN_EMAILS,
 * strictly constrained to SUPER_ADMIN_EMAIL.
 * Fail-closed: if ADMIN_EMAILS is empty or does not include SUPER_ADMIN_EMAIL,
 * zero accounts have admin privileges.
 */
export function getAdminEmails(): string[] {
  const raw = process.env.ADMIN_EMAILS || '';
  const configured = raw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.length > 3 && e.includes('@'));

  return configured.includes(SUPER_ADMIN_EMAIL) ? [SUPER_ADMIN_EMAIL] : [];
}

export function isAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  if (normalized !== SUPER_ADMIN_EMAIL) return false;
  const allowlist = getAdminEmails();
  if (allowlist.length === 0) return false;
  return allowlist.includes(normalized);
}

export async function requireAdminContext(
  req: Request
): Promise<AuthenticatedIdentity> {
  const identity = await getAuthenticatedIdentity(req);
  if (!identity) {
    throw new ApiError(401, 'unauthorized', 'Please sign in to access the Founder Admin Panel.');
  }
  if (!identity.user.emailVerified || !isAdminEmail(identity.user.email)) {
    throw new ApiError(403, 'forbidden', 'Founder admin privileges are required for this page.');
  }
  return identity;
}

/** Strict sole Super Admin guard for `/api/admin/*` routes. */
export const requireSuperAdmin = requireAdminContext;

export interface OrgMrrInput extends OrgEntitlementInput {
  billingInterval: 'month' | 'year' | null;
  seatsPurchased: number;
  billingSubscriptionId: string | null;
}

/**
 * Estimates monthly recurring revenue (USD cents) for a paying workspace.
 * Excludes Free accounts, 7-day Trials, comped orgs without a paid subscription,
 * canceled subscriptions, and expired past-due grace windows.
 */
export function estimateOrgMrrCents(
  org: OrgMrrInput,
  now: Date = new Date()
): number {
  if (!org.billingSubscriptionId) return 0;
  if (org.subscriptionStatus === 'trialing' || org.subscriptionStatus === 'canceled') {
    return 0;
  }

  const effective = getEffectivePlan(org, now);
  const isYearly = org.billingInterval === 'year';

  if (effective === 'pro') {
    return isYearly
      ? Math.round(PLAN_PRICING.pro.yearlyCents / 12)
      : PLAN_PRICING.pro.monthlyCents;
  }

  if (effective === 'business') {
    const base = isYearly
      ? Math.round(PLAN_PRICING.business.yearlyCents / 12)
      : PLAN_PRICING.business.monthlyCents;
    const extraSeats = Math.max(0, (org.seatsPurchased || BUSINESS_INCLUDED_SEATS) - BUSINESS_INCLUDED_SEATS);
    const perSeat = isYearly
      ? Math.round(BUSINESS_EXTRA_SEAT_YEARLY_CENTS / 12)
      : BUSINESS_EXTRA_SEAT_MONTHLY_CENTS;
    return base + extraSeats * perSeat;
  }

  return 0;
}
