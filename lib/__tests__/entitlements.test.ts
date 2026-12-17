import { describe, expect, it } from 'vitest';
import {
  ENTITLEMENTS,
  FREE_CLOUD_LIMITS,
  getEffectivePlan,
  getEntitlements,
  getTrialInfo,
  isProTemplate,
  isTemplateAllowed,
  PRO_TRIAL_DAYS,
  resolveTemplate,
} from '../entitlements';

describe('entitlements', () => {
  it('guest: 2 PDFs/day, watermarked, no logo on export', () => {
    const e = getEntitlements('guest');
    expect(e.pdfLimit).toEqual({ count: 2, per: 'day' });
    expect(e.watermark).toBe(true);
    expect(e.logoOnExport).toBe(false);
    expect(e.cloudLimits).toBeNull();
  });

  it('free account: 10 PDFs/month, no watermark, no logo on export, 25/5/10 cloud limits', () => {
    const e = getEntitlements('free');
    expect(e.pdfLimit).toEqual({ count: 10, per: 'month' });
    expect(e.watermark).toBe(false);
    expect(e.logoOnExport).toBe(false);
    expect(e.cloud).toBe('limited');
    expect(e.cloudLimits).toEqual({ maxInvoices: 25, maxClients: 5, maxItems: 10 });
    expect(e.cloudLimits).toEqual(FREE_CLOUD_LIMITS);
  });

  it('pro & business: unlimited, logo, email and WhatsApp', () => {
    for (const plan of ['pro', 'business'] as const) {
      const e = getEntitlements(plan);
      expect(e.pdfLimit).toBeNull();
      expect(e.watermark).toBe(false);
      expect(e.logoOnExport).toBe(true);
      expect(e.cloudLimits).toBeNull();
      expect(e.email).toBe(true);
      expect(e.whatsapp).toBe(true);
    }
    expect(ENTITLEMENTS.business.seatsIncluded).toBe(3);
  });

  it('Modern & Bold are Pro templates; the 3 existing templates stay available to everyone', () => {
    expect(isProTemplate('modern')).toBe(true);
    expect(isProTemplate('bold')).toBe(true);
    for (const style of ['classic', 'minimal', 'compact'] as const) {
      expect(isTemplateAllowed('guest', style)).toBe(true);
      expect(isTemplateAllowed('free', style)).toBe(true);
    }
    expect(isTemplateAllowed('guest', 'modern')).toBe(false);
    expect(isTemplateAllowed('pro', 'bold')).toBe(true);
  });

  it('falls back to Classic when a plan cannot use the requested template', () => {
    expect(resolveTemplate('guest', 'bold')).toBe('classic');
    expect(resolveTemplate('guest', 'minimal')).toBe('minimal');
    expect(resolveTemplate('business', 'modern')).toBe('modern');
    expect(resolveTemplate('free', undefined)).toBe('classic');
  });

  it('resolves effective plan for guest, free, and active pro trial', () => {
    const now = new Date('2026-06-01T12:00:00.000Z');
    expect(PRO_TRIAL_DAYS).toBe(30);
    expect(getEffectivePlan(null, now)).toBe('guest');
    expect(getEffectivePlan(undefined, now)).toBe('guest');
    expect(getEffectivePlan({ plan: 'free', subscriptionStatus: 'active' }, now)).toBe('free');

    const activeTrialOrg = {
      plan: 'pro' as const,
      subscriptionStatus: 'trialing' as const,
      trialEndsAt: new Date(now.getTime() + 10_000),
    };
    expect(getEffectivePlan(activeTrialOrg, now)).toBe('pro');
    const proEnt = getEntitlements(getEffectivePlan(activeTrialOrg, now));
    expect(proEnt.logoOnExport).toBe(true);
    expect(proEnt.pdfLimit).toBeNull();
    expect(proEnt.templates).toContain('modern');
    expect(proEnt.templates).toContain('bold');

    const trialInfo = getTrialInfo(activeTrialOrg, now);
    expect(trialInfo.active).toBe(true);
    expect(trialInfo.expired).toBe(false);
    expect(trialInfo.daysRemaining).toBe(1);
  });

  it('drops expired pro trial cleanly back to free at exact boundary and after', () => {
    const now = new Date('2026-07-01T12:00:00.000Z');

    const exactBoundary = {
      plan: 'pro' as const,
      subscriptionStatus: 'trialing' as const,
      trialEndsAt: now,
    };
    expect(getEffectivePlan(exactBoundary, now)).toBe('free');
    expect(getTrialInfo(exactBoundary, now)).toEqual({
      active: false,
      expired: true,
      endsAt: now.toISOString(),
      daysRemaining: 0,
    });

    const pastExpiry = {
      plan: 'pro' as const,
      subscriptionStatus: 'trialing' as const,
      trialEndsAt: new Date(now.getTime() - 1),
    };
    expect(getEffectivePlan(pastExpiry, now)).toBe('free');
    expect(getTrialInfo(pastExpiry, now).expired).toBe(true);
    expect(getTrialInfo(pastExpiry, now).daysRemaining).toBe(0);
  });

  it('honors past_due grace period and drops canceled subscriptions to free', () => {
    const now = new Date('2026-07-01T12:00:00.000Z');
    expect(
      getEffectivePlan(
        {
          plan: 'pro',
          subscriptionStatus: 'past_due',
          gracePeriodEndsAt: new Date(now.getTime() + 3_600_000),
        },
        now
      )
    ).toBe('pro');

    expect(
      getEffectivePlan(
        {
          plan: 'pro',
          subscriptionStatus: 'past_due',
          gracePeriodEndsAt: new Date(now.getTime() - 1_000),
        },
        now
      )
    ).toBe('free');

    expect(
      getEffectivePlan(
        {
          plan: 'business',
          subscriptionStatus: 'canceled',
        },
        now
      )
    ).toBe('free');
  });
});
