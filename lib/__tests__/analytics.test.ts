import fs from 'node:fs';
import path from 'node:path';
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

describe('Organic-Only GA4 Analytics & OpenAEO AI Referral Attribution', () => {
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

  it('sanitizes GA4 ID strictly and ignores legacy NEXT_PUBLIC_GOOGLE_ADS_ID env vars', () => {
    const empty = getAnalyticsConfig({});
    expect(empty.enabled).toBe(false);
    expect(empty.primaryScriptId).toBeNull();

    const bad = getAnalyticsConfig({
      NEXT_PUBLIC_GA4_MEASUREMENT_ID: "G-123';alert(1)//",
      NEXT_PUBLIC_GOOGLE_ADS_ID: 'AW-987654321',
    });
    expect(bad.enabled).toBe(false);
    expect(bad.ga4Id).toBeNull();
    expect(bad.primaryScriptId).toBeNull();

    const adsOnly = getAnalyticsConfig({
      NEXT_PUBLIC_GOOGLE_ADS_ID: 'AW-987654321',
    });
    expect(adsOnly.enabled).toBe(false);
    expect(adsOnly.primaryScriptId).toBeNull();
    expect('googleAdsId' in adsOnly).toBe(false);

    const valid = getAnalyticsConfig({
      NEXT_PUBLIC_GA4_MEASUREMENT_ID: 'G-ABCD123456',
      NEXT_PUBLIC_GOOGLE_ADS_ID: 'AW-987654321',
    });
    expect(valid.enabled).toBe(true);
    expect(valid.primaryScriptId).toBe('G-ABCD123456');
    expect(valid.ga4Id).toBe('G-ABCD123456');
    expect('googleAdsId' in valid).toBe(false);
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

  it('captures AI referral once per session and fires GA4 sign_up, begin_checkout & purchase with zero paid-ad conversion events', () => {
    process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID = 'G-ABCD123456';
    process.env.NEXT_PUBLIC_GOOGLE_ADS_ID = 'AW-987654321';
    process.env.NEXT_PUBLIC_GOOGLE_ADS_SIGNUP_LABEL = 'SignUpLbl_1';
    process.env.NEXT_PUBLIC_GOOGLE_ADS_CHECKOUT_LABEL = 'ChkLbl_3';
    process.env.NEXT_PUBLIC_GOOGLE_ADS_PURCHASE_LABEL = 'PurchLbl_2';

    expect(captureAiReferralOnce('https://claude.ai/chat/1', '', '/answers')).toBe('claude');
    expect(captureAiReferralOnce('https://chatgpt.com/', '', '/pricing')).toBe('claude');
    expect(gtagCalls.filter((c) => c[1] === 'ai_referral')).toHaveLength(1);

    // Returning login without markPendingSignUpFlow must NOT fire sign_up
    expect(trackSignUpIfPending('org_returning')).toBe(false);
    expect(gtagCalls.filter((c) => c[1] === 'sign_up')).toHaveLength(0);

    // New signup fires GA4 sign_up exactly once
    markPendingSignUpFlow();
    expect(trackSignUpIfPending('org_new_1')).toBe(true);
    markPendingSignUpFlow();
    expect(trackSignUpIfPending('org_new_1')).toBe(false);

    const signUpEvents = gtagCalls.filter((c) => c[1] === 'sign_up');
    expect(signUpEvents).toHaveLength(1);
    expect(signUpEvents[0][2]).toMatchObject({ method: 'clerk', ai_source: 'claude' });

    // Begin checkout fires GA4 ecommerce event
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

    // Zero paid-ad conversion events should ever fire
    expect(gtagCalls.filter((c) => c[1] === 'conversion')).toHaveLength(0);
  });

  it('removes all paid-ad domains from CSP and keeps ad consent signals permanently denied', () => {
    const root = process.cwd();
    const gaSrc = fs.readFileSync(path.join(root, 'components/GoogleAnalytics.tsx'), 'utf8');
    const consentSrc = fs.readFileSync(path.join(root, 'components/ConsentBanner.tsx'), 'utf8');
    const nextConfigSrc = fs.readFileSync(path.join(root, 'next.config.ts'), 'utf8');

    expect(nextConfigSrc).not.toMatch(/googleadservices\.com|doubleclick\.net/i);
    expect(nextConfigSrc).toContain('https://www.googletagmanager.com');
    expect(nextConfigSrc).toContain('https://www.google-analytics.com');

    expect(gaSrc).not.toMatch(/googleAdsId|googleadservices\.com|doubleclick\.net/i);
    expect(gaSrc).not.toMatch(/ad_storage:\s*'granted'|ad_storage:\s*saved/);
    expect(gaSrc).not.toMatch(/ad_user_data:\s*'granted'|ad_user_data:\s*saved/);
    expect(gaSrc).not.toMatch(/ad_personalization:\s*'granted'|ad_personalization:\s*saved/);

    expect(consentSrc).toContain("ad_storage: 'denied'");
    expect(consentSrc).toContain("ad_user_data: 'denied'");
    expect(consentSrc).toContain("ad_personalization: 'denied'");
    expect(consentSrc).toContain('analytics_storage: choice');
  });
});
