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
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const syncedRef = useRef<boolean>(false);

  const loadWorkspace = useCallback(async () => {
    const res = await fetch('/api/v1/workspace', {
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (res.ok) {
      const data: WorkspaceApiResponse = await res.json();
      setWorkspace(data);
    }
    setLoading(false);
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
      <div className="min-h-screen bg-gray-50 flex items-center justify-center text-xs text-gray-500 gap-2">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Loading billing details...</span>
      </div>
    );
  }

  if (!session?.user || !workspace) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center p-6 text-center space-y-4">
        <CreditCard className="w-8 h-8 text-gray-700" />
        <h1 className="text-xl font-extrabold text-gray-900">Sign in to manage billing</h1>
        <p className="text-xs text-gray-600 max-w-sm">
          Sign in to view your subscription status, download Stripe invoices, or upgrade your workspace.
        </p>
        <div className="flex items-center gap-3">
          <Link
            href="/login?next=/settings/billing"
            className="px-4 py-2 bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold uppercase tracking-wider rounded-sm"
          >
            Sign in
          </Link>
          <Link
            href="/pricing"
            className="px-4 py-2 border border-gray-300 bg-white hover:bg-gray-50 text-gray-900 text-xs font-bold uppercase tracking-wider rounded-sm"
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

  return (
    <div className="min-h-screen flex flex-col bg-gray-50 text-gray-900">
      <header className="bg-white border-b border-gray-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold text-gray-900 hover:opacity-80"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Workspace</span>
          </Link>
          <div className="flex items-center gap-2 text-xs font-semibold">
            <Link
              href="/settings/team"
              className="px-3 py-1.5 rounded-sm border border-gray-200 bg-gray-50 hover:bg-gray-100 text-gray-800 inline-flex items-center gap-1.5"
            >
              <Users className="w-3.5 h-3.5" />
              <span>Team &amp; Seats</span>
            </Link>
            <Link
              href="/pricing"
              className="px-3 py-1.5 rounded-sm border border-gray-200 bg-gray-50 hover:bg-gray-100 text-gray-800"
            >
              Compare Plans
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="space-y-1">
          <h1 className="text-2xl font-extrabold tracking-tight text-gray-900">
            Billing &amp; Subscription
          </h1>
          <p className="text-xs text-gray-600">
            Workspace: <strong className="text-gray-900">{org.name}</strong> · Signed in as{' '}
            <span className="font-mono">{workspace.user.email}</span> ({workspace.role})
          </p>
        </div>

        {syncMessage && (
          <div className="p-4 rounded-sm bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span className="font-semibold">{syncMessage}</span>
          </div>
        )}

        {org.subscriptionStatus === 'past_due' && (
          <div className="p-4 rounded-sm bg-amber-50 border border-amber-300 text-amber-950 text-xs flex items-start justify-between gap-4">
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
                className="shrink-0 px-3 py-1.5 bg-amber-900 text-white font-bold rounded-sm cursor-pointer"
              >
                Update Payment
              </button>
            )}
          </div>
        )}

        {errorMsg && (
          <div className="p-3.5 rounded-sm bg-rose-50 border border-rose-200 text-rose-800 text-xs">
            {errorMsg}
          </div>
        )}

        {/* Current Plan Card */}
        <section className="bg-white border border-gray-200 rounded-sm p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-gray-100">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
                  Current Plan
                </span>
                <span
                  className={`px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded-sm border ${
                    workspace.effectivePlan === 'free'
                      ? 'bg-gray-100 text-gray-700 border-gray-200'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  }`}
                >
                  {planLabel}
                </span>
              </div>
              <p className="text-xs text-gray-600">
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
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold uppercase tracking-wider rounded-sm transition-colors disabled:opacity-60 cursor-pointer shrink-0"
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
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
            <div className="p-3.5 bg-gray-50 border border-gray-200 rounded-sm">
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
                Monthly PDFs
              </p>
              <p className="text-lg font-extrabold text-gray-900 mt-1">
                {workspace.pdfQuota
                  ? `${workspace.pdfQuota.used} / ${workspace.pdfQuota.limit}`
                  : 'Unlimited'}
              </p>
            </div>
            <div className="p-3.5 bg-gray-50 border border-gray-200 rounded-sm">
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
                Saved Invoices
              </p>
              <p className="text-lg font-extrabold text-gray-900 mt-1">
                {workspace.effectivePlan === 'free'
                  ? `${workspace.counts.invoices} / ${limits.maxInvoices}`
                  : workspace.counts.invoices}
              </p>
            </div>
            <div className="p-3.5 bg-gray-50 border border-gray-200 rounded-sm">
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
                Clients &amp; Items
              </p>
              <p className="text-lg font-extrabold text-gray-900 mt-1">
                {workspace.counts.clients} / {workspace.counts.items}
              </p>
            </div>
            <div className="p-3.5 bg-gray-50 border border-gray-200 rounded-sm">
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
                Team Seats
              </p>
              <p className="text-lg font-extrabold text-gray-900 mt-1">
                {org.seatsPurchased}
              </p>
            </div>
          </div>

          {!isOwner && (
            <p className="text-xs text-gray-500">
              Billing changes can only be made by the workspace Owner.
            </p>
          )}
        </section>

        {/* Upgrade Cards when not on an active paid plan */}
        {isOwner && !org.hasActiveSubscription && (
          <section className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="bg-white border-2 border-gray-900 rounded-sm p-6 flex flex-col justify-between space-y-5">
              <div className="space-y-2">
                <div className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Solo &amp; Freelancers</span>
                </div>
                <h2 className="text-lg font-extrabold text-gray-900">Upgrade to Pro</h2>
                <p className="text-xs text-gray-600">
                  Unlimited PDFs, custom logo on exports, all 5 templates, and unlimited cloud sync.
                </p>
                <p className="text-2xl font-extrabold text-gray-900 pt-1">
                  $10<span className="text-xs font-medium text-gray-500">/mo</span>{' '}
                  <span className="text-xs font-semibold text-emerald-700">or $96/yr (Save 20%)</span>
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={actionLoading !== null}
                  onClick={() => void handleQuickCheckout('pro', 'month')}
                  className="py-2 px-3 border border-gray-300 bg-white hover:bg-gray-50 text-gray-900 text-xs font-bold rounded-sm cursor-pointer disabled:opacity-60"
                >
                  {actionLoading === 'pro-month' ? 'Opening...' : '$10 / Month'}
                </button>
                <button
                  type="button"
                  disabled={actionLoading !== null}
                  onClick={() => void handleQuickCheckout('pro', 'year')}
                  className="py-2 px-3 bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold rounded-sm cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-1"
                >
                  <span>{actionLoading === 'pro-year' ? 'Opening...' : '$96 / Year'}</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            </div>

            <div className="bg-white border border-gray-200 rounded-sm p-6 flex flex-col justify-between space-y-5">
              <div className="space-y-2">
                <div className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-gray-500">
                  <Users className="w-3.5 h-3.5" />
                  <span>Teams &amp; Accountants</span>
                </div>
                <h2 className="text-lg font-extrabold text-gray-900">Upgrade to Business</h2>
                <p className="text-xs text-gray-600">
                  Everything in Pro plus 3 included team seats, role-based access, and prorated extra seats.
                </p>
                <p className="text-2xl font-extrabold text-gray-900 pt-1">
                  $19.99<span className="text-xs font-medium text-gray-500">/mo</span>{' '}
                  <span className="text-xs font-semibold text-emerald-700">or $192/yr</span>
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={actionLoading !== null}
                  onClick={() => void handleQuickCheckout('business', 'month')}
                  className="py-2 px-3 border border-gray-300 bg-white hover:bg-gray-50 text-gray-900 text-xs font-bold rounded-sm cursor-pointer disabled:opacity-60"
                >
                  {actionLoading === 'business-month' ? 'Opening...' : '$19.99 / Month'}
                </button>
                <button
                  type="button"
                  disabled={actionLoading !== null}
                  onClick={() => void handleQuickCheckout('business', 'year')}
                  className="py-2 px-3 bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold rounded-sm cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-1"
                >
                  <span>{actionLoading === 'business-year' ? 'Opening...' : '$192 / Year'}</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            </div>
          </section>
        )}

        {/* Business quick link */}
        {workspace.effectivePlan === 'business' && (
          <section className="bg-white border border-gray-200 rounded-sm p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-0.5 text-xs">
              <p className="font-bold text-gray-900">Manage Business Team &amp; Extra Seats</p>
              <p className="text-gray-600">
                Invite teammates, assign roles (Admin, Member, Viewer), or adjust your paid seat count anytime.
              </p>
            </div>
            <Link
              href="/settings/team"
              className="shrink-0 px-4 py-2 bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold uppercase tracking-wider rounded-sm inline-flex items-center gap-1.5"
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
        <div className="min-h-screen bg-gray-50 flex items-center justify-center text-xs text-gray-500">
          Loading billing...
        </div>
      }
    >
      <BillingSettingsContent />
    </Suspense>
  );
}
