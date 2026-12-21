'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  CreditCard,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { useSession } from '../../../lib/auth-client';
import { computePlanCostCents, formatUsdCents } from '../../../lib/billing/plans';
import { FREE_CLOUD_LIMITS } from '../../../lib/entitlements';
import {
  applyPromoDiscountCents,
  clearActivePromo,
  getActivePromoCodeSnapshot,
  getActivePromoServerSnapshot,
  getActivePromoSource,
  normalizePromoCode,
  setActivePromo,
  subscribePromoChange,
} from '../../../lib/billing/promo';
import type { WorkspaceApiResponse } from '../../../lib/repo/types';
import { SiteFooter } from '../../../components/SiteFooter';
import {
  trackBeginCheckout,
  trackPurchaseOnce,
  trackSignUpIfPending,
} from '../../../lib/analytics';

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

interface CheckoutBannerState {
  kind: 'confirmed' | 'processing' | 'failed';
  title: string;
  message: string;
}

function collectCheckoutIds(
  subscriptionId: string | null,
  paymentId: string | null,
  sessionId: string | null
): string[] {
  const out: string[] = [];
  for (const id of [subscriptionId, paymentId, sessionId]) {
    if (id && id.length >= 5 && !out.includes(id)) {
      out.push(id);
    }
  }
  return out;
}

function BillingSettingsContent() {
  const searchParams = useSearchParams();
  const { data: session, isPending: isSessionPending } = useSession();

  const checkoutState = searchParams.get('checkout');
  const dodoStatusParam = searchParams.get('status')?.trim().toLowerCase() ?? null;
  const subscriptionIdParam = searchParams.get('subscription_id')?.trim() || null;
  const paymentIdParam = searchParams.get('payment_id')?.trim() || null;
  const sessionIdParam = searchParams.get('session_id')?.trim() || null;

  const [workspace, setWorkspace] = useState<WorkspaceApiResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [checkoutBanner, setCheckoutBanner] = useState<CheckoutBannerState | null>(null);
  const [refreshingStatus, setRefreshingStatus] = useState<boolean>(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [wsMenuOpen, setWsMenuOpen] = useState<boolean>(false);
  const [switchingOrgId, setSwitchingOrgId] = useState<string | null>(null);
  const [showPromoInput, setShowPromoInput] = useState<boolean>(false);
  const [promoDraft, setPromoDraft] = useState<string>('');
  const [promoError, setPromoError] = useState<string | null>(null);
  const [cancelModalOpen, setCancelModalOpen] = useState<boolean>(false);
  const [cancelStep, setCancelStep] = useState<'offer' | 'confirm'>('offer');
  const [cancelReason, setCancelReason] = useState<string>('too_expensive');
  const [cancelComment, setCancelComment] = useState<string>('');
  const [cancelModalError, setCancelModalError] = useState<string | null>(null);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);
  const wsMenuRef = useRef<HTMLDivElement>(null);
  const syncedRef = useRef<boolean>(false);

  const activePromoCode = useSyncExternalStore(
    subscribePromoChange,
    getActivePromoCodeSnapshot,
    getActivePromoServerSnapshot
  );
  const activePromo = normalizePromoCode(activePromoCode);

  const handleApplyPromo = (e: React.FormEvent) => {
    e.preventDefault();
    setPromoError(null);
    const applied = setActivePromo(promoDraft, 'billing_settings');
    if (!applied) {
      setPromoError('That promo code is not recognized. Early-access code: EARLY25');
      return;
    }
    setPromoDraft('');
    setShowPromoInput(false);
  };

  useEffect(() => {
    if (!wsMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wsMenuRef.current && !wsMenuRef.current.contains(e.target as Node)) {
        setWsMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setWsMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [wsMenuOpen]);

  const loadWorkspace = useCallback(async (): Promise<WorkspaceApiResponse | null> => {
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
        return null;
      }
      const data: WorkspaceApiResponse = await res.json();
      setWorkspace(data);
      return data;
    } catch {
      setLoadError('Network error while loading billing details. Please try again.');
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  const syncDodoCheckout = useCallback(async (ids: string[]) => {
    for (const id of ids) {
      try {
        const syncRes = await fetch('/api/billing/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ sessionId: id }),
        });
        if (!syncRes.ok) continue;
        const data = (await syncRes.json().catch(() => null)) as {
          synced?: boolean;
          pending?: boolean;
          effectivePlan?: string;
          subscriptionStatus?: string;
        } | null;
        if (data?.pending) {
          return { synced: false, activated: false, pending: true };
        }
        if (data?.synced) {
          const isActivated =
            (data.effectivePlan === 'pro' || data.effectivePlan === 'business') &&
            data.subscriptionStatus === 'active';
          return { synced: true, activated: isActivated, pending: !isActivated };
        }
      } catch {
        // Try next candidate ID or let webhook reconcile
      }
    }
    return { synced: false, activated: false, pending: false };
  }, []);

  useEffect(() => {
    if (isSessionPending || !session?.user) return;

    let alive = true;
    const candidateIds = collectCheckoutIds(subscriptionIdParam, paymentIdParam, sessionIdParam);
    const hasCheckoutReturn =
      checkoutState === 'success' || candidateIds.length > 0 || Boolean(dodoStatusParam);

    const run = async () => {
      if (hasCheckoutReturn && !syncedRef.current) {
        syncedRef.current = true;

        if (
          dodoStatusParam === 'failed' ||
          dodoStatusParam === 'cancelled' ||
          dodoStatusParam === 'canceled'
        ) {
          if (alive) {
            setCheckoutBanner({
              kind: 'failed',
              title: 'Payment was not completed',
              message:
                'Your Dodo Payments checkout did not complete and no active subscription was started. You can retry checkout below whenever you are ready.',
            });
            await loadWorkspace();
          }
          return;
        }

        const syncOutcome =
          candidateIds.length > 0
            ? await syncDodoCheckout(candidateIds)
            : { synced: false, activated: false, pending: false };

        const freshWorkspace = alive ? await loadWorkspace() : null;
        if (!alive) return;

        const isProcessingParam =
          dodoStatusParam === 'processing' || dodoStatusParam === 'pending';
        const isActivePaid =
          !syncOutcome.pending &&
          (syncOutcome.activated ||
            (!isProcessingParam && Boolean(freshWorkspace?.organization.hasActiveSubscription)));

        if (isActivePaid) {
          const paidOrg = freshWorkspace?.organization;
          if (paidOrg?.id) {
            trackSignUpIfPending(paidOrg.id);
          }
          const paidPlan =
            paidOrg?.plan === 'business'
              ? 'business'
              : paidOrg?.plan === 'pro'
                ? 'pro'
                : null;
          if (paidPlan) {
            const paidInterval = paidOrg?.billingInterval === 'month' ? 'month' : 'year';
            const paidSeats =
              paidPlan === 'business' ? Math.max(3, paidOrg?.seatsPurchased ?? 3) : 1;
            const listCents = computePlanCostCents(paidPlan, paidInterval, paidSeats).totalCents;
            const finalCents = applyPromoDiscountCents(listCents, activePromo);
            const txId =
              candidateIds[0] ||
              `${paidOrg?.id || 'org'}_${paidPlan}_${paidOrg?.currentPeriodEnd || 'active'}`;
            trackPurchaseOnce({
              transactionId: txId,
              plan: paidPlan,
              interval: paidInterval,
              seats: paidSeats,
              valueUsd: finalCents / 100,
              coupon: activePromo?.code ?? null,
            });
          }
          setCheckoutBanner({
            kind: 'confirmed',
            title: 'Payment confirmed',
            message:
              'Your upgraded plan is active right now. Automatic VAT/GST-compliant receipts are available anytime in the Dodo Billing Portal.',
          });
        } else if (syncOutcome.pending || isProcessingParam) {
          setCheckoutBanner({
            kind: 'processing',
            title: 'Payment is still processing',
            message:
              'Dodo Payments is confirming your payment (typically a few seconds, or up to a minute for UPI or bank methods). Click Refresh Billing Status to check again — your plan unlocks automatically once confirmed.',
          });
        } else if (
          checkoutState === 'success' ||
          dodoStatusParam === 'active' ||
          dodoStatusParam === 'succeeded'
        ) {
          setCheckoutBanner({
            kind: 'processing',
            title: 'Finalizing your subscription',
            message:
              'We received your return from Dodo Payments and are syncing your subscription. Click Refresh Billing Status in a few seconds if your plan has not updated yet.',
          });
        }
        return;
      }

      if (alive) {
        await loadWorkspace();
      }
    };
    void run();

    return () => {
      alive = false;
    };
  }, [
    isSessionPending,
    session?.user,
    checkoutState,
    dodoStatusParam,
    subscriptionIdParam,
    paymentIdParam,
    sessionIdParam,
    syncDodoCheckout,
    loadWorkspace,
    activePromo,
  ]);

  const handleRefreshBillingStatus = async () => {
    setRefreshingStatus(true);
    setErrorMsg(null);
    try {
      const candidateIds = collectCheckoutIds(subscriptionIdParam, paymentIdParam, sessionIdParam);
      const syncOutcome =
        candidateIds.length > 0
          ? await syncDodoCheckout(candidateIds)
          : { synced: false, activated: false, pending: false };
      const freshWorkspace = await loadWorkspace();
      const isActivePaid =
        !syncOutcome.pending &&
        (syncOutcome.activated || Boolean(freshWorkspace?.organization.hasActiveSubscription));

      if (isActivePaid) {
        setCheckoutBanner({
          kind: 'confirmed',
          title: 'Payment confirmed',
          message:
            'Your upgraded plan is active right now. Automatic VAT/GST-compliant receipts are available anytime in the Dodo Billing Portal.',
        });
      } else {
        setCheckoutBanner({
          kind: 'processing',
          title: 'Still processing with Dodo Payments',
          message:
            'Your payment has not finalized yet. Wait a few seconds and click Refresh Billing Status again — no duplicate charge will occur.',
        });
      }
    } finally {
      setRefreshingStatus(false);
    }
  };

  const handleSwitchWorkspace = async (organizationId: string, name: string) => {
    if (organizationId === workspace?.organization.id) {
      setWsMenuOpen(false);
      return;
    }
    setErrorMsg(null);
    setSyncMessage(null);
    setCheckoutBanner(null);
    setSwitchingOrgId(organizationId);
    try {
      const res = await fetch('/api/v1/workspace/switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ organizationId }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        setErrorMsg(data.message || 'Could not switch active workspace.');
        return;
      }
      setWsMenuOpen(false);
      await loadWorkspace();
      setSyncMessage(`Switched active workspace to ${name}.`);
    } catch {
      setErrorMsg('Network error switching workspace. Please try again.');
    } finally {
      setSwitchingOrgId(null);
    }
  };

  const handleOpenCancelModal = () => {
    setCancelModalError(null);
    setCancelComment('');
    const offerEligible = Boolean(workspace?.saveOffer?.eligible);
    setCancelStep(offerEligible ? 'offer' : 'confirm');
    setCancelModalOpen(true);
  };

  const handleClaimSaveOffer = async () => {
    setCancelModalError(null);
    setActionLoading('save-offer');
    try {
      const res = await fetch('/api/billing/save-offer', {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
        label?: string;
        code?: string;
      };
      if (!res.ok) {
        setCancelModalError(
          data.message || 'This retention offer is no longer available. You can continue to cancel.'
        );
        return;
      }
      setCancelModalOpen(false);
      await loadWorkspace();
      setSaveSuccessMsg(
        `Offer applied! You locked in ${data.label || 'your retention discount'} (${data.code || 'applied'}). Your plan stays active.`
      );
    } catch {
      setCancelModalError('Network error applying offer. Please try again.');
    } finally {
      setActionLoading(null);
    }
  };

  const handleCancelOrResume = async (action: 'cancel' | 'resume') => {
    setCancelModalError(null);
    setErrorMsg(null);
    setActionLoading(action);
    try {
      const res = await fetch('/api/billing/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          action,
          ...(action === 'cancel'
            ? {
                feedback: cancelReason,
                ...(cancelComment.trim() ? { comment: cancelComment.trim() } : {}),
              }
            : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
        currentPeriodEnd?: string | null;
      };
      if (!res.ok) {
        const msg = data.message || `Could not ${action} subscription right now.`;
        if (cancelModalOpen) setCancelModalError(msg);
        else setErrorMsg(msg);
        return;
      }
      setCancelModalOpen(false);
      await loadWorkspace();
      if (action === 'cancel') {
        setSyncMessage(
          `Renewal stopped. Your plan stays active through ${formatDate(
            data.currentPeriodEnd ?? workspace?.organization.currentPeriodEnd
          )}, then returns to Free automatically with all saved invoices intact.`
        );
      } else {
        setSyncMessage('Your subscription has been resumed and will renew automatically.');
      }
    } catch {
      const msg = 'Network error updating subscription. Please try again.';
      if (cancelModalOpen) setCancelModalError(msg);
      else setErrorMsg(msg);
    } finally {
      setActionLoading(null);
    }
  };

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
      window.location.assign(data.url);
    } catch {
      setErrorMsg('Network error opening billing portal.');
      setActionLoading(null);
    }
  };

  const handleQuickCheckout = async (plan: 'pro' | 'business', interval: 'month' | 'year') => {
    setErrorMsg(null);
    setActionLoading(`${plan}-${interval}`);
    const promoSource = getActivePromoSource();
    try {
      const res = await fetch('/api/billing/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          plan,
          interval,
          ...(plan === 'business' ? { seats: 3 } : {}),
          ...(activePromo ? { promoCode: activePromo.code } : {}),
          ...(promoSource ? { promoSource } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        setErrorMsg(data.message || 'Could not start Dodo Payments checkout.');
        setActionLoading(null);
        return;
      }
      const seats = plan === 'business' ? 3 : 1;
      const listCents = computePlanCostCents(plan, interval, seats).totalCents;
      const discountedCents = applyPromoDiscountCents(listCents, activePromo);
      trackBeginCheckout({
        plan,
        interval,
        seats,
        valueUsd: discountedCents / 100,
        coupon: activePromo?.code ?? null,
      });
      window.location.assign(data.url);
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
          Sign in to view your subscription status, download billing receipts, or upgrade your workspace.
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
      ? `${workspace.effectivePlan === 'business' ? 'Business' : 'Pro'} (Free Trial)`
      : workspace.effectivePlan === 'business'
        ? 'Business'
        : workspace.effectivePlan === 'pro'
          ? 'Pro'
          : 'Free Account';

  const pdfRatio = workspace.pdfQuota
    ? Math.min(100, Math.round((workspace.pdfQuota.used / Math.max(1, workspace.pdfQuota.limit)) * 100))
    : 0;

  const proMonthlyCost = computePlanCostCents('pro', 'month', 1);
  const proYearlyCost = computePlanCostCents('pro', 'year', 1);
  const bizMonthlyCost = computePlanCostCents('business', 'month', 3);
  const bizYearlyCost = computePlanCostCents('business', 'year', 3);

  const proMonthlyFinalCents = applyPromoDiscountCents(proMonthlyCost.totalCents, activePromo);
  const proYearlyFinalCents = applyPromoDiscountCents(proYearlyCost.totalCents, activePromo);
  const proYearlyMonthlyFinalCents = applyPromoDiscountCents(
    proYearlyCost.effectiveMonthlyCents,
    activePromo
  );

  const bizMonthlyFinalCents = applyPromoDiscountCents(bizMonthlyCost.totalCents, activePromo);
  const bizYearlyFinalCents = applyPromoDiscountCents(bizYearlyCost.totalCents, activePromo);
  const bizYearlyMonthlyFinalCents = applyPromoDiscountCents(
    bizYearlyCost.effectiveMonthlyCents,
    activePromo
  );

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
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                Billing &amp; Subscription
              </h1>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700">
                <Building2 className="w-3 h-3 text-slate-500 shrink-0" />
                <span>{org.name}</span>
                <span className="text-slate-400">·</span>
                <span className="capitalize text-slate-600">{workspace.role}</span>
              </span>
            </div>
            <p className="text-xs text-slate-600">
              Signed in as <span className="font-mono text-slate-800">{workspace.user.email}</span>
            </p>
          </div>

          {(workspace.workspaces?.length ?? 0) > 1 && (
            <div ref={wsMenuRef} className="relative shrink-0">
              <button
                type="button"
                aria-label="Switch active workspace"
                aria-haspopup="menu"
                aria-expanded={wsMenuOpen}
                disabled={switchingOrgId !== null}
                onClick={() => setWsMenuOpen((prev) => !prev)}
                className="inline-flex items-center gap-2 px-3.5 py-2 min-h-[38px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 shadow-2xs transition-colors cursor-pointer disabled:opacity-60"
              >
                {switchingOrgId ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-700 shrink-0" />
                ) : (
                  <Building2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                )}
                <span className="max-w-[180px] truncate">{org.name}</span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              </button>

              {wsMenuOpen && (
                <div
                  role="menu"
                  aria-label="Workspaces"
                  className="absolute right-0 mt-2 w-72 bg-white border border-slate-200 rounded-xl shadow-xl z-40 p-1.5 space-y-1 text-xs"
                >
                  <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Switch Workspace ({workspace.workspaces!.length})
                  </p>
                  {workspace.workspaces!.map((wsItem) => {
                    const isActive = wsItem.id === org.id;
                    return (
                      <button
                        key={wsItem.id}
                        type="button"
                        role="menuitem"
                        disabled={switchingOrgId !== null}
                        onClick={() => void handleSwitchWorkspace(wsItem.id, wsItem.name)}
                        className={`w-full px-2.5 py-2 rounded-lg text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-emerald-50/80 border border-emerald-200 text-slate-900 font-semibold'
                            : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-900">{wsItem.name}</p>
                          <p className="text-[10px] text-slate-500 capitalize">
                            {wsItem.effectivePlan} · {wsItem.role}
                          </p>
                        </div>
                        {isActive && <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {checkoutBanner && (
          <div
            role={checkoutBanner.kind === 'failed' ? 'alert' : 'status'}
            className={`p-4 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 ${
              checkoutBanner.kind === 'confirmed'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                : checkoutBanner.kind === 'processing'
                  ? 'bg-amber-50 border-amber-200 text-amber-950'
                  : 'bg-rose-50 border-rose-200 text-rose-950'
            }`}
          >
            <div className="flex items-start gap-2.5">
              {checkoutBanner.kind === 'confirmed' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              ) : checkoutBanner.kind === 'processing' ? (
                <Clock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
              )}
              <div className="space-y-0.5 leading-relaxed">
                <p className="font-bold">{checkoutBanner.title}</p>
                <p>{checkoutBanner.message}</p>
              </div>
            </div>

            {checkoutBanner.kind === 'processing' && (
              <button
                type="button"
                disabled={refreshingStatus}
                onClick={() => void handleRefreshBillingStatus()}
                className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-amber-900 hover:bg-amber-950 text-white font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshingStatus ? 'animate-spin' : ''}`} />
                <span>{refreshingStatus ? 'Checking...' : 'Refresh Billing Status'}</span>
              </button>
            )}
          </div>
        )}

        {saveSuccessMsg && (
          <div
            role="status"
            className="p-4 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5">
              <Sparkles className="w-4 h-4 text-emerald-700 shrink-0" />
              <span className="font-semibold">{saveSuccessMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setSaveSuccessMsg(null)}
              aria-label="Dismiss message"
              className="p-1 text-emerald-700 hover:text-emerald-950 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {syncMessage && (
          <div
            role="status"
            className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs flex items-center gap-2.5"
          >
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
                  Please update your payment method in the Dodo Billing Portal before{' '}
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
                {org.saveOfferCode && org.hasActiveSubscription && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-bold rounded-full bg-emerald-100 text-emerald-900 border border-emerald-300">
                    <Sparkles className="w-3 h-3" />
                    <span>Active Discount: {org.saveOfferCode}</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {workspace.trial.active && workspace.trial.endsAt
                  ? org.hasActiveSubscription
                    ? `Free trial ends ${formatDate(workspace.trial.endsAt)} (${workspace.trial.daysRemaining} days left) — $0 charged today.${org.cancelAtPeriodEnd ? ' Renewal canceled; you will not be charged.' : ' Cancel anytime before Day 7 to pay $0.'}`
                    : `Your complimentary Pro trial ends on ${formatDate(workspace.trial.endsAt)} (${workspace.trial.daysRemaining} days left).`
                  : org.hasActiveSubscription
                    ? org.cancelAtPeriodEnd
                      ? `Scheduled to cancel at period end on ${formatDate(org.currentPeriodEnd)}. Your data remains safe.`
                      : `Billed ${org.billingInterval === 'year' ? 'yearly' : 'monthly'} · Renews on ${formatDate(org.currentPeriodEnd)}.`
                    : 'Free cloud workspace with 10 watermark-free PDFs per month.'}
              </p>
              {org.hasBillingCustomer && (
                <p className="text-[11px] text-slate-500">
                  Managed via Dodo Payments (Merchant of Record) — automatic VAT/GST tax receipts available in the Billing Portal.
                </p>
              )}
            </div>

            {isOwner && org.hasBillingCustomer && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {org.hasActiveSubscription &&
                  (org.cancelAtPeriodEnd ? (
                    <button
                      type="button"
                      disabled={actionLoading !== null}
                      onClick={() => void handleCancelOrResume('resume')}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold rounded-xl transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      {actionLoading === 'resume' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      <span>Resume Plan</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={actionLoading !== null}
                      onClick={handleOpenCancelModal}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-xl transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      <span>Cancel Plan</span>
                    </button>
                  ))}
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
              </div>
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
          <section className="space-y-4">
            {/* Active EARLY25 Promo Banner OR Subtle Inline Promo Input */}
            {activePromo ? (
              <div
                role="status"
                className="px-4 py-3 bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs rounded-xl flex items-center justify-between gap-3 shadow-2xs"
              >
                <div className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-[#047857] text-white inline-flex items-center justify-center shrink-0 mt-0.5">
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="font-bold text-emerald-950">
                      {activePromo.headline} ({activePromo.code})
                    </p>
                    <p className="text-[11px] text-emerald-800 mt-0.5">
                      {activePromo.description}
                    </p>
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
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-600">
                  {workspace.trialEligible === false
                    ? 'Upgrade your workspace anytime — cancel renewal in 1 click.'
                    : 'Try Pro or Business free for 7 days — cancel before Day 7 to pay $0.'}
                </p>
                <div className="flex flex-col sm:items-end gap-1.5">
                  {!showPromoInput ? (
                    <button
                      type="button"
                      onClick={() => setShowPromoInput(true)}
                      className="text-xs font-medium text-slate-500 hover:text-emerald-800 underline underline-offset-2 transition-colors cursor-pointer self-start sm:self-auto"
                    >
                      Have an early-adopter promo code?
                    </button>
                  ) : (
                    <form
                      onSubmit={handleApplyPromo}
                      className="flex items-center gap-2 bg-white border border-slate-200 rounded-xl p-1.5 shadow-2xs"
                    >
                      <label htmlFor="billing-promo-input" className="sr-only">
                        Promo code
                      </label>
                      <input
                        id="billing-promo-input"
                        type="text"
                        value={promoDraft}
                        onChange={(e) => setPromoDraft(e.target.value)}
                        placeholder="Enter code (e.g. EARLY25)"
                        className="px-2.5 py-1.5 text-xs font-mono uppercase text-slate-900 placeholder:text-slate-400 focus:outline-none w-44"
                      />
                      <button
                        type="submit"
                        className="px-3 py-1.5 rounded-lg bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold transition-colors cursor-pointer"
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
                  {promoError && (
                    <p className="text-[11px] text-rose-700 font-medium">{promoError}</p>
                  )}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="bg-white border-2 border-emerald-700 rounded-2xl p-6 flex flex-col justify-between space-y-5 shadow-sm">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Solo &amp; Freelancers</span>
                  </div>
                  {activePromo && (
                    <span className="px-2 py-0.5 text-[10px] font-bold bg-emerald-100 text-emerald-900 border border-emerald-300 rounded-full">
                      {activePromo.percentOff}% Off ({activePromo.code})
                    </span>
                  )}
                </div>
                <h2 className="text-lg font-bold text-slate-900">Upgrade to Pro</h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Unlimited PDFs, custom logo on exports, all 5 templates, and unlimited cloud sync.
                </p>
                <div className="pt-1 space-y-1 tabular-nums">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    {activePromo && (
                      <span className="text-base font-mono text-slate-400 line-through">
                        {formatUsdCents(proMonthlyCost.totalCents)}
                      </span>
                    )}
                    <span className="text-2xl font-bold font-mono text-slate-900">
                      {formatUsdCents(proMonthlyFinalCents)}
                      <span className="text-xs font-sans font-medium text-slate-500">/mo</span>
                    </span>
                    <span className="text-xs font-sans font-semibold text-emerald-700">
                      {activePromo ? (
                        <>
                          or{' '}
                          <span className="font-mono text-slate-400 line-through font-normal">
                            {formatUsdCents(proYearlyCost.totalCents)}
                          </span>{' '}
                          {formatUsdCents(proYearlyFinalCents)}/yr (
                          {formatUsdCents(proYearlyMonthlyFinalCents)}/mo · {activePromo.percentOff}%
                          off)
                        </>
                      ) : (
                        'or $96/yr ($8/mo billed yearly · Save 20%)'
                      )}
                    </span>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={actionLoading !== null}
                  onClick={() => void handleQuickCheckout('pro', 'month')}
                  className="py-2.5 px-3 border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-60 transition-colors tabular-nums"
                >
                  {actionLoading === 'pro-month'
                    ? 'Opening...'
                    : `${formatUsdCents(proMonthlyFinalCents)} / Month`}
                </button>
                <button
                  type="button"
                  disabled={actionLoading !== null}
                  onClick={() => void handleQuickCheckout('pro', 'year')}
                  className="py-2.5 px-3 bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-1.5 transition-colors tabular-nums"
                >
                  <span>
                    {actionLoading === 'pro-year'
                      ? 'Opening...'
                      : `${formatUsdCents(proYearlyFinalCents)} / Year`}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between space-y-5 shadow-2xs">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                    <Users className="w-3.5 h-3.5" />
                    <span>Teams &amp; Accountants</span>
                  </div>
                  {activePromo && (
                    <span className="px-2 py-0.5 text-[10px] font-bold bg-emerald-100 text-emerald-900 border border-emerald-300 rounded-full">
                      {activePromo.percentOff}% Off ({activePromo.code})
                    </span>
                  )}
                </div>
                <h2 className="text-lg font-bold text-slate-900">Upgrade to Business</h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Everything in Pro plus 3 included team seats, read-only Accountant Viewer with CSV Ledger export, and prorated extra seats.
                </p>
                <div className="pt-1 space-y-1 tabular-nums">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    {activePromo && (
                      <span className="text-base font-mono text-slate-400 line-through">
                        {formatUsdCents(bizMonthlyCost.totalCents)}
                      </span>
                    )}
                    <span className="text-2xl font-bold font-mono text-slate-900">
                      {formatUsdCents(bizMonthlyFinalCents)}
                      <span className="text-xs font-sans font-medium text-slate-500">/mo</span>
                    </span>
                    <span className="text-xs font-sans font-semibold text-emerald-700">
                      {activePromo ? (
                        <>
                          or{' '}
                          <span className="font-mono text-slate-400 line-through font-normal">
                            {formatUsdCents(bizYearlyCost.totalCents)}
                          </span>{' '}
                          {formatUsdCents(bizYearlyFinalCents)}/yr (
                          {formatUsdCents(bizYearlyMonthlyFinalCents)}/mo · {activePromo.percentOff}%
                          off)
                        </>
                      ) : (
                        'or $192/yr ($16/mo billed yearly · Save 20%)'
                      )}
                    </span>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={actionLoading !== null}
                  onClick={() => void handleQuickCheckout('business', 'month')}
                  className="py-2.5 px-3 border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-60 transition-colors tabular-nums"
                >
                  {actionLoading === 'business-month'
                    ? 'Opening...'
                    : `${formatUsdCents(bizMonthlyFinalCents)} / Month`}
                </button>
                <button
                  type="button"
                  disabled={actionLoading !== null}
                  onClick={() => void handleQuickCheckout('business', 'year')}
                  className="py-2.5 px-3 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-1.5 transition-colors tabular-nums"
                >
                  <span>
                    {actionLoading === 'business-year'
                      ? 'Opening...'
                      : `${formatUsdCents(bizYearlyFinalCents)} / Year`}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11px] text-slate-600 shadow-2xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span>Dodo Payments (Merchant of Record)</span>
              </span>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">·</span>
              <span>Cards, Apple Pay, Google Pay, PayPal &amp; UPI</span>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">·</span>
              <span>Automatic VAT/GST receipts</span>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">·</span>
              <span>0% platform fees · 7-day free trial for eligible new users</span>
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

      {cancelModalOpen && org.hasActiveSubscription && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-plan-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                {cancelStep === 'offer' && workspace.saveOffer?.eligible ? (
                  <>
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-300 text-[10px] font-bold uppercase tracking-wide">
                      <Sparkles className="w-3 h-3" />
                      <span>
                        {workspace.saveOffer.spotsRemaining} of {workspace.saveOffer.totalCap} Spots Left
                      </span>
                    </span>
                    <h2
                      id="cancel-plan-modal-title"
                      className="text-lg font-bold text-slate-900 pt-1"
                    >
                      Stay on {planLabel} for {workspace.saveOffer.discountPercent}% off
                    </h2>
                  </>
                ) : (
                  <h2 id="cancel-plan-modal-title" className="text-lg font-bold text-slate-900">
                    Cancel renewal &amp; keep access
                  </h2>
                )}
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setCancelModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {cancelModalError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs"
              >
                {cancelModalError}
              </div>
            )}

            {cancelStep === 'offer' && workspace.saveOffer?.eligible ? (
              <div className="space-y-4 text-xs text-slate-700 leading-relaxed">
                <p>
                  Before you go — we&apos;re offering our first {workspace.saveOffer.totalCap}{' '}
                  subscribers <strong>{workspace.saveOffer.label}</strong> if you keep your{' '}
                  {planLabel} plan.
                </p>
                <div className="p-3.5 rounded-xl bg-emerald-50/80 border border-emerald-200 space-y-1">
                  <p className="font-bold text-emerald-950">
                    Code {workspace.saveOffer.code} · {workspace.saveOffer.discountPercent}% Off
                  </p>
                  <p className="text-[11px] text-emerald-900">
                    Replaces any existing promo code (discounts do not stack). Your saved invoices,
                    custom logo, and unlimited PDFs continue uninterrupted.
                  </p>
                </div>
                <div className="flex flex-col gap-2 pt-1">
                  <button
                    type="button"
                    disabled={actionLoading !== null}
                    onClick={() => void handleClaimSaveOffer()}
                    className="w-full py-2.5 px-4 bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    {actionLoading === 'save-offer' ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Applying discount...</span>
                      </>
                    ) : (
                      <span>
                        Claim {workspace.saveOffer.discountPercent}% Off &amp; Keep Plan
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={actionLoading !== null}
                    onClick={() => {
                      setCancelModalError(null);
                      setCancelStep('confirm');
                    }}
                    className="w-full py-2 px-4 text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer transition-colors"
                  >
                    No thanks, continue to cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4 text-xs text-slate-700 leading-relaxed">
                <p>
                  Canceling stops all future renewals immediately. You will{' '}
                  <strong>keep full {planLabel} access until {formatDate(org.currentPeriodEnd)}</strong>{' '}
                  (paid periods are non-refundable).
                </p>
                <p className="text-[11px] text-slate-500">
                  After {formatDate(org.currentPeriodEnd)}, your workspace returns to Free
                  automatically — zero saved invoices, clients, or items are deleted.
                </p>
                <div className="space-y-2">
                  <label htmlFor="cancel-reason-select" className="block text-[11px] font-semibold text-slate-700">
                    Why are you canceling? (optional)
                  </label>
                  <select
                    id="cancel-reason-select"
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  >
                    <option value="too_expensive">Too expensive</option>
                    <option value="unused">Not using it enough right now</option>
                    <option value="missing_features">Missing a feature I need</option>
                    <option value="switching_to_alternative">Switching to another tool</option>
                    <option value="other">Other</option>
                  </select>
                  <input
                    type="text"
                    value={cancelComment}
                    onChange={(e) => setCancelComment(e.target.value)}
                    maxLength={500}
                    placeholder="Optional note..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <button
                    type="button"
                    disabled={actionLoading !== null}
                    onClick={() => void handleCancelOrResume('cancel')}
                    className="flex-1 py-2.5 px-4 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    {actionLoading === 'cancel' ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Canceling...</span>
                      </>
                    ) : (
                      <span>Cancel Renewal &amp; Keep Access</span>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={actionLoading !== null}
                    onClick={() => setCancelModalOpen(false)}
                    className="py-2.5 px-4 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-xl cursor-pointer transition-colors"
                  >
                    Keep Plan
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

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
