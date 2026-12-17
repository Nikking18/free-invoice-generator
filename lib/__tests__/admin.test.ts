import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  estimateOrgMrrCents,
  getAdminEmails,
  isAdminEmail,
  requireAdminContext,
  SUPER_ADMIN_EMAIL,
} from '../server/admin';
import * as sessionMod from '../server/session';
import { ApiError } from '../server/http';

describe('Founder Admin Panel: sole Super Admin lockdown & MRR calculations', () => {
  const originalAdminEmails = process.env.ADMIN_EMAILS;

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalAdminEmails === undefined) {
      delete process.env.ADMIN_EMAILS;
    } else {
      process.env.ADMIN_EMAILS = originalAdminEmails;
    }
  });

  it('locks admin allowlist strictly to SUPER_ADMIN_EMAIL and rejects all other emails including support@striipz.com', () => {
    expect(SUPER_ADMIN_EMAIL).toBe('nikhilkhanpara@gmail.com');

    delete process.env.ADMIN_EMAILS;
    expect(getAdminEmails()).toEqual([]);
    expect(isAdminEmail('nikhilkhanpara@gmail.com')).toBe(false);
    expect(isAdminEmail('support@striipz.com')).toBe(false);

    // Even if support@striipz.com or another email is injected into ADMIN_EMAILS, it MUST be rejected
    process.env.ADMIN_EMAILS = 'support@striipz.com, founder@example.com, NikhilKhanpara@gmail.com ';
    expect(getAdminEmails()).toEqual(['nikhilkhanpara@gmail.com']);
    expect(isAdminEmail('nikhilkhanpara@gmail.com')).toBe(true);
    expect(isAdminEmail('NIKHILKHANPARA@GMAIL.COM')).toBe(true);
    expect(isAdminEmail('support@striipz.com')).toBe(false);
    expect(isAdminEmail('SUPPORT@STRIIPZ.COM')).toBe(false);
    expect(isAdminEmail('founder@example.com')).toBe(false);
    expect(isAdminEmail('')).toBe(false);
    expect(isAdminEmail(null)).toBe(false);

    // If SUPER_ADMIN_EMAIL is not configured in ADMIN_EMAILS, fail closed
    process.env.ADMIN_EMAILS = 'support@striipz.com';
    expect(getAdminEmails()).toEqual([]);
    expect(isAdminEmail('nikhilkhanpara@gmail.com')).toBe(false);
    expect(isAdminEmail('support@striipz.com')).toBe(false);
  });

  it('requireAdminContext enforces 401 unauthenticated, 403 unverified or non-admin, and allows verified Super Admin', async () => {
    process.env.ADMIN_EMAILS = 'nikhilkhanpara@gmail.com';
    const req = new Request('https://www.freeinvoice.live/api/admin/overview');

    vi.spyOn(sessionMod, 'getAuthenticatedIdentity').mockResolvedValueOnce(null);
    await expect(requireAdminContext(req)).rejects.toMatchObject({
      status: 401,
      code: 'unauthorized',
    } satisfies Partial<ApiError>);

    vi.spyOn(sessionMod, 'getAuthenticatedIdentity').mockResolvedValueOnce({
      user: {
        id: 'usr_unverified',
        email: 'nikhilkhanpara@gmail.com',
        emailVerified: false,
        name: 'Nikhil',
        image: null,
        trialClaimedAt: null,
        activeOrganizationId: null,
      },
      sessionId: null,
      provider: 'clerk',
    });
    await expect(requireAdminContext(req)).rejects.toMatchObject({
      status: 403,
      code: 'forbidden',
    } satisfies Partial<ApiError>);

    vi.spyOn(sessionMod, 'getAuthenticatedIdentity').mockResolvedValueOnce({
      user: {
        id: 'usr_other',
        email: 'support@striipz.com',
        emailVerified: true,
        name: 'Support',
        image: null,
        trialClaimedAt: null,
        activeOrganizationId: null,
      },
      sessionId: null,
      provider: 'clerk',
    });
    await expect(requireAdminContext(req)).rejects.toMatchObject({
      status: 403,
      code: 'forbidden',
    } satisfies Partial<ApiError>);

    const validIdentity: sessionMod.AuthenticatedIdentity = {
      user: {
        id: 'usr_super',
        email: 'nikhilkhanpara@gmail.com',
        emailVerified: true,
        name: 'Nikhil',
        image: null,
        trialClaimedAt: null,
        activeOrganizationId: 'org_1',
      },
      sessionId: null,
      provider: 'clerk',
    };
    vi.spyOn(sessionMod, 'getAuthenticatedIdentity').mockResolvedValueOnce(validIdentity);
    await expect(requireAdminContext(req)).resolves.toEqual(validIdentity);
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
