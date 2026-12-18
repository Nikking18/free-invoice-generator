'use client';

import React, { Suspense, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { SignIn } from '@clerk/nextjs';
import {
  ArrowLeft,
  Check,
  Globe,
  Mail,
  MailCheck,
  AlertCircle,
  ShieldCheck,
  Sparkles,
  ExternalLink,
  Loader2,
  Lock,
} from 'lucide-react';
import { isClerkEnabled, signIn, useSession } from '../../../lib/auth-client';
import {
  clampBusinessSeats,
  computePlanCostCents,
  formatUsdCents,
  PLAN_PRICING,
  type BillingInterval,
  type PaidPlan,
} from '../../../lib/billing/plans';
import {
  applyPromoDiscountCents,
  getActivePromoCodeSnapshot,
  getActivePromoServerSnapshot,
  normalizePromoCode,
  subscribePromoChange,
  type PromoDefinition,
} from '../../../lib/billing/promo';
import { useTranslation } from '../../../lib/i18n/LanguageContext';
import type { AppLanguage } from '../../../lib/i18n/translations';
import { useTurnstile } from '../../../components/TurnstileWidget';

interface AuthProvidersInfo {
  clerkEnabled: boolean;
  googleEnabled: boolean;
  devMagicLink: boolean;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface UpgradeContext {
  plan: PaidPlan;
  interval: BillingInterval;
  seats: number;
  headline: string;
  subtext: string;
  panelBadge: string;
  panelTitle: string;
  panelSubtitle: string;
  panelBenefits: string[];
}

function sanitizeNextPath(raw: string | null): string {
  if (!raw) return '/';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/')) return '/';
  if (trimmed.startsWith('//') || trimmed.includes('\\') || trimmed.includes('://')) return '/';
  return trimmed;
}

function parseUpgradeContext(
  safeNext: string,
  directSearchParams: Pick<URLSearchParams, 'get'>,
  activePromo: PromoDefinition | null
): UpgradeContext | null {
  let nextParams: URLSearchParams | null = null;
  if (safeNext.startsWith('/pricing')) {
    const qIdx = safeNext.indexOf('?');
    if (qIdx !== -1) {
      nextParams = new URLSearchParams(safeNext.slice(qIdx + 1));
    }
  }

  const rawPlan = nextParams?.get('plan') ?? directSearchParams.get('plan');
  if (rawPlan !== 'pro' && rawPlan !== 'business') return null;

  const plan: PaidPlan = rawPlan;
  const rawInterval = nextParams?.get('interval') ?? directSearchParams.get('interval');
  const interval: BillingInterval = rawInterval === 'month' ? 'month' : 'year';
  const rawSeats = nextParams?.get('seats') ?? directSearchParams.get('seats');
  const parsedSeats = rawSeats ? Number(rawSeats) : PLAN_PRICING[plan].includedSeats;
  const seats =
    plan === 'business' ? clampBusinessSeats(parsedSeats) : PLAN_PRICING.pro.includedSeats;

  const cost = computePlanCostCents(plan, interval, seats);
  const finalTotalCents = applyPromoDiscountCents(cost.totalCents, activePromo);
  const finalEffectiveMonthlyCents = applyPromoDiscountCents(
    cost.effectiveMonthlyCents,
    activePromo
  );
  const promoSuffix = activePromo ? ` · ${activePromo.percentOff}% off with ${activePromo.code}` : '';

  if (plan === 'pro') {
    const priceDetail =
      interval === 'year'
        ? `${formatUsdCents(finalTotalCents)}/yr billed annually · ${formatUsdCents(finalEffectiveMonthlyCents)}/mo${promoSuffix}`
        : `${formatUsdCents(finalTotalCents)}/mo · cancel anytime${promoSuffix}`;
    return {
      plan,
      interval,
      seats,
      headline: `Step 1 of 2: Sign in to activate FreeInvoice Pro (${priceDetail})`,
      subtext:
        'Step 2 is Dodo Payments-secured checkout with our 14-day money-back guarantee. Your selected plan stays ready right after sign-in.',
      panelBadge: 'Pro Upgrade',
      panelTitle: 'Complete your Pro upgrade',
      panelSubtitle:
        'Sign in once to continue straight to Dodo Payments checkout and unlock unlimited branded invoicing.',
      panelBenefits: [
        'Unlimited watermark-free vector PDF exports',
        'Custom business logo & brand accent color on every PDF',
        'Direct Email + PDF, 1-click WhatsApp & hosted client links',
        'All 5 templates (+ Modern & Bold) & unlimited cloud sync',
      ],
    };
  }

  const seatLabel = `${seats} ${seats === 1 ? 'seat' : 'seats'}`;
  const priceDetail =
    interval === 'year'
      ? `${seatLabel} · ${formatUsdCents(finalTotalCents)}/yr billed annually · ${formatUsdCents(finalEffectiveMonthlyCents)}/mo${promoSuffix}`
      : `${seatLabel} · ${formatUsdCents(finalTotalCents)}/mo · cancel anytime${promoSuffix}`;

  return {
    plan,
    interval,
    seats,
    headline: `Step 1 of 2: Sign in to activate FreeInvoice Business (${priceDetail})`,
    subtext:
      'Step 2 is Dodo Payments-secured checkout with our 14-day money-back guarantee. Your selected team seats stay ready right after sign-in.',
    panelBadge: 'Business Team Upgrade',
    panelTitle: 'Complete your Business upgrade',
    panelSubtitle: `Sign in once to continue straight to Dodo Payments checkout with ${seatLabel} ready for your team workspace.`,
    panelBenefits: [
      `${seatLabel} ready (3 included · add or adjust seats anytime)`,
      'Team roles: Owner, Admin, Member & read-only Accountant Viewer',
      'Unlimited watermark-free PDFs, custom logo & all 5 templates',
      'Direct Email + PDF, 1-click WhatsApp & 14-day money-back guarantee',
    ],
  };
}

interface ReasonBanner {
  tone: 'emerald' | 'amber';
  headline: string;
  subtext: string;
}

function getLoginReasonBanner(
  reason: string | null,
  safeNext: string,
  hasUpgradeContext: boolean,
  activePromo: PromoDefinition | null
): ReasonBanner | null {
  if (hasUpgradeContext) return null;

  switch (reason) {
    case 'post_pdf':
      return {
        tone: 'emerald',
        headline: 'Invoice downloaded — sign in for watermark-free PDFs',
        subtext:
          'Sign in to your FreeInvoice account for 10 watermark-free PDFs/month, cloud sync, and 1-click browser draft import.',
      };
    case 'watermark_preview':
      return {
        tone: 'emerald',
        headline: 'Sign in to remove the subtle FreeInvoice watermark',
        subtext:
          'Every Free account includes 10 clean, watermark-free PDFs/month and cloud sync across devices.',
      };
    case 'guest_upsell':
      return {
        tone: 'emerald',
        headline: 'Sign in to your Free Cloud Workspace',
        subtext:
          'Access 10 watermark-free PDFs/month, cloud sync for up to 25 invoices, and your saved clients & items.',
      };
    case 'guest_trial':
      return {
        tone: 'emerald',
        headline: 'Sign in to import your browser drafts & claim your 30-day Pro Trial',
        subtext:
          'Returning guests can import saved local invoices in 1 click after signing in — no credit card required.',
      };
    case 'guest_limit': {
      const proYearlyMo = formatUsdCents(
        applyPromoDiscountCents(
          computePlanCostCents('pro', 'year', 1).effectiveMonthlyCents,
          activePromo
        )
      );
      return {
        tone: 'amber',
        headline: "You've used today's 2 free guest PDFs",
        subtext: activePromo
          ? `Sign in free for 10 watermark-free PDFs/month & cloud sync, or upgrade to Pro (${proYearlyMo}/mo billed yearly with ${activePromo.code}) for unlimited exports.`
          : 'Sign in free for 10 watermark-free PDFs/month & cloud sync, or upgrade to Pro ($8/mo billed yearly) for unlimited exports.',
      };
    }
    case 'session_expired':
      return {
        tone: 'amber',
        headline: 'Your session expired',
        subtext: 'Sign in again to resume your cloud workspace right where you left off.',
      };
    default:
      if (safeNext.startsWith('/pricing')) {
        return {
          tone: 'emerald',
          headline: 'Sign in to continue to your selected plan checkout',
          subtext: 'You will return straight to FreeInvoice pricing right after signing in.',
        };
      }
      return null;
  }
}

function mapAuthErrorMessage(code: string | null): string | null {
  if (!code) return null;
  const normalized = code.toLowerCase();
  if (normalized.includes('expired') || normalized.includes('invalid_token') || normalized.includes('token')) {
    return 'That sign-in link has expired or was already used. Enter your email below to get a fresh one.';
  }
  if (normalized.includes('access_denied') || normalized.includes('cancelled') || normalized.includes('canceled')) {
    return 'Sign-in was canceled. You can try again below.';
  }
  if (normalized.includes('captcha') || normalized.includes('turnstile')) {
    return 'Security check did not complete. Please try again.';
  }
  if (normalized.includes('rate') || normalized.includes('too_many')) {
    return 'Too many sign-in attempts right now. Please wait a minute and try again.';
  }
  return 'We could not complete sign-in. Please try again.';
}

function LoginPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { appLanguage, setAppLanguage, t } = useTranslation();
  const { data: session, isPending: isSessionPending } = useSession();
  const turnstile = useTurnstile();
  const clerkActive = isClerkEnabled();

  const storedPromoCode = useSyncExternalStore(
    subscribePromoChange,
    getActivePromoCodeSnapshot,
    getActivePromoServerSnapshot
  );
  const activePromo = useMemo(
    () =>
      normalizePromoCode(
        searchParams.get('promo') ??
          searchParams.get('coupon') ??
          searchParams.get('code') ??
          searchParams.get('discount') ??
          storedPromoCode
      ),
    [searchParams, storedPromoCode]
  );

  const safeNext = useMemo(
    () => sanitizeNextPath(searchParams.get('next') ?? searchParams.get('redirect_url')),
    [searchParams]
  );
  const upgradeContext = useMemo(
    () => parseUpgradeContext(safeNext, searchParams, activePromo),
    [safeNext, searchParams, activePromo]
  );
  const effectiveNext = useMemo(() => {
    if (safeNext !== '/') return safeNext;
    if (!upgradeContext) return '/';
    return `/pricing?plan=${upgradeContext.plan}&interval=${upgradeContext.interval}${
      upgradeContext.plan === 'business' ? `&seats=${upgradeContext.seats}` : ''
    }`;
  }, [safeNext, upgradeContext]);
  const reason = searchParams.get('reason');
  const urlError = searchParams.get('error');
  const signUpHref = useMemo(() => {
    const params = new URLSearchParams();
    if (effectiveNext !== '/') params.set('next', effectiveNext);
    if (reason) params.set('reason', reason);
    const urlPromo =
      searchParams.get('promo') ??
      searchParams.get('coupon') ??
      searchParams.get('code') ??
      searchParams.get('discount');
    if (urlPromo && activePromo) params.set('promo', activePromo.code);
    const qs = params.toString();
    return qs ? `/sign-up?${qs}` : '/sign-up';
  }, [effectiveNext, reason, searchParams, activePromo]);
  const reasonBanner = useMemo(
    () => getLoginReasonBanner(reason, safeNext, Boolean(upgradeContext), activePromo),
    [reason, safeNext, upgradeContext, activePromo]
  );

  const [providers, setProviders] = useState<AuthProvidersInfo>({
    clerkEnabled: clerkActive,
    googleEnabled: false,
    devMagicLink: false,
  });
  const [providersLoaded, setProvidersLoaded] = useState<boolean>(clerkActive);

  const [email, setEmail] = useState<string>('');
  const [isSendingLink, setIsSendingLink] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(() => mapAuthErrorMessage(urlError));
  const [sentToEmail, setSentToEmail] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState<number>(0);
  const [devMagicLinkUrl, setDevMagicLinkUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!isSessionPending && session?.user) {
      router.replace(effectiveNext);
    }
  }, [isSessionPending, router, effectiveNext, session?.user]);

  useEffect(() => {
    if (clerkActive) return;
    let alive = true;
    fetch('/api/auth/providers', { cache: 'no-store', credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: Partial<AuthProvidersInfo> | null) => {
        if (!alive) return;
        if (data) {
          setProviders({
            clerkEnabled: Boolean(data.clerkEnabled),
            googleEnabled: Boolean(data.googleEnabled),
            devMagicLink: Boolean(data.devMagicLink),
          });
        }
        setProvidersLoaded(true);
      })
      .catch(() => {
        if (alive) setProvidersLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, [clerkActive]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = setTimeout(() => setResendCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(id);
  }, [resendCooldown]);

  const fetchDevMagicLink = async (targetEmail: string) => {
    try {
      const res = await fetch(
        `/api/auth/dev-magic-link?email=${encodeURIComponent(targetEmail)}`,
        { cache: 'no-store', credentials: 'same-origin' }
      );
      if (res.ok) {
        const data = (await res.json()) as { url?: string };
        if (data.url) setDevMagicLinkUrl(data.url);
      }
    } catch {
      // Dev-only convenience
    }
  };

  const handleMagicLinkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = email.trim().toLowerCase();
    if (!EMAIL_RE.test(cleaned)) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }

    setErrorMsg(null);
    setDevMagicLinkUrl(null);
    setIsSendingLink(true);

    try {
      const captchaToken = await turnstile.getToken();
      const res = await signIn.magicLink({
        email: cleaned,
        callbackURL: effectiveNext,
        fetchOptions: captchaToken
          ? { headers: { 'x-captcha-response': captchaToken } }
          : undefined,
      });

      if (res?.error) {
        setErrorMsg(res.error.message || 'Could not send sign-in link. Please try again.');
        setIsSendingLink(false);
        return;
      }

      setSentToEmail(cleaned);
      setResendCooldown(60);
      setIsSendingLink(false);

      if (providers.devMagicLink) {
        await fetchDevMagicLink(cleaned);
      }
    } catch {
      setErrorMsg('Could not send sign-in link right now. Please check your connection and try again.');
      setIsSendingLink(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-slate-900 flex flex-col">
      <header className="bg-white/95 backdrop-blur-xs border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-700 hover:text-slate-900 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{t('btnBackToGenerator')}</span>
          </Link>

          <div className="flex items-center gap-2">
            <Link
              href="/pricing"
              className="hidden sm:inline-flex items-center px-3 py-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors"
            >
              Pricing
            </Link>
            <div className="flex items-center gap-1 border border-slate-200 bg-slate-50 rounded-lg px-2.5 py-1.5 min-h-[34px]">
              <Globe className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
              <label htmlFor="login-language" className="sr-only">
                Interface Language
              </label>
              <select
                id="login-language"
                name="language"
                value={appLanguage}
                onChange={(e) => setAppLanguage(e.target.value as AppLanguage)}
                className="bg-transparent text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer"
                aria-label="Interface Language"
              >
                <option value="en">EN</option>
                <option value="es">ES</option>
                <option value="fr">FR</option>
                <option value="de">DE</option>
              </select>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 py-8 sm:py-12">
        <div className="w-full max-w-5xl space-y-5">
          {activePromo && (
            <div
              role="status"
              className="w-full rounded-2xl bg-emerald-50 border border-emerald-300 px-4 sm:px-5 py-3 shadow-2xs flex items-center gap-2.5"
            >
              <span className="w-6 h-6 rounded-full bg-[#047857] text-white flex items-center justify-center shrink-0">
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
              <p className="text-xs sm:text-sm text-emerald-950 leading-snug">
                <strong>
                  {activePromo.headline} ({activePromo.code})
                </strong>{' '}
                — Sign in now and your <strong>{activePromo.percentOff}% off</strong> stays locked
                in automatically whenever you upgrade.
              </p>
            </div>
          )}

          {upgradeContext && (
            <div
              role="status"
              className="w-full rounded-2xl bg-emerald-50 border border-emerald-200 px-4 sm:px-5 py-3.5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
            >
              <div className="flex items-start gap-2.5">
                <span className="w-6 h-6 rounded-full bg-[#047857] text-white flex items-center justify-center shrink-0 mt-0.5">
                  <Sparkles className="w-3.5 h-3.5" />
                </span>
                <div className="space-y-0.5">
                  <p className="text-xs sm:text-sm font-bold text-emerald-950 leading-snug">
                    {upgradeContext.headline}
                  </p>
                  <p className="text-[11px] sm:text-xs text-emerald-800 leading-relaxed">
                    {upgradeContext.subtext}
                  </p>
                </div>
              </div>
              <Link
                href="/pricing"
                className="text-[11px] font-semibold text-emerald-800 hover:text-emerald-950 underline underline-offset-2 shrink-0 self-start sm:self-center"
              >
                Change plan
              </Link>
            </div>
          )}

          {reasonBanner && (
            <div
              role="status"
              className={`w-full rounded-2xl border px-4 sm:px-5 py-3.5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                reasonBanner.tone === 'amber'
                  ? 'bg-amber-50 border-amber-200'
                  : 'bg-emerald-50 border-emerald-200'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <span
                  className={`w-6 h-6 rounded-full text-white flex items-center justify-center shrink-0 mt-0.5 ${
                    reasonBanner.tone === 'amber' ? 'bg-amber-700' : 'bg-[#047857]'
                  }`}
                >
                  {reasonBanner.tone === 'amber' ? (
                    <AlertCircle className="w-3.5 h-3.5" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                </span>
                <div className="space-y-0.5">
                  <p
                    className={`text-xs sm:text-sm font-bold leading-snug ${
                      reasonBanner.tone === 'amber' ? 'text-amber-950' : 'text-emerald-950'
                    }`}
                  >
                    {reasonBanner.headline}
                  </p>
                  <p
                    className={`text-[11px] sm:text-xs leading-relaxed ${
                      reasonBanner.tone === 'amber' ? 'text-amber-900' : 'text-emerald-800'
                    }`}
                  >
                    {reasonBanner.subtext}
                  </p>
                </div>
              </div>
              <Link
                href={signUpHref}
                className={`text-[11px] font-semibold underline underline-offset-2 shrink-0 self-start sm:self-center ${
                  reasonBanner.tone === 'amber'
                    ? 'text-amber-900 hover:text-amber-950'
                    : 'text-emerald-800 hover:text-emerald-950'
                }`}
              >
                New here? Create account
              </Link>
            </div>
          )}

          <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
          {/* Left: Dark Slate & Emerald Editorial Trust Panel (below sign-in card on mobile so CTA stays above the fold) */}
          <div className="order-2 lg:order-1 lg:col-span-5 bg-[#0F172A] text-white rounded-2xl p-7 sm:p-8 flex flex-col justify-between space-y-6 shadow-xl border border-slate-800">
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 bg-white/10 border border-white/15 text-white flex items-center justify-center rounded-lg shrink-0">
                  <div className="flex flex-col gap-1 w-4">
                    <span className="h-[2px] w-4 bg-white rounded-full" />
                    <span className="h-[2px] w-2.5 bg-emerald-400 rounded-full" />
                  </div>
                </div>
                <div>
                  <p className="text-sm font-bold tracking-tight text-white">{t('appName')}</p>
                  <p className="text-[11px] text-emerald-300 font-medium">
                    {upgradeContext ? upgradeContext.panelBadge : 'Cloud Workspace'}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <h2 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-white leading-tight">
                  {upgradeContext ? upgradeContext.panelTitle : t('loginTitle')}
                </h2>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  {upgradeContext ? upgradeContext.panelSubtitle : t('loginSubtitle')}
                </p>
              </div>

              <ul className="space-y-3 text-xs sm:text-[13px] text-slate-200 pt-1">
                {(
                  upgradeContext?.panelBenefits ?? [
                    '10 watermark-free PDFs / month on Free ($0 forever)',
                    'Cloud sync for invoices, clients & item library',
                    '1-click browser import + 30-day Pro trial for returning guests',
                    'Upgrade anytime for custom logo, email & WhatsApp send',
                  ]
                ).map((benefit) => (
                  <li key={benefit} className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center shrink-0 mt-0.5">
                      <Check className="w-3 h-3 text-emerald-300" />
                    </span>
                    <span className="leading-relaxed">{benefit}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Guest Mode Escape Hatch */}
            <div className="pt-5 border-t border-slate-800 space-y-3">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>Need a quick invoice without an account?</span>
                </span>
              </div>
              <Link
                href="/"
                className="w-full py-2.5 px-4 border border-slate-700 bg-slate-800/70 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>Continue in Private Guest Mode (2 PDFs/day)</span>
              </Link>
              <p className="text-[11px] text-slate-400 flex items-center justify-center gap-1.5">
                <Lock className="w-3 h-3 text-emerald-400" />
                <span>Zero tracking cookies · TLS encrypted</span>
              </p>
            </div>
          </div>

          {/* Right: Clerk SignIn OR Better Auth Magic Link Fallback */}
          <div className="order-1 lg:order-2 lg:col-span-7 flex flex-col items-center justify-center">
            {clerkActive ? (
              <div className="w-full flex justify-center">
                <SignIn
                  routing="path"
                  path="/login"
                  signUpUrl={signUpHref}
                  fallbackRedirectUrl={effectiveNext}
                  appearance={{
                    variables: {
                      colorPrimary: '#047857',
                      borderRadius: '0.75rem',
                    },
                    elements: {
                      rootBox: 'w-full flex justify-center',
                      card: 'shadow-sm border border-slate-200 rounded-2xl w-full bg-white',
                      headerTitle: 'text-slate-900 font-bold tracking-tight',
                      headerSubtitle: 'text-slate-600',
                      formButtonPrimary:
                        'bg-[#047857] hover:bg-[#065F46] text-white rounded-lg text-xs font-semibold shadow-xs',
                      socialButtonsBlockButton:
                        'border border-slate-200 hover:bg-slate-50 rounded-lg text-slate-800 font-medium',
                      formFieldInput:
                        'rounded-lg border-slate-300 focus:border-emerald-700 text-sm',
                      footerActionLink: 'text-emerald-700 hover:text-emerald-800 font-semibold',
                    },
                  }}
                />
              </div>
            ) : (
              <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm space-y-6">
                <div className="space-y-1.5">
                  <h2 className="text-lg font-bold text-slate-900 tracking-tight">
                    Sign in with Email Link
                  </h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    No password required — we&apos;ll email you a secure 1-click sign-in link.
                  </p>
                </div>

                {errorMsg && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2.5"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                {sentToEmail ? (
                  <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 space-y-3 text-xs">
                    <div className="flex items-start gap-2.5">
                      <MailCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <p className="font-bold">Check your inbox</p>
                        <p className="leading-relaxed">
                          We sent a 1-click sign-in link to <strong>{sentToEmail}</strong>.
                        </p>
                      </div>
                    </div>

                    {devMagicLinkUrl && (
                      <a
                        href={devMagicLinkUrl}
                        className="w-full py-2.5 px-3 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold rounded-lg inline-flex items-center justify-center gap-1.5"
                      >
                        <span>Open Dev Sign-In Link</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}

                    <div className="flex items-center justify-between pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setSentToEmail(null);
                          setDevMagicLinkUrl(null);
                        }}
                        className="text-emerald-900 underline font-semibold cursor-pointer"
                      >
                        Use a different email
                      </button>
                      {resendCooldown > 0 && (
                        <span className="text-emerald-800 tabular-nums">Resend in {resendCooldown}s</span>
                      )}
                    </div>
                  </div>
                ) : (
                  <form onSubmit={(e) => void handleMagicLinkSubmit(e)} className="space-y-4">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="login-email"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        Email address
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          id="login-email"
                          name="email"
                          type="email"
                          required
                          autoComplete="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="you@company.com"
                          className="w-full pl-10 pr-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-emerald-700"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isSendingLink || !providersLoaded}
                      className="w-full py-2.5 px-4 bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer shadow-xs min-h-[42px]"
                    >
                      {isSendingLink ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Sending link...</span>
                        </>
                      ) : (
                        <span>Email me a sign-in link</span>
                      )}
                    </button>
                  </form>
                )}

                {turnstile.widget}
              </div>
            )}
          </div>
          </div>
        </div>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center text-xs text-slate-500">
          Loading sign-in...
        </div>
      }
    >
      <LoginPageContent />
    </Suspense>
  );
}
