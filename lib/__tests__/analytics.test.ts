import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  captureAiReferralOnce,
  detectAiReferral,
  getAnalyticsConfig,
  markPendingSignUpFlow,
  trackBeginCheckout,
  trackPurchaseOnce,
  trackSignUpIfPending,
} from '../analytics';

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(k: string) {
    return this.map.has(k) ? (this.map.get(k) ?? null) : null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, String(v));
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
  clear() {
    this.map.clear();
  }
}

describe('GA4, Google Ads Conversion Tracking & OpenAEO AI Referral Attribution', () => {
  const originalEnv = { ...process.env };
  const localStorageMock = new MemoryStorage();
  const sessionStorageMock = new MemoryStorage();
  const gtagCalls: unknown[][] = [];

  beforeEach(() => {
    process.env = { ...originalEnv };
    localStorageMock.clear();
    sessionStorageMock.clear();
    gtagCalls.length = 0;

    vi.stubGlobal('window', {
      localStorage: localStorageMock,
      sessionStorage: sessionStorageMock,
      location: { href: 'https://www.freeinvoice.live/pricing?promo=EARLY25' },
      gtag: (...args: unknown[]) => {
        gtagCalls.push(args);
      },
    });
    vi.stubGlobal('document', { title: 'Pricing | Free Invoice', referrer: '' });
  });

  it('sanitizes GA4 & Google Ads IDs strictly and disables cleanly when unset or malformed', () => {
    const empty = getAnalyticsConfig({});
    expect(empty.enabled).toBe(false);
    expect(empty.primaryScriptId).toBeNull();

    const bad = getAnalyticsConfig({
      NEXT_PUBLIC_GA4_MEASUREMENT_ID: "G-123';alert(1)//",
      NEXT_PUBLIC_GOOGLE_ADS_ID: 'not-an-ads-id',
    });
    expect(bad.enabled).toBe(false);
    expect(bad.ga4Id).toBeNull();
    expect(bad.googleAdsId).toBeNull();

    const valid = getAnalyticsConfig({
      NEXT_PUBLIC_GA4_MEASUREMENT_ID: 'G-ABCD123456',
      NEXT_PUBLIC_GOOGLE_ADS_ID: 'AW-987654321',
      NEXT_PUBLIC_GOOGLE_ADS_SIGNUP_LABEL: 'SignUpLbl_1',
      NEXT_PUBLIC_GOOGLE_ADS_PURCHASE_LABEL: 'PurchLbl_2',
    });
    expect(valid.enabled).toBe(true);
    expect(valid.primaryScriptId).toBe('G-ABCD123456');
    expect(valid.googleAdsId).toBe('AW-987654321');
    expect(valid.signUpLabel).toBe('SignUpLbl_1');
    expect(valid.purchaseLabel).toBe('PurchLbl_2');
  });

  it('detects AI assistant referrals from both referrer hosts and ChatGPT/OpenAI UTM tags', () => {
    expect(detectAiReferral('https://chatgpt.com/c/abc', '')).toEqual({
      engine: 'chatgpt',
      via: 'referrer',
      source: 'chatgpt.com',
    });
    expect(detectAiReferral('https://www.perplexity.ai/search/123', '')).toEqual({
      engine: 'perplexity',
      via: 'referrer',
      source: 'www.perplexity.ai',
    });
    expect(detectAiReferral('', '?utm_source=openai&promo=EARLY25')).toEqual({
      engine: 'chatgpt',
      via: 'utm',
      source: 'openai',
    });
    expect(detectAiReferral('https://www.google.com/', '?q=free+invoice')).toBeNull();
  });

  it('captures AI referral once per session and attaches ai_source to sign_up, begin_checkout & purchase', () => {
    process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID = 'G-ABCD123456';
    process.env.NEXT_PUBLIC_GOOGLE_ADS_ID = 'AW-987654321';
    process.env.NEXT_PUBLIC_GOOGLE_ADS_SIGNUP_LABEL = 'SignUpLbl_1';
    process.env.NEXT_PUBLIC_GOOGLE_ADS_CHECKOUT_LABEL = 'ChkLbl_3';
    process.env.NEXT_PUBLIC_GOOGLE_ADS_PURCHASE_LABEL = 'PurchLbl_2';

    expect(captureAiReferralOnce('https://claude.ai/chat/1', '', '/answers')).toBe('claude');
    expect(captureAiReferralOnce('https://chatgpt.com/', '', '/pricing')).toBe('claude'); // first-touch preserved
    expect(gtagCalls.filter((c) => c[1] === 'ai_referral')).toHaveLength(1);

    // Returning login without markPendingSignUpFlow must NOT fire sign_up
    expect(trackSignUpIfPending('org_returning')).toBe(false);
    expect(gtagCalls.filter((c) => c[1] === 'sign_up')).toHaveLength(0);

    // New signup fires GA4 sign_up + Google Ads conversion exactly once
    markPendingSignUpFlow();
    expect(trackSignUpIfPending('org_new_1')).toBe(true);
    markPendingSignUpFlow();
    expect(trackSignUpIfPending('org_new_1')).toBe(false); // deduplicated per org/user

    const signUpEvents = gtagCalls.filter((c) => c[1] === 'sign_up');
    expect(signUpEvents).toHaveLength(1);
    expect(signUpEvents[0][2]).toMatchObject({ method: 'clerk', ai_source: 'claude' });

    const signUpAds = gtagCalls.filter(
      (c) => c[1] === 'conversion' && (c[2] as Record<string, unknown>).send_to === 'AW-987654321/SignUpLbl_1'
    );
    expect(signUpAds).toHaveLength(1);

    // Begin checkout fires GA4 ecommerce + Ads conversion
    trackBeginCheckout({
      plan: 'pro',
      interval: 'year',
      seats: 1,
      valueUsd: 72,
      coupon: 'EARLY25',
    });
    const checkoutEvent = gtagCalls.find((c) => c[1] === 'begin_checkout');
    expect(checkoutEvent?.[2]).toMatchObject({
      currency: 'USD',
      value: 72,
      coupon: 'EARLY25',
      ai_source: 'claude',
    });

    // Purchase deduplicates across reloads by transactionId
    expect(
      trackPurchaseOnce({
        transactionId: 'sub_live_001',
        plan: 'pro',
        interval: 'year',
        seats: 1,
        valueUsd: 72,
        coupon: 'EARLY25',
      })
    ).toBe(true);
    expect(
      trackPurchaseOnce({
        transactionId: 'sub_live_001',
        plan: 'pro',
        interval: 'year',
        seats: 1,
        valueUsd: 72,
        coupon: 'EARLY25',
      })
    ).toBe(false);

    const purchaseEvents = gtagCalls.filter((c) => c[1] === 'purchase');
    expect(purchaseEvents).toHaveLength(1);
    expect(purchaseEvents[0][2]).toMatchObject({
      transaction_id: 'sub_live_001',
      currency: 'USD',
      value: 72,
      coupon: 'EARLY25',
      ai_source: 'claude',
    });

    const purchaseAds = gtagCalls.filter(
      (c) => c[1] === 'conversion' && (c[2] as Record<string, unknown>).send_to === 'AW-987654321/PurchLbl_2'
    );
    expect(purchaseAds).toHaveLength(1);
    expect(purchaseAds[0][2]).toMatchObject({
      value: 72,
      currency: 'USD',
      transaction_id: 'sub_live_001',
    });
  });
});
