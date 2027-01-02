'use client';

import React, { Suspense, useEffect, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowRight,
  Building2,
  Check,
  FileSpreadsheet,
  Globe,
  Loader2,
  Lock,
  Mail,
  Minus,
  Plus,
  Receipt,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import {
  BUSINESS_INCLUDED_SEATS,
  clampBusinessSeats,
  computePlanCostCents,
  formatUsdCents,
  MAX_BUSINESS_SEATS,
  PLAN_PRICING,
  type BillingInterval,
} from '../lib/billing/plans';
import {
  applyPromoDiscountCents,
  clearActivePromo,
  getActivePromoCodeSnapshot,
  getActivePromoServerSnapshot,
  getActivePromoSource,
  normalizePromoCode,
  setActivePromo,
  subscribePromoChange,
} from '../lib/billing/promo';
import { trackBeginCheckout, trackSignUpIfPending } from '../lib/analytics';
import { useSession } from '../lib/auth-client';
import { PRICING_FAQS, type PricingFaqItem } from '../lib/pricingFaqs';
import type { WorkspaceApiResponse } from '../lib/repo/types';
import { MarketingHeader } from './MarketingHeader';
import { SampleOutputPreviewModal } from './SampleOutputPreviewModal';
import { SiteFooter } from './SiteFooter';

interface ComparisonRow {
  feature: string;
  guest: string | boolean;
  free: string | boolean;
  pro: string | boolean;
  business: string | boolean;
}

function getComparisonRows(interval: BillingInterval): ComparisonRow[] {
  return [
    {
      feature: 'PDF downloads',
      guest: '2 / day (per network)',
      free: '10 / month',
      pro: 'Unlimited',
      business: 'Unlimited',
    },
    {
      feature: 'Watermark-free PDFs',
      guest: false,
      free: true,
      pro: true,
      business: true,
    },
    {
      feature: 'Custom logo on exported PDFs',
      guest: 'Preview only',
      free: 'Preview only',
      pro: true,
      business: true,
    },
    {
      feature: 'Invoice templates',
      guest: '3 (Classic, Minimal, Compact)',
      free: '3 (Classic, Minimal, Compact)',
      pro: 'All 5 (+ Modern & Bold)',
      business: 'All 5 (+ Modern & Bold)',
    },
    {
      feature: 'Cloud sync across devices',
      guest: 'Browser only',
      free: '25 invoices · 5 clients · 10 items',
      pro: 'Unlimited',
      business: 'Unlimited',
    },
    {
      feature: 'Multi-currency, discounts & tax',
      guest: true,
      free: true,
      pro: true,
      business: true,
    },
    {
      feature: '1-click CSV Ledger & JSON export',
      guest: true,
      free: true,
      pro: true,
      business: 'Included (+ Free Accountant Seat)',
    },
    {
      feature: 'Platform fees on client invoices',
      guest: '0% (Payment Link field)',
      free: '0% (Payment Link field)',
      pro: '0% (Payment Link field)',
      business: '0% (Payment Link field)',
    },
    {
      feature: 'Estimates, automation & client statements',
      guest: 'Invoices, quotes & Payment Link (0% fee)',
      free: 'Invoices, quotes & Payment Link (0% fee)',
      pro: 'E-signed estimates, deposits, recurring, reminders, payable statements, auto-receipts, credit notes & attachments',
      business: 'Everything in Pro + approval workflows & audit logs',
    },
    {
      feature: 'Direct Email & WhatsApp send',
      guest: false,
      free: false,
      pro: true,
      business: true,
    },
    {
      feature: 'Autopilot (Forward/Paste-to-Invoice, AR auto-pause & 10m cancel)',
      guest: false,
      free: false,
      pro: true,
      business: true,
    },
    {
      feature: 'Tax Prep (IRS $2,000 1099-NEC & CRA $30,000 CAD GST/HST)',
      guest: false,
      free: 'Summary preview',
      pro: 'Full Tax Prep + CPA ZIP & CSV packs',
      business: 'Full Tax Prep + CPA ZIP & CSV packs',
    },
    {
      feature: 'Team seats & role permissions',
      guest: false,
      free: false,
      pro: '1 owner',
      business:
        interval === 'year'
          ? '3 paid seats (+ $5/mo) + up to 5 free Accountant & Approver seats (6 roles)'
          : '3 paid seats (+ $7/mo) + up to 5 free Accountant & Approver seats (6 roles)',
    },
  ];
}

function renderFaqAnswer(item: PricingFaqItem) {
  if (!item.linkText || !item.linkHref) {
    return item.a;
  }
  const idx = item.a.indexOf(item.linkText);
  if (idx === -1) {
    return item.a;
  }
  const before = item.a.slice(0, idx);
  const after = item.a.slice(idx + item.linkText.length);
  return (
    <>
      {before}
      <Link href={item.linkHref} className="text-emerald-700 underline font-medium">
        {item.linkText}
      </Link>
      {after}
    </>
  );
}

function renderCell(val: string | boolean) {
  if (val === true) {
    return (
      <span className="relative inline-flex items-center justify-center">
        <Check className="w-4 h-4 text-emerald-700 mx-auto" aria-hidden="true" />
        <span className="sr-only">Included</span>
      </span>
    );
  }
  if (val === false) {
    return (
      <span className="relative inline-flex items-center justify-center">
        <X className="w-4 h-4 text-slate-300 mx-auto" aria-hidden="true" />
        <span className="sr-only">Not included</span>
      </span>
    );
  }
  return <span className="text-xs text-slate-700 font-medium">{val}</span>;
}

interface PricingQueryParams {
  interval: BillingInterval;
  seats: number;
  requestedPlan: 'pro' | 'business' | null;
  checkoutCanceled: boolean;
}

function PricingQuerySync({ onSync }: { onSync: (params: PricingQueryParams) => void }) {
  const searchParams = useSearchParams();

  useEffect(() => {
    const interval: BillingInterval =
      searchParams.get('interval') === 'month' ? 'month' : 'year';
    const rawSeats = searchParams.get('seats');
    const seats = rawSeats ? clampBusinessSeats(Number(rawSeats)) : BUSINESS_INCLUDED_SEATS;
    const requestedPlanParam = searchParams.get('plan');
    const requestedPlan: 'pro' | 'business' | null =
      requestedPlanParam === 'pro' || requestedPlanParam === 'business'
        ? requestedPlanParam
        : null;
    const checkoutCanceled = searchParams.get('checkout') === 'canceled';
    onSync({ interval, seats, requestedPlan, checkoutCanceled });
  }, [searchParams, onSync]);

  return null;
}

const TERMS_VERSION = '2026-12-28-v2';
const TERMS_STORAGE_KEY = 'eb_terms_accepted_v2';

export function PricingPageClient() {
  const { data: session } = useSession();

  const [interval, setInterval] = useState<BillingInterval>('year');
  const [businessSeats, setBusinessSeats] = useState<number>(BUSINESS_INCLUDED_SEATS);
  const [requestedPlan, setRequestedPlan] = useState<'pro' | 'business' | null>(null);
  const [checkoutCanceled, setCheckoutCanceled] = useState<boolean>(false);
  const [workspace, setWorkspace] = useState<WorkspaceApiResponse | null>(null);
  const [workspaceLoaded, setWorkspaceLoaded] = useState<boolean>(false);
  const [loadingAction, setLoadingAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showPromoInput, setShowPromoInput] = useState<boolean>(false);
  const [promoDraft, setPromoDraft] = useState<string>('');
  const [promoError, setPromoError] = useState<string | null>(null);
  const [termsAccepted, setTermsAccepted] = useState<boolean>(false);
  const [showSamplePreview, setShowSamplePreview] = useState<boolean>(false);
  const termsCheckboxRef = React.useRef<HTMLInputElement>(null);

  const handleTermsToggle = (checked: boolean) => {
    setTermsAccepted(checked);
    if (checked) {
      setErrorMsg(null);
      try {
        window.localStorage.setItem(
          TERMS_STORAGE_KEY,
          JSON.stringify({ version: TERMS_VERSION, acceptedAt: new Date().toISOString() })
        );
      } catch {
        // Ignore storage errors
      }
    }
  };

  const activePromoCode = useSyncExternalStore(
    subscribePromoChange,
    getActivePromoCodeSnapshot,
    getActivePromoServerSnapshot
  );
  const activePromo = normalizePromoCode(activePromoCode);

  const handleApplyPromo = (e: React.FormEvent) => {
    e.preventDefault();
    setPromoError(null);
    const applied = setActivePromo(promoDraft, 'pricing_input');
    if (!applied) {
      setPromoError('That promo code is not recognized. Early-access code: EARLY25');
      return;
    }
    setPromoDraft('');
    setShowPromoInput(false);
  };

  const handleSyncQuery = React.useCallback((params: PricingQueryParams) => {
    setInterval(params.interval);
    setBusinessSeats(params.seats);
    setRequestedPlan(params.requestedPlan);
    setCheckoutCanceled(params.checkoutCanceled);
  }, []);

  useEffect(() => {
    if (!session?.user) {
      return;
    }
    let alive = true;
    fetch('/api/v1/workspace', { cache: 'no-store', credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: WorkspaceApiResponse | null) => {
        if (alive && data) {
          setWorkspace(data);
          if (data.organization?.id) {
            trackSignUpIfPending(data.organization.id);
          }
        }
        if (alive) setWorkspaceLoaded(true);
      })
      .catch(() => {
        if (alive) setWorkspaceLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, [session?.user]);

  const workspaceLoading = Boolean(session?.user) && !workspaceLoaded;
  const effectivePlan = workspace?.effectivePlan ?? (session?.user ? 'free' : 'guest');
  const hasActivePaidSub = Boolean(workspace?.organization.hasActiveSubscription);
  const isOwner = !workspace || workspace.role === 'owner';

  const proCost = computePlanCostCents('pro', interval, 1);
  const proDiscountedMonthlyCents = applyPromoDiscountCents(
    proCost.effectiveMonthlyCents,
    activePromo
  );
  const proDiscountedTotalCents = applyPromoDiscountCents(proCost.totalCents, activePromo);
  const proAnnualSavingsCents = PLAN_PRICING.pro.monthlyCents * 12 - PLAN_PRICING.pro.yearlyCents;
  const bizCost = computePlanCostCents('business', interval, businessSeats);
  const bizDiscountedMonthlyCents = applyPromoDiscountCents(
    bizCost.effectiveMonthlyCents,
    activePromo
  );
  const bizDiscountedTotalCents = applyPromoDiscountCents(bizCost.totalCents, activePromo);
  const bizMonthlyAnnualizedCents =
    computePlanCostCents('business', 'month', businessSeats).totalCents * 12;
  const bizYearlyTotalCents = computePlanCostCents('business', 'year', businessSeats).totalCents;
  const bizAnnualSavingsDollars = Math.round(
    (bizMonthlyAnnualizedCents - bizYearlyTotalCents) / 100
  );
  const comparisonRows = getComparisonRows(interval);

  const handleCheckout = async (plan: 'pro' | 'business') => {
    setErrorMsg(null);
    if (!session?.user) {
      const nextUrl = `/pricing?plan=${plan}&interval=${interval}${
        plan === 'business' ? `&seats=${businessSeats}` : ''
      }`;
      window.location.assign(`/sign-up?next=${encodeURIComponent(nextUrl)}`);
      return;
    }
    if (!isOwner) {
      setErrorMsg('Only the workspace owner can manage subscriptions or change plans.');
      return;
    }
    if (!hasActivePaidSub && !termsAccepted) {
      setErrorMsg(
        'Please accept the Terms of Service (v2.0), Privacy Policy, Cookie Policy, and Refund Policy before checkout.'
      );
      termsCheckboxRef.current?.focus();
      termsCheckboxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    setLoadingAction(plan);
    try {
      const res = await fetch('/api/billing/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          plan,
          interval,
          ...(plan === 'business' ? { seats: businessSeats } : {}),
          ...(activePromo ? { promoCode: activePromo.code } : {}),
          ...(getActivePromoSource() ? { promoSource: getActivePromoSource() } : {}),
          ...(!hasActivePaidSub ? { acceptedTermsVersion: TERMS_VERSION } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        setErrorMsg(data.message || 'Unable to start checkout right now. Please try again.');
        setLoadingAction(null);
        return;
      }
      const checkoutCents =
        plan === 'business' ? bizDiscountedTotalCents : proDiscountedTotalCents;
      trackBeginCheckout({
        plan,
        interval,
        seats: plan === 'business' ? businessSeats : 1,
        valueUsd: checkoutCents / 100,
        coupon: activePromo?.code ?? null,
      });
      window.location.assign(data.url);
    } catch {
      setErrorMsg('Network error starting checkout. Please check your connection and try again.');
      setLoadingAction(null);
    }
  };

  const handleOpenPortal = async () => {
    setErrorMsg(null);
    setLoadingAction('portal');
    try {
      const res = await fetch('/api/billing/portal', {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        setErrorMsg(data.message || 'Unable to open billing portal.');
        setLoadingAction(null);
        return;
      }
      window.location.assign(data.url);
    } catch {
      setErrorMsg('Network error opening billing portal.');
      setLoadingAction(null);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F8F5] text-[#0D1912]">
      <Suspense fallback={null}>
        <PricingQuerySync onSync={handleSyncQuery} />
      </Suspense>
      <MarketingHeader active="pricing" />

      <main id="main-content" className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-16">
        {/* Hero — Zero sparkle pills */}
        <section className="text-center max-w-3xl mx-auto space-y-4">
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#1A6E35]">
            Transparent Pricing · 0% Platform Fee
          </p>
          <h1 className="font-display text-4xl sm:text-5xl lg:text-[54px] font-extrabold tracking-[-0.035em] text-[#0D1912] leading-[1.06]">
            Start free. Scale when your invoicing grows.
          </h1>
          <p className="text-sm sm:text-base text-[#4A5D52] leading-relaxed max-w-2xl mx-auto">
            Generate invoices privately without an account, sign in for 10 clean PDFs every month, or unlock unlimited
            branded invoicing, direct delivery, and team collaboration.
          </p>

          {/* Interval Toggle */}
          <div className="pt-2 flex items-center justify-center">
            <div
              role="group"
              aria-label="Billing interval"
              className="inline-flex items-center bg-white p-1 rounded-xl border border-slate-200 shadow-xs text-xs font-semibold"
            >
              <button
                type="button"
                aria-pressed={interval === 'month'}
                onClick={() => setInterval('month')}
                className={`px-4 py-2 min-h-[44px] sm:min-h-[36px] rounded-lg transition-colors cursor-pointer ${
                  interval === 'month'
                    ? 'bg-[#112A1F] text-[#9FE870]'
                    : 'text-[#4A5D52] hover:text-[#0D1912]'
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                aria-pressed={interval === 'year'}
                onClick={() => setInterval('year')}
                className={`px-4 py-2 min-h-[44px] sm:min-h-[36px] rounded-lg transition-colors inline-flex items-center gap-2 cursor-pointer ${
                  interval === 'year'
                    ? 'bg-[#112A1F] text-[#9FE870]'
                    : 'text-[#4A5D52] hover:text-[#0D1912]'
                }`}
              >
                <span>Yearly</span>
                <span
                  className={`px-2 py-0.5 text-[10px] font-bold rounded-full ${
                    interval === 'year'
                      ? 'bg-[#112A1F] text-[#9FE870]'
                      : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  Save 20%
                </span>
              </button>
            </div>
          </div>

          <p className="text-xs text-slate-600">
            Paying 2.9%–3.5% on client invoices?{' '}
            <Link
              href="/tools/payment-fee-calculator"
              className="font-semibold text-emerald-700 hover:text-emerald-900 underline underline-offset-2"
            >
              Calculate your annual fee savings →
            </Link>
          </p>

          {/* Early Adopter 25% Promo Banner or Subtle Promo Code Input */}
          {activePromo ? (
            <div
              role="status"
              className="max-w-xl mx-auto px-4 py-3 bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs rounded-xl flex items-center justify-between gap-3 text-left shadow-2xs"
            >
              <div className="flex items-start gap-2.5">
                <span className="w-6 h-6 rounded-full bg-[#112A1F] text-[#9FE870] inline-flex items-center justify-center shrink-0 mt-0.5">
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <div>
                  <p className="font-bold text-emerald-950">{activePromo.headline}</p>
                  <p className="text-[11px] text-emerald-800 mt-0.5">{activePromo.description}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={clearActivePromo}
                aria-label="Remove promo code"
                className="p-1 rounded-lg text-emerald-700 hover:text-emerald-950 hover:bg-emerald-100 transition-colors shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2">
              {!showPromoInput ? (
                <button
                  type="button"
                  aria-expanded={showPromoInput}
                  onClick={() => setShowPromoInput(true)}
                  className="text-xs font-medium text-slate-600 hover:text-emerald-800 underline underline-offset-2 min-h-[44px] sm:min-h-[32px] px-2 transition-colors cursor-pointer"
                >
                  Have an early-adopter promo code?
                </button>
              ) : (
                <form
                  onSubmit={handleApplyPromo}
                  className="flex items-center gap-2 bg-white border border-slate-200 rounded-xl p-1.5 shadow-2xs"
                >
                  <label htmlFor="pricing-promo-input" className="sr-only">
                    Promo code
                  </label>
                  <input
                    id="pricing-promo-input"
                    type="text"
                    value={promoDraft}
                    onChange={(e) => setPromoDraft(e.target.value)}
                    placeholder="Enter code (e.g. EARLY25)"
                    className="px-2.5 py-2 text-xs font-mono uppercase text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 rounded-md w-44"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded-lg bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Apply
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowPromoInput(false);
                      setPromoError(null);
                    }}
                    aria-label="Close promo code input"
                    className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </form>
              )}
              {promoError && <p className="text-[11px] text-rose-700 font-medium">{promoError}</p>}
            </div>
          )}

          {session?.user && requestedPlan && !hasActivePaidSub && !checkoutCanceled && (
            <div className="max-w-xl mx-auto px-4 py-3 bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-left">
              <span>
                <strong>Step 2 of 2:</strong> You&apos;re signed in! Ready to activate{' '}
                <strong>
                  {requestedPlan === 'pro'
                    ? `EgretBill Pro (${formatUsdCents(proDiscountedTotalCents)}/${interval === 'year' ? 'yr' : 'mo'})`
                    : `EgretBill Business (${businessSeats} seats · ${formatUsdCents(bizDiscountedTotalCents)}/${interval === 'year' ? 'yr' : 'mo'})`}
                </strong>
                {activePromo && (
                  <span className="font-semibold text-emerald-800">
                    {' '}
                    ({activePromo.percentOff}% off with {activePromo.code})
                  </span>
                )}
                .
              </span>
              <button
                type="button"
                disabled={loadingAction !== null}
                onClick={() => void handleCheckout(requestedPlan)}
                className="shrink-0 px-3.5 py-2 bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {loadingAction === requestedPlan ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Redirecting...</span>
                  </>
                ) : (
                  <>
                    <span>Continue to Checkout</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </div>
          )}

          {checkoutCanceled && (
            <div className="max-w-lg mx-auto px-4 py-3 bg-amber-50 border border-amber-200 text-amber-900 text-xs rounded-xl">
              Checkout was canceled — no charges were made. Choose any plan below whenever you are ready.
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="max-w-lg mx-auto px-4 py-3 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-xl"
            >
              {errorMsg}
            </div>
          )}

          {session?.user && isOwner && effectivePlan !== 'business' && !hasActivePaidSub && (
            <div className="max-w-xl mx-auto rounded-xl border border-slate-200 bg-white px-4 py-3 text-left shadow-2xs">
              <label className="flex items-start gap-2.5 text-xs text-slate-700 leading-relaxed cursor-pointer">
                <input
                  ref={termsCheckboxRef}
                  type="checkbox"
                  checked={termsAccepted}
                  onChange={(e) => handleTermsToggle(e.target.checked)}
                  required
                  className="mt-0.5 h-4 w-4 rounded border-slate-400 text-[#112A1F] focus:ring-2 focus:ring-emerald-700 shrink-0 cursor-pointer"
                />
                <span>
                  I agree to EgretBill&apos;s{' '}
                  <Link href="/terms" target="_blank" className="text-emerald-700 underline font-medium">
                    Terms of Service (v2.0)
                  </Link>
                  ,{' '}
                  <Link href="/privacy" target="_blank" className="text-emerald-700 underline font-medium">
                    Privacy Policy
                  </Link>
                  ,{' '}
                  <Link href="/cookies" target="_blank" className="text-emerald-700 underline font-medium">
                    Cookie Policy
                  </Link>
                  , and{' '}
                  <Link href="/refund-policy" target="_blank" className="text-emerald-700 underline font-medium">
                    Refund Policy
                  </Link>{' '}
                  for checkout via Dodo Payments.
                </span>
              </label>
            </div>
          )}
        </section>

        {/* 3 Tier Cards — Free, Pro (Most Popular), Business + sleek Guest Mode strip below */}
        <section className="grid grid-cols-1 lg:grid-cols-3 max-w-5xl mx-auto gap-6 items-stretch">
          {/* 1. Free Account */}
          <div className="order-3 lg:order-1 bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between space-y-6 shadow-2xs">
            <div className="space-y-4">
              <div>
                <p className="text-xs font-semibold text-slate-500">Personal cloud</p>
                <h2 className="text-xl font-bold text-slate-900 mt-1">Free Account</h2>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Clean, watermark-free PDFs synced across devices.
                </p>
              </div>
              <div className="pt-3 border-t border-slate-100">
                <div className="text-3xl font-bold font-mono tabular-nums text-slate-900">
                  $0<span className="text-xs font-sans font-medium text-slate-500">/mo</span>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">No credit card required</p>
              </div>
              <ul className="space-y-2.5 text-xs text-slate-700">
                {[
                  '10 watermark-free PDFs / month',
                  'Cloud sync (25 invoices, 5 clients, 10 items)',
                  'Logo preview in editor',
                  '3 classic invoice templates',
                  '1-click CSV Ledger & JSON export',
                  'Passwordless email verification login',
                ].map((f) => (
                  <li key={f} className="flex items-start gap-2">
                    <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-2">
              {session?.user ? (
                <Link
                  href="/builder"
                  className="w-full py-2.5 px-4 text-center border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold rounded-xl min-h-[44px] inline-flex items-center justify-center transition-colors"
                >
                  {effectivePlan === 'free' ? 'Current Plan' : 'Open Workspace'}
                </Link>
              ) : (
                <Link
                  href="/sign-up"
                  className="w-full py-2.5 px-4 text-center border border-slate-900 bg-white hover:bg-slate-50 text-slate-900 text-xs font-semibold rounded-xl min-h-[44px] inline-flex items-center justify-center transition-colors"
                >
                  Create Free Account
                </Link>
              )}
              <p className="text-[11px] text-slate-600 text-center leading-snug">
                No credit card · Free forever
              </p>
            </div>
          </div>

          {/* 2. Pro (Most Popular) — Crisp Volt Ledger card, zero glow ring */}
          <div className="order-1 lg:order-2 bg-white border-2 border-[#112A1F] rounded-2xl p-6 flex flex-col justify-between space-y-6 relative shadow-[0_12px_28px_rgba(11,31,22,0.1)]">
            <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-3.5 py-0.5 bg-[#112A1F] text-[#9FE870] font-mono text-[10.5px] font-bold uppercase tracking-[0.06em] rounded-full whitespace-nowrap">
              Most Popular
            </div>
            <div className="space-y-4">
              <div>
                <p className="text-xs font-semibold text-emerald-700">Freelancers &amp; solo</p>
                <h2 className="text-xl font-bold text-slate-900 mt-1">Pro</h2>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Unlimited branded invoicing with cloud storage and all 5 templates.
                </p>
              </div>
              <div className="pt-3 border-t border-slate-100">
                <div className="flex items-baseline gap-2">
                  {activePromo && (
                    <span className="text-lg font-mono tabular-nums text-slate-400 line-through">
                      {formatUsdCents(proCost.effectiveMonthlyCents)}
                    </span>
                  )}
                  <div className="text-3xl font-bold font-mono tabular-nums text-slate-900">
                    {formatUsdCents(proDiscountedMonthlyCents)}
                    <span className="text-xs font-sans font-medium text-slate-500">/mo</span>
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  {activePromo ? (
                    <>
                      <span className="font-semibold text-emerald-700">
                        {activePromo.percentOff}% off with {activePromo.code}
                      </span>{' '}
                      · {formatUsdCents(proDiscountedTotalCents)}/{interval === 'year' ? 'year' : 'month'}
                    </>
                  ) : interval === 'year' ? (
                    <>
                      Billed {formatUsdCents(proCost.totalCents)}/year ·{' '}
                      <span className="font-semibold text-emerald-700">
                        Save 20% ({formatUsdCents(proAnnualSavingsCents)}/yr off)
                      </span>
                    </>
                  ) : (
                    'Billed monthly · cancel anytime'
                  )}
                </p>
              </div>
              <ul className="space-y-2.5 text-xs text-slate-700">
                {[
                  'Unlimited watermark-free PDFs & custom logo exports',
                  'Unlimited cloud invoices, clients & items',
                  'All 5 templates (+ Modern & Bold)',
                  'Direct Email, WhatsApp & Hosted Viewed Links',
                  'E-signed estimates, deposits & 1-click convert',
                  'No-Login Client Hub, optional auto late fees & estimate agreements',
                  'Simple Expense & Receipt Log (bundled into Tax Prep ZIP)',
                  'Optional Time Tracker → 1-click invoice',
                  'Recurring invoices, reminders, payable statements, auto-receipts, credit notes & attachments',
                  'Optional Autopilot (drafts only), 1-tap Interac/Zelle/Check logging & installable phone & desktop app',
                ].map((f) => (
                  <li key={f} className="flex items-start gap-2">
                    <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
            </div>

            {workspaceLoading ? (
              <button
                type="button"
                disabled
                className="w-full py-2.5 px-4 bg-slate-100 border border-slate-200 text-slate-500 text-xs font-semibold rounded-xl inline-flex items-center justify-center min-h-[44px] cursor-wait"
              >
                Checking plan...
              </button>
            ) : effectivePlan === 'pro' ? (
              hasActivePaidSub ? (
                <button
                  type="button"
                  disabled={loadingAction !== null}
                  onClick={() => void handleOpenPortal()}
                  className="w-full py-2.5 px-4 bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors cursor-pointer min-h-[42px]"
                >
                  <span>{loadingAction === 'portal' ? 'Opening...' : 'Manage Pro Plan'}</span>
                </button>
              ) : (
                <div className="space-y-2">
                  <button
                    type="button"
                    disabled
                    className="w-full py-2.5 px-4 bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold rounded-xl inline-flex items-center justify-center gap-2 min-h-[44px] cursor-default"
                  >
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Current Plan (Pro)</span>
                  </button>
                  <p className="text-[11px] text-slate-500 text-center leading-snug">
                    Complimentary access · no recurring charge
                  </p>
                </div>
              )
            ) : effectivePlan === 'business' ? (
              <div className="space-y-2">
                <div className="w-full py-2.5 px-4 bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold rounded-xl inline-flex items-center justify-center min-h-[44px]">
                  Included in Business
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={loadingAction !== null}
                  onClick={() => void handleCheckout('pro')}
                  className="w-full py-2.5 px-4 bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer shadow-xs min-h-[44px]"
                >
                  {loadingAction === 'pro' ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Redirecting...</span>
                    </>
                  ) : (
                    <>
                      <span>{hasActivePaidSub ? 'Switch via Billing Portal' : 'Upgrade to Pro'}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
                <p className="text-[11px] text-slate-500 text-center leading-snug">
                  {session?.user && workspace && workspace.trialEligible === false
                    ? 'Cancel anytime · Keep access to period end'
                    : '7-day free trial · Cancel anytime before Day 7'}
                </p>
              </div>
            )}
          </div>

          {/* 3. Business */}
          <div className="order-2 lg:order-3 bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between space-y-6 shadow-2xs">
            <div className="space-y-4">
              <div>
                <p className="text-xs font-semibold text-slate-500">Teams &amp; agencies</p>
                <h2 className="text-xl font-bold text-slate-900 mt-1 flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-slate-700" />
                  <span>Business</span>
                </h2>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Shared workspace with 3 seats included and role-based access.
                </p>
              </div>
              <div className="pt-3 border-t border-slate-100 space-y-3">
                <div>
                  <div className="flex items-baseline gap-2">
                    {activePromo && (
                      <span className="text-lg font-mono tabular-nums text-slate-400 line-through">
                        {formatUsdCents(bizCost.effectiveMonthlyCents)}
                      </span>
                    )}
                    <div className="text-3xl font-bold font-mono tabular-nums text-slate-900">
                      {formatUsdCents(bizDiscountedMonthlyCents)}
                      <span className="text-xs font-sans font-medium text-slate-500">/mo</span>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    {activePromo ? (
                      <>
                        <span className="font-semibold text-emerald-700">
                          {activePromo.percentOff}% off with {activePromo.code}
                        </span>{' '}
                        · {formatUsdCents(bizDiscountedTotalCents)}/{interval === 'year' ? 'year' : 'month'} for{' '}
                        {businessSeats} seats
                      </>
                    ) : interval === 'year' ? (
                      <>
                        Billed {formatUsdCents(bizCost.totalCents)}/year for {businessSeats} seats ·{' '}
                        <span className="font-semibold text-emerald-700">
                          Save 20% (${bizAnnualSavingsDollars}/yr off)
                        </span>
                      </>
                    ) : (
                      `Billed ${formatUsdCents(bizCost.totalCents)}/month for ${businessSeats} seats`
                    )}
                  </p>
                </div>

                {/* Interactive Seat Picker */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-2">
                  <div className="text-[11px]">
                    <span className="font-semibold text-slate-900">Team Seats</span>
                    <span className="block text-slate-500">
                      {activePromo
                        ? interval === 'year'
                          ? `3 incl. · +${formatUsdCents(applyPromoDiscountCents(Math.round(PLAN_PRICING.business.extraSeatYearlyCents! / 12), activePromo))}/mo (${formatUsdCents(applyPromoDiscountCents(PLAN_PRICING.business.extraSeatYearlyCents!, activePromo))}/yr) · ${activePromo.percentOff}% off`
                          : `3 incl. · +${formatUsdCents(applyPromoDiscountCents(PLAN_PRICING.business.extraSeatMonthlyCents!, activePromo))}/mo extra · ${activePromo.percentOff}% off`
                        : `3 incl. · +${interval === 'year' ? '$5/mo ($60/yr)' : '$7/mo'} extra`}
                    </span>
                  </div>
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label="Decrease seats"
                      disabled={businessSeats <= BUSINESS_INCLUDED_SEATS}
                      onClick={() =>
                        setBusinessSeats((s) => Math.max(BUSINESS_INCLUDED_SEATS, s - 1))
                      }
                      className="w-11 h-11 sm:w-8 sm:h-8 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 flex items-center justify-center disabled:opacity-40 cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-8 text-center font-mono tabular-nums text-xs font-bold text-slate-900">
                      {businessSeats}
                    </span>
                    <button
                      type="button"
                      aria-label="Increase seats"
                      disabled={businessSeats >= MAX_BUSINESS_SEATS}
                      onClick={() =>
                        setBusinessSeats((s) => Math.min(MAX_BUSINESS_SEATS, s + 1))
                      }
                      className="w-11 h-11 sm:w-8 sm:h-8 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 flex items-center justify-center disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              <ul className="space-y-2.5 text-xs text-slate-700">
                {[
                  'Everything in Pro, unlimited',
                  '3 paid seats included + up to 5 free Accountant & Approver seats',
                  '6 roles: Owner, Admin, Member, Viewer, Accountant & Approver',
                  'Invoice approval workflow & workspace Audit Logs',
                  '1-click CSV Ledger export for accountants',
                  'Optional Autopilot (drafts only), Tax Prep packs, 1-tap Interac/Zelle/Check & installable app',
                  'Email team invitations & prorated seat changes',
                ].map((f) => (
                  <li key={f} className="flex items-start gap-2">
                    <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
            </div>

            {workspaceLoading ? (
              <button
                type="button"
                disabled
                className="w-full py-2.5 px-4 bg-slate-100 border border-slate-200 text-slate-500 text-xs font-semibold rounded-xl inline-flex items-center justify-center min-h-[44px] cursor-wait"
              >
                Checking plan...
              </button>
            ) : effectivePlan === 'business' ? (
              hasActivePaidSub ? (
                <Link
                  href="/settings/team"
                  className="w-full py-2.5 px-4 text-center bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] text-xs font-semibold rounded-xl transition-colors min-h-[42px] inline-flex items-center justify-center"
                >
                  Manage Team &amp; Seats
                </Link>
              ) : (
                <div className="space-y-2">
                  <button
                    type="button"
                    disabled
                    className="w-full py-2.5 px-4 bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold rounded-xl inline-flex items-center justify-center gap-2 min-h-[44px] cursor-default"
                  >
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Current Plan (Business)</span>
                  </button>
                  <p className="text-[11px] text-slate-500 text-center leading-snug">
                    Complimentary access · no recurring charge
                  </p>
                </div>
              )
            ) : (
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={loadingAction !== null}
                  onClick={() => void handleCheckout('business')}
                  className="w-full py-2.5 px-4 bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer min-h-[44px]"
                >
                  {loadingAction === 'business' ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Redirecting...</span>
                    </>
                  ) : (
                    <>
                      <span>
                        {hasActivePaidSub ? 'Manage in Billing Portal' : 'Upgrade to Business'}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
                <p className="text-[11px] text-slate-500 text-center leading-snug">
                  {session?.user && workspace && workspace.trialEligible === false
                    ? 'Cancel anytime · Keep access to period end'
                    : '7-day free trial · Cancel anytime before Day 7'}
                </p>
              </div>
            )}
          </div>
        </section>

        {/* Switching reassurance (plain English, no price changes) */}
        <p className="max-w-5xl mx-auto text-center text-xs sm:text-sm font-semibold text-[#2F4338]">
          Switch in 60 seconds with guided CSV import · AI stays off unless you turn it on
        </p>

        {/* Sleek Guest Mode Strip */}
        <div className="max-w-5xl mx-auto rounded-2xl border border-[#DCE6DF] bg-white px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
          <p className="text-xs sm:text-sm text-[#2F4338] leading-relaxed">
            Just need one quick invoice? Try <strong className="font-bold text-[#0D1912]">Guest Mode</strong> free without signing up — 2 PDFs/day saved privately in your browser.
          </p>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowSamplePreview(true)}
              className="inline-flex items-center justify-center gap-1.5 px-4 h-9 rounded-full border border-[#D4DFD7] bg-white hover:bg-[#EFF5F0] text-xs font-semibold text-[#112A1F] whitespace-nowrap cursor-pointer transition-colors"
            >
              <span>Preview Sample Output</span>
            </button>
            <Link
              href="/builder"
              className="inline-flex items-center justify-center gap-1.5 px-4 h-9 rounded-full border border-[#D4DFD7] bg-[#F5F8F5] hover:bg-[#EFF5F0] text-xs font-bold text-[#112A1F] whitespace-nowrap shrink-0 transition-colors"
            >
              <span>Use as Guest →</span>
            </Link>
          </div>
        </div>

        {/* Enhanced Trust Strip (single clear 7-day free trial offer for new subscribers) */}
        <section className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5 shadow-2xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                <p className="text-xs sm:text-sm font-bold text-slate-900">
                  Global Checkout &amp; Tax Compliance via Dodo Payments (Merchant of Record)
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full self-start sm:self-auto">
                <Lock className="w-3 h-3 shrink-0" />
                <span>0% platform transaction fees</span>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 text-xs">
              <div className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-1">
                <p className="font-bold text-slate-900 flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span>Global Payment Methods</span>
                </p>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Cards, Apple Pay, Google Pay, PayPal &amp; UPI accepted at checkout.
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-1">
                <p className="font-bold text-slate-900 flex items-center gap-1.5">
                  <Receipt className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span>Auto VAT / GST Receipts</span>
                </p>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Merchant of Record tax calculation &amp; compliant global tax invoices issued automatically.
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-1">
                <p className="font-bold text-slate-900 flex items-center gap-1.5">
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span>CSV Ledger &amp; JSON Export</span>
                </p>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  1-click spreadsheet CSV ledger and JSON backup included across every plan.
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-1">
                <p className="font-bold text-slate-900 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span>7-Day Free Trial</span>
                </p>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Try Pro or Business free for 7 days before your first charge. Cancel anytime before Day 7 to pay $0.
                </p>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[11px] text-slate-600">
              <span>We never delete your data on downgrade</span>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">
                ·
              </span>
              <span>Self-serve Dodo Billing Portal</span>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>
                  Support:{' '}
                  <a
                    href="mailto:support@egretbill.com"
                    className="font-semibold text-emerald-800 hover:underline"
                  >
                    support@egretbill.com
                  </a>
                </span>
              </span>
            </div>
          </div>
        </section>

        {/* Value Economics: Why Freelancers & Agencies Switch */}
        <section className="space-y-6">
          <div className="text-center max-w-2xl mx-auto space-y-1.5">
            <h2 className="text-2xl font-bold text-slate-900 tracking-tight">
              Why Freelancers &amp; Agencies Switch
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              Clear annual math with $0 per-invoice fees, predictable team pricing, and full data export on every plan.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-stretch">
            <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between space-y-4 shadow-2xs">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <p className="text-xs font-bold text-slate-900">Solo Freelancers</p>
                  <span className="px-2.5 py-0.5 text-[11px] font-bold rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 tabular-nums">
                    Save $120+/yr
                  </span>
                </div>
                <div className="pt-2 border-t border-slate-100">
                  <p className="text-xs font-semibold text-emerald-800">Pro Yearly</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                    $12<span className="text-xs font-sans font-medium text-slate-500">/mo</span>{' '}
                    <span className="text-xs font-sans font-semibold text-slate-500">($144/yr)</span>
                  </p>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Unlimited clean PDFs, custom logo, e-signed estimates, recurring invoices, automated reminders, payable statements &amp; Email + WhatsApp send.
                </p>
              </div>
              <p className="pt-3 border-t border-slate-100 text-[11px] text-slate-500 tabular-nums">
                Invoice Simple Unlimited ($264/yr) or FreshBooks Lite ($276/yr, 5-client cap) vs EgretBill Pro ($144/yr)
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between space-y-4 shadow-2xs">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <p className="text-xs font-bold text-slate-900">5-Person Teams</p>
                  <span className="px-2.5 py-0.5 text-[11px] font-bold rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 tabular-nums">
                    Save $324–$732/yr
                  </span>
                </div>
                <div className="pt-2 border-t border-slate-100">
                  <p className="text-xs font-semibold text-slate-700">Business Yearly</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                    $38<span className="text-xs font-sans font-medium text-slate-500">/mo</span>{' '}
                    <span className="text-xs font-sans font-semibold text-slate-500">($456/yr)</span>
                  </p>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  $28/mo (3 seats) + 2 × $5/mo extra seats (or $49/mo billed monthly), plus up to 5 free Accountant &amp; Approver seats across 6 roles.
                </p>
              </div>
              <p className="pt-3 border-t border-slate-100 text-[11px] text-slate-500 tabular-nums">
                FreshBooks Plus + 4 seats ($1,044/yr) or QuickBooks Essentials/Plus ($780–$1,188/yr) vs EgretBill Business ($456/yr)
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between space-y-4 shadow-2xs">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <p className="text-xs font-bold text-slate-900">Zero Lock-In Guarantee</p>
                  <span className="px-2.5 py-0.5 text-[11px] font-semibold rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                    100% Portable
                  </span>
                </div>
                <div className="pt-2 border-t border-slate-100">
                  <p className="text-xs font-semibold text-slate-700">Your Workspace, Your Rules</p>
                  <p className="text-lg font-bold text-slate-900 mt-1 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                    <span>Cancel in 1 click anytime</span>
                  </p>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  1-click CSV Ledger &amp; JSON export anytime, 0% platform transaction fees, Dodo Billing Portal self-serve cancellation, and we never delete your invoices if you downgrade to Free.
                </p>
              </div>
              <p className="pt-3 border-t border-slate-100 text-[11px] text-slate-500">
                7-day free trial for eligible new users · Cancel anytime
              </p>
            </div>
          </div>
        </section>

        {/* Full Comparison Table */}
        <section className="space-y-4">
          <div className="text-center space-y-1">
            <h2 className="text-2xl font-bold text-slate-900 tracking-tight">
              Compare Plans Side by Side
            </h2>
            <p className="text-xs text-slate-600">
              Every tier includes multi-currency support, discounts, tax calculation, 1-click CSV Ledger export, and JSON portability.
            </p>
          </div>
          <p className="md:hidden text-right text-[11px] font-medium text-slate-600">
            Swipe to compare all plans →
          </p>
          <div className="relative bg-white border border-slate-200 rounded-2xl overflow-x-auto shadow-2xs">
            <table className="w-full text-left border-collapse min-w-[640px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3.5 px-4 sm:px-5 sticky left-0 bg-slate-50 z-10 shadow-[2px_0_4px_-2px_rgba(15,23,42,0.08)]">
                    Feature
                  </th>
                  <th className="py-3.5 px-4 text-center">Guest</th>
                  <th className="py-3.5 px-4 text-center">Free Account</th>
                  <th className="py-3.5 px-4 text-center text-emerald-800 bg-emerald-50/40">
                    Pro
                  </th>
                  <th className="py-3.5 px-4 text-center text-slate-900">Business</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {comparisonRows.map((row) => (
                  <tr key={row.feature} className="group hover:bg-slate-50/60 transition-colors">
                    <td className="py-3.5 px-4 sm:px-5 font-semibold text-slate-900 sticky left-0 bg-white group-hover:bg-slate-50 z-10 shadow-[2px_0_4px_-2px_rgba(15,23,42,0.08)]">
                      {row.feature}
                    </td>
                    <td className="py-3.5 px-4 text-center">{renderCell(row.guest)}</td>
                    <td className="py-3.5 px-4 text-center">{renderCell(row.free)}</td>
                    <td className="py-3.5 px-4 text-center bg-emerald-50/25">
                      {renderCell(row.pro)}
                    </td>
                    <td className="py-3.5 px-4 text-center">{renderCell(row.business)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* FAQ */}
        <section className="max-w-3xl mx-auto space-y-5">
          <h2 className="text-2xl font-bold text-slate-900 tracking-tight text-center">
            Billing Frequently Asked Questions
          </h2>
          <div className="space-y-3">
            {PRICING_FAQS.map((item) => (
              <div
                key={item.q}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5 shadow-2xs"
              >
                <h3 className="text-sm font-bold text-slate-900">{item.q}</h3>
                <p className="text-xs text-slate-600 leading-relaxed">{renderFaqAnswer(item)}</p>
              </div>
            ))}
          </div>
        </section>
        {/* Concise Global Tax, Local Export & Promo Summary (SSR plain text) */}
        <section
          aria-label="Global tax, local exports, and early adopter offer"
          className="max-w-5xl mx-auto bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-2xs"
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 text-xs text-slate-600 leading-relaxed">
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-slate-900">18 Currencies &amp; Dual Tax</h2>
              <p>
                Built for small businesses across English-speaking markets (US, Canada, UK,
                Australia, New Zealand, and Ireland). Bill in 18 ISO currencies including USD, CAD,
                GBP, AUD, NZD, EUR, SEK, DKK, and NOK in clean English PDFs with dual tax lines
                (e.g.,{' '}
                <Link
                  href="/answers/quebec-gst-qst-invoice-generator"
                  className="text-emerald-800 underline underline-offset-2 hover:text-emerald-950"
                >
                  Quebec GST 5% + QST 9.975%
                </Link>
                ).
              </p>
            </div>
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-slate-900">
                Local PDF &amp; Optional Beta XRechnung
              </h2>
              <p>
                Save PDFs straight from your browser&apos;s print dialog with no server upload, or
                export a 1-click 20-column CSV spreadsheet and JSON backup on any plan. Optional
                EU/German toggles (Reverse Charge, Small-Business Exemption, and optional beta
                browser-local XRechnung 3.0 XML — validate before statutory filing) live under
                Advanced Settings.
              </p>
            </div>
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-slate-900">Optional EARLY25 Offer</h2>
              <p>
                Standard list prices are $15/mo Pro ($144/yr) and $35/mo Business ($336/yr, 3
                seats). Early adopters visiting via{' '}
                <Link
                  href="/pricing?promo=EARLY25"
                  className="text-emerald-800 underline underline-offset-2 hover:text-emerald-950"
                >
                  ?promo=EARLY25
                </Link>{' '}
                get 25% off at Dodo Payments checkout (Pro $11.25/mo or $108/yr; Business $26.25/mo
                or $252/yr).
              </p>
            </div>
          </div>
        </section>

        {/* Compare With Alternatives (AEO & SEO internal link hub) */}
        <section className="max-w-5xl mx-auto bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-4 shadow-2xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-slate-900 tracking-tight">
                Comparing EgretBill with other invoicing tools?
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Read our honest side-by-side comparisons on pricing, watermarks, no-signup mode,
                and team seats.
              </p>
            </div>
            <Link
              href="/alternatives"
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-900 inline-flex items-center gap-1 shrink-0"
            >
              <span>View all comparisons</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs font-semibold">
            <Link
              href="/compare/invoice2go-alternative"
              className="flex items-center px-3.5 py-2.5 rounded-xl border border-slate-200 hover:border-emerald-300 bg-slate-50/70 hover:bg-emerald-50/40 text-slate-800 transition-colors"
            >
              EgretBill vs Invoice2go
            </Link>
            <Link
              href="/compare/bill-com-alternative"
              className="flex items-center px-3.5 py-2.5 rounded-xl border border-slate-200 hover:border-emerald-300 bg-slate-50/70 hover:bg-emerald-50/40 text-slate-800 transition-colors"
            >
              EgretBill vs BILL
            </Link>
            <Link
              href="/compare/wave-alternative"
              className="flex items-center px-3.5 py-2.5 rounded-xl border border-slate-200 hover:border-emerald-300 bg-slate-50/70 hover:bg-emerald-50/40 text-slate-800 transition-colors"
            >
              EgretBill vs Wave
            </Link>
            <Link
              href="/compare/invoice-simple-alternative"
              className="flex items-center px-3.5 py-2.5 rounded-xl border border-slate-200 hover:border-emerald-300 bg-slate-50/70 hover:bg-emerald-50/40 text-slate-800 transition-colors"
            >
              EgretBill vs Invoice Simple
            </Link>
            <Link
              href="/compare/zoho-invoice-alternative"
              className="flex items-center px-3.5 py-2.5 rounded-xl border border-slate-200 hover:border-emerald-300 bg-slate-50/70 hover:bg-emerald-50/40 text-slate-800 transition-colors"
            >
              EgretBill vs Zoho Invoice
            </Link>
            <Link
              href="/compare/freshbooks-alternative"
              className="flex items-center px-3.5 py-2.5 rounded-xl border border-slate-200 hover:border-emerald-300 bg-slate-50/70 hover:bg-emerald-50/40 text-slate-800 transition-colors"
            >
              EgretBill vs FreshBooks
            </Link>
            <Link
              href="/compare/paypal-invoicing-alternative"
              className="flex items-center px-3.5 py-2.5 rounded-xl border border-slate-200 hover:border-emerald-300 bg-slate-50/70 hover:bg-emerald-50/40 text-slate-800 transition-colors"
            >
              EgretBill vs PayPal Invoicing
            </Link>
            <Link
              href="/compare/quickbooks-invoicing-alternative"
              className="flex items-center px-3.5 py-2.5 rounded-xl border border-slate-200 hover:border-emerald-300 bg-slate-50/70 hover:bg-emerald-50/40 text-slate-800 transition-colors"
            >
              EgretBill vs QuickBooks Online
            </Link>
            <Link
              href="/compare/square-invoices-alternative"
              className="flex items-center px-3.5 py-2.5 rounded-xl border border-slate-200 hover:border-emerald-300 bg-slate-50/70 hover:bg-emerald-50/40 text-slate-800 transition-colors"
            >
              EgretBill vs Square Invoices
            </Link>
            <Link
              href="/compare/xero-invoicing-alternative"
              className="flex items-center px-3.5 py-2.5 rounded-xl border border-slate-200 hover:border-emerald-300 bg-slate-50/70 hover:bg-emerald-50/40 text-slate-800 transition-colors"
            >
              EgretBill vs Xero
            </Link>
          </div>
        </section>
      </main>

      <SiteFooter />
      <SampleOutputPreviewModal
        open={showSamplePreview}
        onClose={() => setShowSamplePreview(false)}
      />
    </div>
  );
}
