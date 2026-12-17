'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CreditCard,
  Loader2,
  Minus,
  Plus,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import {
  BUSINESS_INCLUDED_SEATS,
  computePlanCostCents,
  formatUsdCents,
  MAX_BUSINESS_SEATS,
  type BillingInterval,
} from '../../lib/billing/plans';
import { useSession } from '../../lib/auth-client';
import type { WorkspaceApiResponse } from '../../lib/repo/types';
import { SiteFooter } from '../../components/SiteFooter';

interface ComparisonRow {
  feature: string;
  guest: string | boolean;
  free: string | boolean;
  pro: string | boolean;
  business: string | boolean;
}

const COMPARISON_ROWS: ComparisonRow[] = [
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
    guest: false,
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
    feature: 'Direct Email & WhatsApp send (Stage 4)',
    guest: false,
    free: false,
    pro: true,
    business: true,
  },
  {
    feature: 'Team seats & role permissions',
    guest: false,
    free: false,
    pro: '1 owner',
    business: '3 seats incl. (+ $4.99/seat)',
  },
];

const FAQS = [
  {
    q: 'Can I keep using FreeInvoice without creating an account?',
    a: 'Yes! Private Guest Mode requires zero sign-up. You can create and download up to 2 watermarked PDFs per day with drafts saved locally in your browser.',
  },
  {
    q: 'What happens to my data if I cancel or downgrade?',
    a: 'We never delete your invoices, clients, or items. When a paid plan ends, your workspace returns to Free, all existing records remain viewable and exportable as JSON, and you can upgrade again anytime.',
  },
  {
    q: 'How does Business team seat pricing work?',
    a: 'Business starts at $19.99/month (or $192/year) and includes 3 seats right away. Need more teammates? Add extra seats anytime for $4.99/seat/month (or $48/seat/year) — Stripe automatically prorates mid-cycle changes.',
  },
  {
    q: 'Do you offer refunds?',
    a: 'Yes — every first-time Pro or Business subscription is covered by our 14-day money-back guarantee. See our Refund Policy for full details.',
  },
];

function renderCell(val: string | boolean) {
  if (val === true) {
    return <Check className="w-4 h-4 text-emerald-700 mx-auto" aria-label="Included" />;
  }
  if (val === false) {
    return <X className="w-4 h-4 text-gray-300 mx-auto" aria-label="Not included" />;
  }
  return <span className="text-xs text-gray-800 font-medium">{val}</span>;
}

function PricingContent() {
  const searchParams = useSearchParams();
  const { data: session } = useSession();

  const initialInterval: BillingInterval =
    searchParams.get('interval') === 'month' ? 'month' : 'year';
  const checkoutCanceled = searchParams.get('checkout') === 'canceled';

  const [interval, setInterval] = useState<BillingInterval>(initialInterval);
  const [businessSeats, setBusinessSeats] = useState<number>(BUSINESS_INCLUDED_SEATS);
  const [workspace, setWorkspace] = useState<WorkspaceApiResponse | null>(null);
  const [loadingAction, setLoadingAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!session?.user) {
      return;
    }
    let alive = true;
    fetch('/api/v1/workspace', { cache: 'no-store', credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: WorkspaceApiResponse | null) => {
        if (alive && data) setWorkspace(data);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [session?.user]);

  const effectivePlan = workspace?.effectivePlan ?? (session?.user ? 'free' : 'guest');
  const hasActivePaidSub = Boolean(workspace?.organization.hasActiveSubscription);
  const isOwner = !workspace || workspace.role === 'owner';

  const proCost = computePlanCostCents('pro', interval, 1);
  const bizCost = computePlanCostCents('business', interval, businessSeats);

  const handleCheckout = async (plan: 'pro' | 'business') => {
    setErrorMsg(null);
    if (!session?.user) {
      const nextUrl = `/pricing?plan=${plan}&interval=${interval}${
        plan === 'business' ? `&seats=${businessSeats}` : ''
      }`;
      window.location.href = `/login?next=${encodeURIComponent(nextUrl)}`;
      return;
    }
    if (!isOwner) {
      setErrorMsg('Only the workspace owner can manage subscriptions or change plans.');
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
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        setErrorMsg(data.message || 'Unable to start checkout right now. Please try again.');
        setLoadingAction(null);
        return;
      }
      window.location.href = data.url;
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
      window.location.href = data.url;
    } catch {
      setErrorMsg('Network error opening billing portal.');
      setLoadingAction(null);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-gray-50 text-gray-900">
      {/* Top Bar */}
      <header className="bg-white border-b border-gray-200 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold text-gray-900 hover:opacity-80 transition-opacity"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Invoice Generator</span>
          </Link>

          <div className="flex items-center gap-3 text-xs font-semibold">
            {session?.user ? (
              <>
                <Link
                  href="/settings/billing"
                  className="px-3 py-1.5 rounded-sm border border-gray-200 bg-gray-50 hover:bg-gray-100 text-gray-800 inline-flex items-center gap-1.5"
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>Billing</span>
                </Link>
                <Link
                  href="/settings/team"
                  className="px-3 py-1.5 rounded-sm border border-gray-200 bg-gray-50 hover:bg-gray-100 text-gray-800 inline-flex items-center gap-1.5"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Team</span>
                </Link>
              </>
            ) : (
              <Link
                href="/login?next=/pricing"
                className="px-3.5 py-1.5 rounded-sm bg-gray-900 hover:bg-gray-800 text-white"
              >
                Sign in free
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-14">
        {/* Hero */}
        <section className="text-center max-w-3xl mx-auto space-y-4">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm bg-emerald-50 border border-emerald-200 text-emerald-900 text-[11px] font-bold uppercase tracking-wider">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Simple, Transparent Pricing</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-gray-900">
            Start free. Scale when your invoicing grows.
          </h1>
          <p className="text-sm sm:text-base text-gray-600 leading-relaxed">
            Generate invoices privately without an account, sign in for 10 clean PDFs every month, or unlock unlimited
            branded invoicing and team collaboration.
          </p>

          {/* Interval Toggle */}
          <div className="pt-3 flex items-center justify-center">
            <div className="inline-flex items-center bg-white p-1 rounded-sm border border-gray-300 shadow-xs text-xs font-bold">
              <button
                type="button"
                onClick={() => setInterval('month')}
                className={`px-4 py-2 rounded-sm transition-colors cursor-pointer ${
                  interval === 'month'
                    ? 'bg-gray-900 text-white'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setInterval('year')}
                className={`px-4 py-2 rounded-sm transition-colors inline-flex items-center gap-2 cursor-pointer ${
                  interval === 'year'
                    ? 'bg-gray-900 text-white'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                <span>Yearly</span>
                <span
                  className={`px-1.5 py-0.5 text-[10px] font-bold rounded-sm ${
                    interval === 'year'
                      ? 'bg-emerald-500 text-white'
                      : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  Save 20%
                </span>
              </button>
            </div>
          </div>

          {checkoutCanceled && (
            <div className="max-w-lg mx-auto px-4 py-2.5 bg-amber-50 border border-amber-200 text-amber-900 text-xs rounded-sm">
              Checkout was canceled — no charges were made. Choose any plan below whenever you are ready.
            </div>
          )}

          {errorMsg && (
            <div className="max-w-lg mx-auto px-4 py-2.5 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-sm">
              {errorMsg}
            </div>
          )}
        </section>

        {/* 4 Tier Cards */}
        <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5 items-stretch">
          {/* 1. Guest */}
          <div className="bg-white border border-gray-200 rounded-sm p-6 flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
                  No Login Needed
                </p>
                <h2 className="text-xl font-extrabold text-gray-900 mt-0.5">Guest</h2>
                <p className="text-xs text-gray-600 mt-1">
                  Quick one-off invoices stored privately in your browser.
                </p>
              </div>
              <div className="pt-2 border-t border-gray-100">
                <div className="text-3xl font-extrabold text-gray-900">
                  $0<span className="text-xs font-medium text-gray-500"> forever</span>
                </div>
                <p className="text-[11px] text-gray-500 mt-1">No account required</p>
              </div>
              <ul className="space-y-2 text-xs text-gray-700">
                {[
                  '2 PDF downloads per day',
                  'Small footer watermark',
                  'Browser-only local storage',
                  '3 classic invoice templates',
                  'JSON backup & restore',
                ].map((f) => (
                  <li key={f} className="flex items-start gap-2">
                    <Check className="w-3.5 h-3.5 text-gray-500 shrink-0 mt-0.5" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
            </div>

            <Link
              href="/"
              className="w-full py-2.5 px-4 text-center border border-gray-300 bg-white hover:bg-gray-50 text-gray-900 text-xs font-bold uppercase tracking-wider rounded-sm transition-colors"
            >
              Use as Guest
            </Link>
          </div>

          {/* 2. Free Account */}
          <div className="bg-white border border-gray-200 rounded-sm p-6 flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
                  Personal Cloud
                </p>
                <h2 className="text-xl font-extrabold text-gray-900 mt-0.5">Free Account</h2>
                <p className="text-xs text-gray-600 mt-1">
                  Clean, watermark-free PDFs synced across devices.
                </p>
              </div>
              <div className="pt-2 border-t border-gray-100">
                <div className="text-3xl font-extrabold text-gray-900">
                  $0<span className="text-xs font-medium text-gray-500">/mo</span>
                </div>
                <p className="text-[11px] text-gray-500 mt-1">No credit card required</p>
              </div>
              <ul className="space-y-2 text-xs text-gray-700">
                {[
                  '10 watermark-free PDFs / month',
                  'Cloud sync (25 invoices, 5 clients, 10 items)',
                  'Logo preview in editor',
                  '3 classic invoice templates',
                  'Passwordless email & Google login',
                ].map((f) => (
                  <li key={f} className="flex items-start gap-2">
                    <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
            </div>

            {session?.user ? (
              <Link
                href="/"
                className="w-full py-2.5 px-4 text-center border border-gray-300 bg-gray-50 text-gray-700 text-xs font-bold uppercase tracking-wider rounded-sm"
              >
                {effectivePlan === 'free' ? 'Current Plan' : 'Open Workspace'}
              </Link>
            ) : (
              <Link
                href="/login"
                className="w-full py-2.5 px-4 text-center border border-gray-900 bg-white hover:bg-gray-50 text-gray-900 text-xs font-bold uppercase tracking-wider rounded-sm transition-colors"
              >
                Create Free Account
              </Link>
            )}
          </div>

          {/* 3. Pro (Most Popular) */}
          <div className="bg-white border-2 border-gray-900 rounded-sm p-6 flex flex-col justify-between space-y-6 relative shadow-md">
            <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-2.5 py-0.5 bg-gray-900 text-white text-[10px] font-bold uppercase tracking-wider rounded-sm whitespace-nowrap">
              Most Popular
            </div>
            <div className="space-y-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                  Freelancers &amp; Solo
                </p>
                <h2 className="text-xl font-extrabold text-gray-900 mt-0.5">Pro</h2>
                <p className="text-xs text-gray-600 mt-1">
                  Unlimited branded invoicing with cloud storage and all templates.
                </p>
              </div>
              <div className="pt-2 border-t border-gray-100">
                <div className="text-3xl font-extrabold text-gray-900">
                  {formatUsdCents(proCost.effectiveMonthlyCents)}
                  <span className="text-xs font-medium text-gray-500">/mo</span>
                </div>
                <p className="text-[11px] text-gray-500 mt-1">
                  {interval === 'year'
                    ? `Billed ${formatUsdCents(proCost.totalCents)}/year (2 months free)`
                    : 'Billed monthly · cancel anytime'}
                </p>
              </div>
              <ul className="space-y-2 text-xs text-gray-700">
                {[
                  'Unlimited watermark-free PDFs',
                  'Custom business logo on PDF exports',
                  'Unlimited cloud invoices, clients & items',
                  'All 5 templates (+ Modern & Bold)',
                  'Direct Email & WhatsApp sending (Stage 4)',
                  '14-day money-back guarantee',
                ].map((f) => (
                  <li key={f} className="flex items-start gap-2">
                    <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
            </div>

            {effectivePlan === 'pro' && hasActivePaidSub ? (
              <button
                type="button"
                disabled={loadingAction !== null}
                onClick={() => void handleOpenPortal()}
                className="w-full py-2.5 px-4 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold uppercase tracking-wider rounded-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <span>{loadingAction === 'portal' ? 'Opening...' : 'Manage Pro Plan'}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={loadingAction !== null}
                onClick={() => void handleCheckout('pro')}
                className="w-full py-2.5 px-4 bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold uppercase tracking-wider rounded-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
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
            )}
          </div>

          {/* 4. Business */}
          <div className="bg-white border border-gray-200 rounded-sm p-6 flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
                  Teams &amp; Agencies
                </p>
                <h2 className="text-xl font-extrabold text-gray-900 mt-0.5 flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-gray-700" />
                  <span>Business</span>
                </h2>
                <p className="text-xs text-gray-600 mt-1">
                  Shared workspace with 3 seats included and role-based access.
                </p>
              </div>
              <div className="pt-2 border-t border-gray-100 space-y-3">
                <div>
                  <div className="text-3xl font-extrabold text-gray-900">
                    {formatUsdCents(bizCost.effectiveMonthlyCents)}
                    <span className="text-xs font-medium text-gray-500">/mo</span>
                  </div>
                  <p className="text-[11px] text-gray-500 mt-1">
                    {interval === 'year'
                      ? `Billed ${formatUsdCents(bizCost.totalCents)}/year for ${businessSeats} seats`
                      : `Billed ${formatUsdCents(bizCost.totalCents)}/month for ${businessSeats} seats`}
                  </p>
                </div>

                {/* Interactive Seat Picker */}
                <div className="bg-gray-50 border border-gray-200 rounded-sm p-2.5 flex items-center justify-between gap-2">
                  <div className="text-[11px]">
                    <span className="font-bold text-gray-900">Team Seats</span>
                    <span className="block text-gray-500">
                      3 incl. · +{interval === 'year' ? '$48/yr' : '$4.99/mo'} extra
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
                      className="w-7 h-7 rounded-sm border border-gray-300 bg-white hover:bg-gray-100 flex items-center justify-center disabled:opacity-40 cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-8 text-center font-mono text-xs font-bold">
                      {businessSeats}
                    </span>
                    <button
                      type="button"
                      aria-label="Increase seats"
                      disabled={businessSeats >= MAX_BUSINESS_SEATS}
                      onClick={() =>
                        setBusinessSeats((s) => Math.min(MAX_BUSINESS_SEATS, s + 1))
                      }
                      className="w-7 h-7 rounded-sm border border-gray-300 bg-white hover:bg-gray-100 flex items-center justify-center disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              <ul className="space-y-2 text-xs text-gray-700">
                {[
                  'Everything in Pro, unlimited',
                  '3 team seats included in base price',
                  'Roles: Owner, Admin, Member, Viewer (Accountant)',
                  'Email team invitations & seat counter',
                  'Prorated seat changes anytime',
                ].map((f) => (
                  <li key={f} className="flex items-start gap-2">
                    <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
            </div>

            {effectivePlan === 'business' && hasActivePaidSub ? (
              <Link
                href="/settings/team"
                className="w-full py-2.5 px-4 text-center bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold uppercase tracking-wider rounded-sm transition-colors"
              >
                Manage Team &amp; Seats
              </Link>
            ) : (
              <button
                type="button"
                disabled={loadingAction !== null}
                onClick={() => void handleCheckout('business')}
                className="w-full py-2.5 px-4 bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold uppercase tracking-wider rounded-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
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
            )}
          </div>
        </section>

        {/* Trust strip */}
        <section className="bg-white border border-gray-200 rounded-sm px-6 py-4 flex flex-wrap items-center justify-center gap-6 text-xs text-gray-600">
          <span className="inline-flex items-center gap-1.5 font-medium text-gray-800">
            <ShieldCheck className="w-4 h-4 text-emerald-700" />
            Secure checkout powered by Stripe
          </span>
          <span className="hidden sm:inline text-gray-300">•</span>
          <span>14-day money-back guarantee</span>
          <span className="hidden sm:inline text-gray-300">•</span>
          <span>Cancel in 1 click — your data is never deleted</span>
        </section>

        {/* Full Comparison Table */}
        <section className="space-y-4">
          <h2 className="text-xl font-extrabold text-gray-900 tracking-tight text-center">
            Compare Plans Side by Side
          </h2>
          <div className="bg-white border border-gray-200 rounded-sm overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[640px]">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50 text-[11px] font-bold uppercase tracking-wider text-gray-600">
                  <th className="py-3.5 px-4">Feature</th>
                  <th className="py-3.5 px-4 text-center">Guest</th>
                  <th className="py-3.5 px-4 text-center">Free Account</th>
                  <th className="py-3.5 px-4 text-center text-gray-900">Pro</th>
                  <th className="py-3.5 px-4 text-center text-gray-900">Business</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-xs">
                {COMPARISON_ROWS.map((row) => (
                  <tr key={row.feature} className="hover:bg-gray-50/70">
                    <td className="py-3 px-4 font-semibold text-gray-900">{row.feature}</td>
                    <td className="py-3 px-4 text-center">{renderCell(row.guest)}</td>
                    <td className="py-3 px-4 text-center">{renderCell(row.free)}</td>
                    <td className="py-3 px-4 text-center bg-gray-50/40">{renderCell(row.pro)}</td>
                    <td className="py-3 px-4 text-center">{renderCell(row.business)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* FAQ */}
        <section className="max-w-3xl mx-auto space-y-4">
          <h2 className="text-xl font-extrabold text-gray-900 tracking-tight text-center">
            Billing Frequently Asked Questions
          </h2>
          <div className="space-y-3">
            {FAQS.map((item) => (
              <div
                key={item.q}
                className="bg-white border border-gray-200 rounded-sm p-5 space-y-1.5"
              >
                <h3 className="text-sm font-bold text-gray-900">{item.q}</h3>
                <p className="text-xs text-gray-600 leading-relaxed">{item.a}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}

export default function PricingPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-gray-50 flex items-center justify-center text-xs text-gray-500">
          Loading pricing...
        </div>
      }
    >
      <PricingContent />
    </Suspense>
  );
}
