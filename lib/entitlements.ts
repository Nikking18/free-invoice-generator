import type { PdfTemplateStyle } from './types';

/**
 * Plan rules — the ONLY place tier limits live.
 * The server PDF route, the UI, and (later) billing all read from here.
 */
export type Plan = 'guest' | 'free' | 'pro' | 'business';

export interface PdfLimit {
  count: number;
  per: 'day' | 'month';
}

export interface CloudLimits {
  maxInvoices: number;
  maxClients: number;
  maxItems: number;
}

// Matches Dodo's IP-gated 7-day Pro trial (PAID_TRIAL_DAYS in lib/billing/retention.ts).
export const PRO_TRIAL_DAYS = 7;

export const FREE_CLOUD_LIMITS: Readonly<CloudLimits> = Object.freeze({
  maxInvoices: 25,
  maxClients: 5,
  maxItems: 10,
});

export interface Entitlement {
  /** null = unlimited */
  pdfLimit: PdfLimit | null;
  watermark: boolean;
  /** Whether the custom logo may appear on exported PDFs (preview is always allowed). */
  logoOnExport: boolean;
  templates: readonly PdfTemplateStyle[];
  cloud: false | 'limited' | true;
  /** Non-null only for plans with bounded cloud storage ('free'). */
  cloudLimits: CloudLimits | null;
  email: boolean;
  whatsapp: boolean;
  seatsIncluded: number;
}

export const BASIC_TEMPLATES: readonly PdfTemplateStyle[] = ['classic', 'minimal', 'compact'];
export const PRO_TEMPLATES: readonly PdfTemplateStyle[] = ['modern', 'bold'];
const ALL_TEMPLATES: readonly PdfTemplateStyle[] = [...BASIC_TEMPLATES, ...PRO_TEMPLATES];

export const ENTITLEMENTS: Record<Plan, Entitlement> = {
  guest: {
    pdfLimit: { count: 2, per: 'day' },
    watermark: true,
    logoOnExport: false,
    templates: BASIC_TEMPLATES,
    cloud: false,
    cloudLimits: null,
    email: false,
    whatsapp: false,
    seatsIncluded: 1,
  },
  free: {
    pdfLimit: { count: 10, per: 'month' },
    watermark: false,
    logoOnExport: false,
    templates: BASIC_TEMPLATES,
    cloud: 'limited',
    cloudLimits: FREE_CLOUD_LIMITS,
    email: false,
    whatsapp: false,
    seatsIncluded: 1,
  },
  pro: {
    pdfLimit: null,
    watermark: false,
    logoOnExport: true,
    templates: ALL_TEMPLATES,
    cloud: true,
    cloudLimits: null,
    email: true,
    whatsapp: true,
    seatsIncluded: 1,
  },
  business: {
    pdfLimit: null,
    watermark: false,
    logoOnExport: true,
    templates: ALL_TEMPLATES,
    cloud: true,
    cloudLimits: null,
    email: true,
    whatsapp: true,
    seatsIncluded: 3,
  },
};

export function getEntitlements(plan: Plan): Entitlement {
  return ENTITLEMENTS[plan];
}

export function isTemplateAllowed(plan: Plan, style: PdfTemplateStyle | undefined): boolean {
  if (!style) return true;
  return ENTITLEMENTS[plan].templates.includes(style);
}

/** Pick the template that will actually be rendered for a plan (falls back to Classic). */
export function resolveTemplate(plan: Plan, style: PdfTemplateStyle | undefined): PdfTemplateStyle {
  return style && isTemplateAllowed(plan, style) ? style : 'classic';
}

export function isProTemplate(style: PdfTemplateStyle): boolean {
  return PRO_TEMPLATES.includes(style);
}

export interface OrgEntitlementInput {
  plan: 'free' | 'pro' | 'business';
  subscriptionStatus: 'active' | 'trialing' | 'past_due' | 'canceled';
  trialEndsAt?: Date | string | null;
  gracePeriodEndsAt?: Date | string | null;
}

/** Alias matching stage2_backend_plan.md Section 3.1. */
export type OrgPlanState = OrgEntitlementInput;

export interface TrialInfo {
  active: boolean;
  expired: boolean;
  endsAt: string | null;
  daysRemaining: number;
}

/**
 * Resolve the effective plan dynamically from workspace billing/trial state.
 * Requires zero cron jobs: the exact millisecond trialEndsAt passes, the org drops
 * cleanly back to 'free' with zero data deletion.
 */
export function getEffectivePlan(
  org: OrgEntitlementInput | null | undefined,
  now: Date = new Date()
): Plan {
  if (!org) return 'guest';
  if (org.plan === 'free') return 'free';

  if (org.subscriptionStatus === 'active') {
    return org.plan;
  }

  if (org.subscriptionStatus === 'trialing') {
    const endsAt = org.trialEndsAt ? new Date(org.trialEndsAt) : null;
    if (endsAt && !Number.isNaN(endsAt.getTime()) && endsAt.getTime() > now.getTime()) {
      return org.plan;
    }
    return 'free';
  }

  if (org.subscriptionStatus === 'past_due') {
    // Stage 3 ready: honor failed-payment grace period
    const graceEnd = org.gracePeriodEndsAt ? new Date(org.gracePeriodEndsAt) : null;
    if (graceEnd && !Number.isNaN(graceEnd.getTime()) && graceEnd.getTime() > now.getTime()) {
      return org.plan;
    }
    return 'free';
  }

  return 'free'; // 'canceled'
}

export function getTrialInfo(
  org: OrgEntitlementInput | null | undefined,
  now: Date = new Date()
): TrialInfo {
  if (!org || org.subscriptionStatus !== 'trialing' || !org.trialEndsAt) {
    return { active: false, expired: false, endsAt: null, daysRemaining: 0 };
  }
  const endsAt = new Date(org.trialEndsAt);
  if (Number.isNaN(endsAt.getTime())) {
    return { active: false, expired: false, endsAt: null, daysRemaining: 0 };
  }
  const diffMs = endsAt.getTime() - now.getTime();
  if (diffMs > 0) {
    return {
      active: true,
      expired: false,
      endsAt: endsAt.toISOString(),
      daysRemaining: Math.max(1, Math.ceil(diffMs / 86_400_000)),
    };
  }
  return { active: false, expired: true, endsAt: endsAt.toISOString(), daysRemaining: 0 };
}
