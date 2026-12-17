import { afterEach, describe, expect, it } from 'vitest';
import { estimateOrgMrrCents, isAdminEmail } from '../server/admin';

describe('Founder Admin Panel: allowlist & MRR calculations', () => {
  const originalAdminEmails = process.env.ADMIN_EMAILS;

  afterEach(() => {
    if (originalAdminEmails === undefined) {
      delete process.env.ADMIN_EMAILS;
    } else {
      process.env.ADMIN_EMAILS = originalAdminEmails;
    }
  });

  it('enforces fail-closed ADMIN_EMAILS allowlist case-insensitively', () => {
    delete process.env.ADMIN_EMAILS;
    expect(isAdminEmail('founder@example.com')).toBe(false);

    process.env.ADMIN_EMAILS = 'Nikhil@Example.com, support@striipz.com ';
    expect(isAdminEmail('nikhil@example.com')).toBe(true);
    expect(isAdminEmail('SUPPORT@STRIIPZ.COM')).toBe(true);
    expect(isAdminEmail('random@customer.com')).toBe(false);
    expect(isAdminEmail('')).toBe(false);
    expect(isAdminEmail(null)).toBe(false);
  });

  it('computes accurate MRR across Free, Trial, Pro, Business, and Extra Seats', () => {
    const now = new Date('2026-12-17T12:00:00Z');

    // Free -> $0
    expect(
      estimateOrgMrrCents(
        {
          plan: 'free',
          subscriptionStatus: 'active',
          billingInterval: null,
          seatsPurchased: 1,
          billingSubscriptionId: null,
        },
        now
      )
    ).toBe(0);

    // 30-day Pro trial -> $0 MRR
    expect(
      estimateOrgMrrCents(
        {
          plan: 'pro',
          subscriptionStatus: 'trialing',
          trialEndsAt: new Date('2027-01-10T00:00:00Z'),
          billingInterval: null,
          seatsPurchased: 1,
          billingSubscriptionId: null,
        },
        now
      )
    ).toBe(0);

    // Pro Monthly -> $10.00 (1000 cents)
    expect(
      estimateOrgMrrCents(
        {
          plan: 'pro',
          subscriptionStatus: 'active',
          billingInterval: 'month',
          seatsPurchased: 1,
          billingSubscriptionId: 'sub_pro_m',
        },
        now
      )
    ).toBe(1000);

    // Pro Yearly -> $8.00/mo (800 cents)
    expect(
      estimateOrgMrrCents(
        {
          plan: 'pro',
          subscriptionStatus: 'active',
          billingInterval: 'year',
          seatsPurchased: 1,
          billingSubscriptionId: 'sub_pro_y',
        },
        now
      )
    ).toBe(800);

    // Business Monthly (5 seats = 3 incl. $19.99 + 2 extra * $4.99 = $29.97 -> 2997 cents)
    expect(
      estimateOrgMrrCents(
        {
          plan: 'business',
          subscriptionStatus: 'active',
          billingInterval: 'month',
          seatsPurchased: 5,
          billingSubscriptionId: 'sub_biz_m',
        },
        now
      )
    ).toBe(2997);

    // Business Yearly (5 seats = $16 + 2 * $4 = $24/mo -> 2400 cents)
    expect(
      estimateOrgMrrCents(
        {
          plan: 'business',
          subscriptionStatus: 'active',
          billingInterval: 'year',
          seatsPurchased: 5,
          billingSubscriptionId: 'sub_biz_y',
        },
        now
      )
    ).toBe(2400);
  });
});
