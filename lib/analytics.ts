'use client';

/**
 * Privacy-respecting Google Analytics 4 (GA4), Google Ads conversion tracking,
 * and OpenAEO AI-assistant referral attribution.
 *
 * Strictly zero invoice PII (client names, emails, line items, or invoice amounts)
 * is ever transmitted to analytics. Only product funnel milestones and SaaS plan
 * conversion values (USD) are recorded.
 */

const GA4_ID_RE = /^G-[A-Z0-9]{4,20}$/i;
const GOOGLE_ADS_ID_RE = /^AW-[0-9]{6,15}$/i;
const ADS_LABEL_RE = /^[A-Za-z0-9_-]{4,40}$/;

const PENDING_SIGNUP_KEY = 'fig_pending_signup_v1';
const TRACKED_SIGNUP_PREFIX = 'fig_tracked_signup_v1:';
const TRACKED_PURCHASE_PREFIX = 'fig_tracked_purchase_v1:';
const AI_SOURCE_SESSION_KEY = 'fig_ai_referral_source_v1';

const AI_REFERRER_PATTERNS: Array<{ pattern: RegExp; engine: string }> = [
  { pattern: /(^|\.)chatgpt\.com$/i, engine: 'chatgpt' },
  { pattern: /(^|\.)chat\.openai\.com$/i, engine: 'chatgpt' },
  { pattern: /(^|\.)perplexity\.ai$/i, engine: 'perplexity' },
  { pattern: /(^|\.)claude\.ai$/i, engine: 'claude' },
  { pattern: /(^|\.)gemini\.google\.com$/i, engine: 'gemini' },
  { pattern: /(^|\.)copilot\.microsoft\.com$/i, engine: 'copilot' },
  { pattern: /(^|\.)grok\.com$/i, engine: 'grok' },
];

const AI_UTM_MAP: Record<string, string> = {
  'chatgpt.com': 'chatgpt',
  chatgpt: 'chatgpt',
  openai: 'chatgpt',
  'perplexity.ai': 'perplexity',
  perplexity: 'perplexity',
  'claude.ai': 'claude',
  claude: 'claude',
  gemini: 'gemini',
  copilot: 'copilot',
  grok: 'grok',
};

export interface AnalyticsConfig {
  ga4Id: string | null;
  googleAdsId: string | null;
  signUpLabel: string | null;
  checkoutLabel: string | null;
  purchaseLabel: string | null;
  primaryScriptId: string | null;
  enabled: boolean;
}

function sanitizeId(raw: string | undefined, re: RegExp): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return re.test(trimmed) ? trimmed : null;
}

export function getAnalyticsConfig(
  env: Record<string, string | undefined> = {
    NEXT_PUBLIC_GA4_MEASUREMENT_ID: process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID,
    NEXT_PUBLIC_GOOGLE_ADS_ID: process.env.NEXT_PUBLIC_GOOGLE_ADS_ID,
    NEXT_PUBLIC_GOOGLE_ADS_SIGNUP_LABEL: process.env.NEXT_PUBLIC_GOOGLE_ADS_SIGNUP_LABEL,
    NEXT_PUBLIC_GOOGLE_ADS_CHECKOUT_LABEL: process.env.NEXT_PUBLIC_GOOGLE_ADS_CHECKOUT_LABEL,
    NEXT_PUBLIC_GOOGLE_ADS_PURCHASE_LABEL: process.env.NEXT_PUBLIC_GOOGLE_ADS_PURCHASE_LABEL,
  }
): AnalyticsConfig {
  const ga4Id = sanitizeId(env.NEXT_PUBLIC_GA4_MEASUREMENT_ID, GA4_ID_RE);
  const googleAdsId = sanitizeId(env.NEXT_PUBLIC_GOOGLE_ADS_ID, GOOGLE_ADS_ID_RE);
  const signUpLabel = sanitizeId(env.NEXT_PUBLIC_GOOGLE_ADS_SIGNUP_LABEL, ADS_LABEL_RE);
  const checkoutLabel = sanitizeId(env.NEXT_PUBLIC_GOOGLE_ADS_CHECKOUT_LABEL, ADS_LABEL_RE);
  const purchaseLabel = sanitizeId(env.NEXT_PUBLIC_GOOGLE_ADS_PURCHASE_LABEL, ADS_LABEL_RE);
  const primaryScriptId = ga4Id ?? googleAdsId;

  return {
    ga4Id,
    googleAdsId,
    signUpLabel,
    checkoutLabel,
    purchaseLabel,
    primaryScriptId,
    enabled: Boolean(primaryScriptId),
  };
}

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

function callGtag(...args: unknown[]): void {
  if (typeof window === 'undefined') return;
  if (typeof window.gtag === 'function') {
    window.gtag(...args);
  }
}

/**
 * Detect referrals from AI assistants (OpenAEO measurement spec) via either
 * `document.referrer` host or `utm_source` (`chatgpt.com`, `openai`, etc.).
 */
export function detectAiReferral(referrer: string, search: string): {
  engine: string;
  via: 'referrer' | 'utm';
  source: string;
} | null {
  if (search) {
    try {
      const params = new URLSearchParams(search);
      const utm = (params.get('utm_source') || '').trim().toLowerCase();
      if (utm && AI_UTM_MAP[utm]) {
        return { engine: AI_UTM_MAP[utm], via: 'utm', source: utm };
      }
    } catch {
      /* ignore malformed search string */
    }
  }

  if (referrer) {
    try {
      const host = new URL(referrer).hostname.toLowerCase();
      for (const item of AI_REFERRER_PATTERNS) {
        if (item.pattern.test(host)) {
          return { engine: item.engine, via: 'referrer', source: host };
        }
      }
    } catch {
      /* ignore malformed referrer */
    }
  }

  return null;
}

export function getSessionAiSource(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage.getItem(AI_SOURCE_SESSION_KEY);
  } catch {
    return null;
  }
}

export function captureAiReferralOnce(referrer: string, search: string, landingPath: string): string | null {
  if (typeof window === 'undefined') return null;
  const existing = getSessionAiSource();
  if (existing) return existing;

  const detected = detectAiReferral(referrer, search);
  if (!detected) return null;

  try {
    window.sessionStorage.setItem(AI_SOURCE_SESSION_KEY, detected.engine);
  } catch {
    /* ignore storage failures */
  }

  callGtag('event', 'ai_referral', {
    ai_engine: detected.engine,
    detection_method: detected.via,
    referral_source: detected.source,
    landing_path: landingPath,
  });

  return detected.engine;
}

export function trackPageView(path: string): void {
  const cfg = getAnalyticsConfig();
  if (!cfg.enabled) return;
  callGtag('event', 'page_view', {
    page_path: path,
    ...(typeof window !== 'undefined' ? { page_location: window.location.href } : {}),
    ...(typeof document !== 'undefined' ? { page_title: document.title } : {}),
  });
}

export function trackEvent(name: string, params: Record<string, unknown> = {}): void {
  const cfg = getAnalyticsConfig();
  if (!cfg.enabled) return;
  const aiSource = getSessionAiSource();
  callGtag('event', name, {
    ...params,
    ...(aiSource ? { ai_source: aiSource } : {}),
  });
}

export function markPendingSignUpFlow(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(PENDING_SIGNUP_KEY, '1');
  } catch {
    /* ignore storage failures */
  }
}

/**
 * Fires GA4 `sign_up` + optional Google Ads Sign-Up conversion ONCE per newly registered
 * account (guarded by `fig_pending_signup_v1` so returning logins never inflate conversions).
 */
export function trackSignUpIfPending(accountKey: string, method = 'clerk'): boolean {
  if (typeof window === 'undefined' || !accountKey) return false;
  try {
    const pending = window.sessionStorage.getItem(PENDING_SIGNUP_KEY);
    if (pending !== '1') return false;
    window.sessionStorage.removeItem(PENDING_SIGNUP_KEY);

    const dedupeKey = `${TRACKED_SIGNUP_PREFIX}${accountKey}`;
    if (window.localStorage.getItem(dedupeKey) === '1') return false;
    window.localStorage.setItem(dedupeKey, '1');
  } catch {
    return false;
  }

  const cfg = getAnalyticsConfig();
  if (!cfg.enabled) return true;

  const aiSource = getSessionAiSource();
  callGtag('event', 'sign_up', {
    method,
    ...(aiSource ? { ai_source: aiSource } : {}),
  });

  if (cfg.googleAdsId && cfg.signUpLabel) {
    callGtag('event', 'conversion', {
      send_to: `${cfg.googleAdsId}/${cfg.signUpLabel}`,
    });
  }
  return true;
}

export function trackPdfGenerated(params: {
  plan: string;
  mode: 'guest' | 'cloud';
  currency: string;
}): void {
  trackEvent('generate_pdf', {
    plan_tier: params.plan,
    workspace_mode: params.mode,
    invoice_currency: params.currency,
  });
}

export function trackTourStarted(mode: 'guest' | 'cloud', isViewer: boolean): void {
  trackEvent('start_tour', {
    workspace_mode: mode,
    viewer_mode: isViewer,
  });
}

export function trackBeginCheckout(params: {
  plan: 'pro' | 'business';
  interval: 'month' | 'year';
  seats: number;
  valueUsd: number;
  coupon?: string | null;
}): void {
  const cfg = getAnalyticsConfig();
  if (!cfg.enabled) return;
  const aiSource = getSessionAiSource();
  const value = Math.max(0, Number(params.valueUsd.toFixed(2)));
  const itemId = `${params.plan}_${params.interval}`;

  callGtag('event', 'begin_checkout', {
    currency: 'USD',
    value,
    ...(params.coupon ? { coupon: params.coupon } : {}),
    ...(aiSource ? { ai_source: aiSource } : {}),
    items: [
      {
        item_id: itemId,
        item_name: `Free Invoice ${params.plan === 'pro' ? 'Pro' : 'Business'} (${params.interval})`,
        price: value,
        quantity: params.plan === 'business' ? params.seats : 1,
      },
    ],
  });

  if (cfg.googleAdsId && cfg.checkoutLabel) {
    callGtag('event', 'conversion', {
      send_to: `${cfg.googleAdsId}/${cfg.checkoutLabel}`,
      value,
      currency: 'USD',
    });
  }
}

export function trackPurchaseOnce(params: {
  transactionId: string;
  plan: 'pro' | 'business';
  interval: 'month' | 'year';
  seats: number;
  valueUsd: number;
  coupon?: string | null;
}): boolean {
  if (typeof window === 'undefined' || !params.transactionId) return false;
  const dedupeKey = `${TRACKED_PURCHASE_PREFIX}${params.transactionId}`;
  try {
    if (window.localStorage.getItem(dedupeKey) === '1') return false;
    window.localStorage.setItem(dedupeKey, '1');
  } catch {
    /* continue best-effort in restricted storage environments */
  }

  const cfg = getAnalyticsConfig();
  if (!cfg.enabled) return true;

  const aiSource = getSessionAiSource();
  const value = Math.max(0, Number(params.valueUsd.toFixed(2)));
  const itemId = `${params.plan}_${params.interval}`;

  callGtag('event', 'purchase', {
    transaction_id: params.transactionId,
    currency: 'USD',
    value,
    ...(params.coupon ? { coupon: params.coupon } : {}),
    ...(aiSource ? { ai_source: aiSource } : {}),
    items: [
      {
        item_id: itemId,
        item_name: `Free Invoice ${params.plan === 'pro' ? 'Pro' : 'Business'} (${params.interval})`,
        price: value,
        quantity: params.plan === 'business' ? params.seats : 1,
      },
    ],
  });

  if (cfg.googleAdsId && cfg.purchaseLabel) {
    callGtag('event', 'conversion', {
      send_to: `${cfg.googleAdsId}/${cfg.purchaseLabel}`,
      value,
      currency: 'USD',
      transaction_id: params.transactionId,
    });
  }
  return true;
}
