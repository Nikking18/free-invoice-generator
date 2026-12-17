'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Loader2,
  RefreshCw,
  Sparkles,
  Users,
} from 'lucide-react';
import { useSession } from '../../../lib/auth-client';
import { FREE_CLOUD_LIMITS } from '../../../lib/entitlements';
import type { WorkspaceApiResponse } from '../../../lib/repo/types';
import { SiteFooter } from '../../../components/SiteFooter';

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function BillingSettingsContent() {
  const searchParams = useSearchParams();
  const { data: session, isPending: isSessionPending } = useSession();

  const checkoutState = searchParams.get('checkout');
  const checkoutSessionId = searchParams.get('session_id');

  const [workspace, setWorkspace] = useState<WorkspaceApiResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const syncedRef = useRef<boolean>(false);

  const loadWorkspace = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await fetch('/api/v1/workspace', {
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setLoadError(
          (data as { message?: string }).message ||
            `Could not load billing details (HTTP ${res.status}).`
        );
      } else {
        const data: WorkspaceApiResponse = await res.json();
        setWorkspace(data);
      }
    } catch {
      setLoadError('Network error while loading billing details. Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isSessionPending || !session?.user) return;

    let alive = true;
    const run = async () => {
      if (checkoutState === 'success' && checkoutSessionId && !syncedRef.current) {
        syncedRef.current = true;
        try {
          const syncRes = await fetch('/api/billing/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ sessionId: checkoutSessionId }),
          });
          if (alive && syncRes.ok) {
            setSyncMessage('Payment confirmed! Your upgraded plan is active right now.');
          }
        } catch {
          // Webhook will still reconcile
        }
      }
      if (alive) {
        await loadWorkspace();
      }
    };
    void run();

    return () => {
      alive = false;
    };
  }, [isSessionPending, session?.user, checkoutState, checkoutSessionId, loadWorkspace]);

  const handleOpenPortal = async () => {
    setErrorMsg(null);
    setActionLoading('portal');
    try {
      const res = await fetch('/api/billing/portal', {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        setErrorMsg(data.message || 'Could not open billing portal.');
        setActionLoading(null);
        return;
      }
      window.location.href = data.url;
    } catch {
      setErrorMsg('Network error opening billing portal.');
      setActionLoading(null);
    }
  };

  const handleQuickCheckout = async (plan: 'pro' | 'business', interval: 'month' | 'year') => {
    setErrorMsg(null);
    setActionLoading(`${plan}-${interval}`);
    try {
      const res = await fetch('/api/billing/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          plan,
          interval,
          ...(plan === 'business' ? { seats: 3 } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        setErrorMsg(data.message || 'Could not start Stripe checkout.');
        setActionLoading(null);
        return;
      }
      window.location.href = data.url;
    } catch {
      setErrorMsg('Network error starting checkout.');
      setActionLoading(null);
    }
  };

  if (isSessionPending || (session?.user && loading)) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center text-xs text-slate-500 gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-emerald-700" />
        <span>Loading billing details...</span>
      </div>
    );
  }

  if (session?.user && loadError && !workspace) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] flex flex-col items-center justify-center p-6 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center shadow-2xs">
          <AlertTriangle className="w-6 h-6 text-amber-700" />
        </div>
        <h1 className="text-xl font-bold text-slate-900">Unable to load billing</h1>
        <p className="text-xs text-slate-600 max-w-sm leading-relaxed">{loadError}</p>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              void loadWorkspace();
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold rounded-xl cursor-pointer transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
          <Link
            href="/"
            className="px-4 py-2.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-xs font-semibold rounded-xl transition-colors"
          >
            Back to Workspace
          </Link>
        </div>
      </div>
    );
  }

  if (!session?.user || !workspace) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] flex flex-col items-center justify-center p-6 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-white border border-slate-200 flex items-center justify-center shadow-2xs">
          <CreditCard className="w-6 h-6 text-slate-700" />
        </div>
        <h1 className="text-xl font-bold text-slate-900">Sign in to manage billing</h1>
        <p className="text-xs text-slate-600 max-w-sm leading-relaxed">
          Sign in to view your subscription status, download Stripe invoices, or upgrade your workspace.
        </p>
        <div className="flex items-center gap-3">
          <Link
            href="/login?next=/settings/billing"
            className="px-4 py-2.5 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-xl transition-colors"
          >
            Sign in
          </Link>
          <Link
            href="/pricing"
            className="px-4 py-2.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-xs font-semibold rounded-xl transition-colors"
          >
            View Pricing
          </Link>
        </div>
      </div>
    );
  }

  const org = workspace.organization;
  const isOwner = workspace.role === 'owner';
  const limits = workspace.cloudLimits ?? FREE_CLOUD_LIMITS;

  const planLabel =
    workspace.trial.active
      ? 'Pro (30-Day Trial)'
      : workspace.effectivePlan === 'business'
        ? 'Business'
        : workspace.effectivePlan === 'pro'
          ? 'Pro'
          : 'Free Account';

  const pdfRatio = workspace.pdfQuota
    ? Math.min(100, Math.round((workspace.pdfQuota.used / Math.max(1, workspace.pdfQuota.limit)) * 100))
    : 0;

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-slate-900">
      <header className="bg-white/95 backdrop-blur-xs border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-800 hover:text-slate-950 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Workspace</span>
          </Link>
          <div className="flex items-center gap-2 text-xs font-semibold">
            <Link
              href="/settings/team"
              className="px-3 py-2 min-h-[36px] rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 inline-flex items-center gap-1.5 transition-colors"
            >
              <Users className="w-3.5 h-3.5 text-slate-500" />
              <span>Team &amp; Seats</span>
            </Link>
            <Link
              href="/pricing"
              className="px-3 py-2 min-h-[36px] rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 inline-flex items-center transition-colors"
            >
              Compare Plans
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Billing &amp; Subscription
          </h1>
          <p className="text-xs text-slate-600">
            Workspace: <strong className="text-slate-900">{org.name}</strong> · Signed in as{' '}
            <span className="font-mono text-slate-800">{workspace.user.email}</span> ({workspace.role})
          </p>
        </div>

        {syncMessage && (
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span className="font-semibold">{syncMessage}</span>
          </div>
        )}

        {org.subscriptionStatus === 'past_due' && (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold">Payment failed — 7-day grace period active</p>
                <p>
                  Please update your card in the Stripe Billing Portal before{' '}
                  <strong>{formatDate(org.gracePeriodEndsAt)}</strong> to avoid returning to the Free plan.
                </p>
              </div>
            </div>
            {isOwner && org.hasBillingCustomer && (
              <button
                type="button"
                onClick={() => void handleOpenPortal()}
                className="shrink-0 px-3.5 py-2 bg-amber-900 hover:bg-amber-950 text-white font-semibold rounded-lg cursor-pointer"
              >
                Update Payment
              </button>
            )}
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs"
          >
            {errorMsg}
          </div>
        )}

        {/* Current Plan Card */}
        <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-6 shadow-2xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-semibold text-slate-500">Current Plan</span>
                <span
                  className={`px-2.5 py-0.5 text-[11px] font-semibold rounded-full border ${
                    workspace.effectivePlan === 'free'
                      ? 'bg-slate-100 text-slate-700 border-slate-200'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  }`}
                >
                  {planLabel}
                </span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {workspace.trial.active && workspace.trial.endsAt
                  ? `Your complimentary 30-day Pro trial ends on ${formatDate(workspace.trial.endsAt)} (${workspace.trial.daysRemaining} days left).`
                  : org.hasActiveSubscription
                    ? org.cancelAtPeriodEnd
                      ? `Scheduled to cancel at period end on ${formatDate(org.currentPeriodEnd)}. Your data remains safe.`
                      : `Billed ${org.billingInterval === 'year' ? 'yearly' : 'monthly'} · Renews on ${formatDate(org.currentPeriodEnd)}.`
                    : 'Free cloud workspace with 10 watermark-free PDFs per month.'}
              </p>
            </div>

            {isOwner && org.hasBillingCustomer && (
              <button
                type="button"
                disabled={actionLoading !== null}
                onClick={() => void handleOpenPortal()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-xl transition-colors disabled:opacity-60 cursor-pointer shrink-0"
              >
                {actionLoading === 'portal' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ExternalLink className="w-3.5 h-3.5" />
                )}
                <span>Manage Subscription &amp; Invoices</span>
              </button>
            )}
          </div>

          {/* Usage Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div className="p-4 bg-slate-50/80 border border-slate-200 rounded-xl space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Monthly PDFs
              </p>
              <p className="text-xl font-bold font-mono tabular-nums text-slate-900">
                {workspace.pdfQuota
                  ? `${workspace.pdfQuota.used} / ${workspace.pdfQuota.limit}`
                  : 'Unlimited'}
              </p>
              {workspace.pdfQuota && (
                <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 rounded-full transition-all"
                    style={{ width: `${pdfRatio}%` }}
                  />
                </div>
              )}
            </div>
            <div className="p-4 bg-slate-50/80 border border-slate-200 rounded-xl space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Saved Invoices
              </p>
              <p className="text-xl font-bold font-mono tabular-nums text-slate-900">
                {workspace.effectivePlan === 'free'
                  ? `${workspace.counts.invoices} / ${limits.maxInvoices}`
                  : workspace.counts.invoices}
              </p>
            </div>
            <div className="p-4 bg-slate-50/80 border border-slate-200 rounded-xl space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Clients &amp; Items
              </p>
              <p className="text-xl font-bold font-mono tabular-nums text-slate-900">
                {workspace.counts.clients} / {workspace.counts.items}
              </p>
            </div>
            <div className="p-4 bg-slate-50/80 border border-slate-200 rounded-xl space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Team Seats
              </p>
              <p className="text-xl font-bold font-mono tabular-nums text-slate-900">
                {org.seatsPurchased}
              </p>
            </div>
          </div>

          {!isOwner && (
            <p className="text-xs text-slate-500">
              Billing changes can only be made by the workspace Owner.
            </p>
          )}
        </section>

        {/* Upgrade Cards when not on an active paid plan */}
        {isOwner && !org.hasActiveSubscription && (
          <section className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="bg-white border-2 border-emerald-700 rounded-2xl p-6 flex flex-col justify-between space-y-5 shadow-sm">
              <div className="space-y-2">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Solo &amp; Freelancers</span>
                </div>
                <h2 className="text-lg font-bold text-slate-900">Upgrade to Pro</h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Unlimited PDFs, custom logo on exports, all 5 templates, and unlimited cloud sync.
                </p>
                <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 pt-1">
                  $10<span className="text-xs font-sans font-medium text-slate-500">/mo</span>{' '}
                  <span className="text-xs font-sans font-semibold text-emerald-700">
                    or $96/yr (Save 20%)
                  </span>
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={actionLoading !== null}
                  onClick={() => void handleQuickCheckout('pro', 'month')}
                  className="py-2.5 px-3 border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-60 transition-colors"
                >
                  {actionLoading === 'pro-month' ? 'Opening...' : '$10 / Month'}
                </button>
                <button
                  type="button"
                  disabled={actionLoading !== null}
                  onClick={() => void handleQuickCheckout('pro', 'year')}
                  className="py-2.5 px-3 bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <span>{actionLoading === 'pro-year' ? 'Opening...' : '$96 / Year'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between space-y-5 shadow-2xs">
              <div className="space-y-2">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                  <Users className="w-3.5 h-3.5" />
                  <span>Teams &amp; Accountants</span>
                </div>
                <h2 className="text-lg font-bold text-slate-900">Upgrade to Business</h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Everything in Pro plus 3 included team seats, role-based access, and prorated extra seats.
                </p>
                <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 pt-1">
                  $19.99<span className="text-xs font-sans font-medium text-slate-500">/mo</span>{' '}
                  <span className="text-xs font-sans font-semibold text-emerald-700">
                    or $192/yr
                  </span>
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={actionLoading !== null}
                  onClick={() => void handleQuickCheckout('business', 'month')}
                  className="py-2.5 px-3 border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-60 transition-colors"
                >
                  {actionLoading === 'business-month' ? 'Opening...' : '$19.99 / Month'}
                </button>
                <button
                  type="button"
                  disabled={actionLoading !== null}
                  onClick={() => void handleQuickCheckout('business', 'year')}
                  className="py-2.5 px-3 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <span>{actionLoading === 'business-year' ? 'Opening...' : '$192 / Year'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </section>
        )}

        {/* Business quick link */}
        {workspace.effectivePlan === 'business' && (
          <section className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-2xs">
            <div className="space-y-0.5 text-xs">
              <p className="font-bold text-slate-900">Manage Business Team &amp; Extra Seats</p>
              <p className="text-slate-600">
                Invite teammates, assign roles (Admin, Member, Viewer), or adjust your paid seat count anytime.
              </p>
            </div>
            <Link
              href="/settings/team"
              className="shrink-0 px-4 py-2.5 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 transition-colors"
            >
              <Users className="w-3.5 h-3.5" />
              <span>Open Team Settings</span>
            </Link>
          </section>
        )}
      </main>

      <SiteFooter />
    </div>
  );
}

export default function BillingSettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center text-xs text-slate-500">
          Loading billing...
        </div>
      }
    >
      <BillingSettingsContent />
    </Suspense>
  );
}
