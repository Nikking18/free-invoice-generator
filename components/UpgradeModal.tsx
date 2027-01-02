'use client';

import { useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useDialogA11y } from '../hooks/useDialogA11y';
import {
  ArrowRight,
  Check,
  Loader2,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import {
  computePlanCostCents,
  formatUsdCents,
  type BillingInterval,
} from '../lib/billing/plans';
import {
  applyPromoDiscountCents,
  getActivePromoCodeSnapshot,
  getActivePromoServerSnapshot,
  getActivePromoSource,
  normalizePromoCode,
  subscribePromoChange,
} from '../lib/billing/promo';
import { flushDraftInvoice } from '../lib/draft';
import type { WorkspaceMode } from '../lib/repo/types';
import { trackBeginCheckout } from '../lib/analytics';

export type UpgradeReason =
  | 'quota'
  | 'logo'
  | 'template'
  | 'cloud_limit'
  | 'team'
  | 'general';

interface UpgradeModalProps {
  open: boolean;
  reason?: UpgradeReason;
  mode: WorkspaceMode;
  onClose: () => void;
}

const REASON_COPY: Record<UpgradeReason, { title: string; subtitle: string }> = {
  quota: {
    title: 'Unlock unlimited watermark-free PDFs',
    subtitle:
      'You have reached your Free monthly PDF allowance. Upgrade to Pro for unlimited watermark-free PDFs, custom logos on export, instant Email & WhatsApp send, and all 5 templates.',
  },
  logo: {
    title: 'Put your business logo on every PDF',
    subtitle:
      'Guest and Free modes preview your logo on screen. Upgrade to Pro to render your crisp high-resolution logo on every exported PDF invoice.',
  },
  template: {
    title: 'Unlock Modern & Bold invoice templates',
    subtitle:
      'Stand out with our executive Modern and Bold layouts (5 templates total), plus unlimited PDFs, custom logo exports, and instant Email & WhatsApp delivery.',
  },
  cloud_limit: {
    title: 'Upgrade for unlimited cloud storage',
    subtitle:
      'Free accounts include 25 invoices, 5 clients, and 10 saved items in the cloud. Upgrade to Pro for unlimited records synced across all devices.',
  },
  team: {
    title: 'Collaborate with your team on Business',
    subtitle:
      'Includes 3 paid seats out of the box plus up to 5 free Accountant & Approver seats across 6 roles (Owner, Admin, Member, Viewer, Accountant, and Approver).',
  },
  general: {
    title: 'Upgrade your EgretBill workspace',
    subtitle:
      'Unlimited watermark-free PDFs, custom logos on every export, instant Email & WhatsApp delivery, all 5 templates, and unlimited cloud sync.',
  },
};

const PRO_HIGHLIGHTS = [
  'Unlimited watermark-free vector PDF exports (no subtle Guest watermark)',
  'Custom business logo & brand accent color on every PDF',
  'Instant Email + PDF, 1-click WhatsApp & hosted client links (with Viewed tracking)',
  'All 5 templates (+ Modern & Bold)',
  'Unlimited cloud invoices, clients & item library',
];

import { TERMS_STORAGE_KEY, TERMS_VERSION } from '../lib/terms';

export function UpgradeModal({
  open,
  reason = 'general',
  mode,
  onClose,
}: UpgradeModalProps) {
  const [interval, setInterval] = useState<BillingInterval>('year');
  const [loadingPlan, setLoadingPlan] = useState<'pro' | 'business' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [termsAccepted, setTermsAccepted] = useState(false);

  const activePromoCode = useSyncExternalStore(
    subscribePromoChange,
    getActivePromoCodeSnapshot,
    getActivePromoServerSnapshot
  );
  const activePromo = normalizePromoCode(activePromoCode);
  const dialogRef = useRef<HTMLDivElement>(null);

  useDialogA11y(open, onClose, dialogRef);

  if (!open) return null;

  const proCost = computePlanCostCents('pro', interval, 1);
  const proDiscountedMonthlyCents = applyPromoDiscountCents(
    proCost.effectiveMonthlyCents,
    activePromo
  );
  const proDiscountedTotalCents = applyPromoDiscountCents(proCost.totalCents, activePromo);

  const bizCost = computePlanCostCents('business', interval, 3);
  const bizDiscountedMonthlyCents = applyPromoDiscountCents(
    bizCost.effectiveMonthlyCents,
    activePromo
  );
  const bizDiscountedTotalCents = applyPromoDiscountCents(bizCost.totalCents, activePromo);

  const proYearlyPreview = computePlanCostCents('pro', 'year', 1);
  const proMonthlyPreview = computePlanCostCents('pro', 'month', 1);
  const proYearlyDiscountedMo = formatUsdCents(
    applyPromoDiscountCents(proYearlyPreview.effectiveMonthlyCents, activePromo)
  );
  const proYearlyDiscountedTotal = formatUsdCents(
    applyPromoDiscountCents(proYearlyPreview.totalCents, activePromo)
  );
  const proMonthlyDiscounted = formatUsdCents(
    applyPromoDiscountCents(proMonthlyPreview.totalCents, activePromo)
  );

  const copy =
    reason === 'quota' && mode === 'guest'
      ? {
          title: 'Unlock unlimited watermark-free PDFs',
          subtitle: activePromo
            ? `You have reached your daily Guest limit (2 PDFs/day with a subtle EgretBill watermark). Upgrade to Pro from ${proYearlyDiscountedMo}/mo billed yearly (${proYearlyDiscountedTotal}/yr with ${activePromo.code}) or ${proMonthlyDiscounted}/mo monthly for unlimited clean PDFs, custom logos on export, and Email & WhatsApp send.`
            : 'You have reached your daily Guest limit (2 PDFs/day with a subtle EgretBill watermark). Upgrade to Pro from $12/mo billed yearly ($144/yr · Save 20%) or $15/mo monthly for unlimited clean PDFs, custom logos on export, and Email & WhatsApp send.',
        }
      : REASON_COPY[reason];

  const startCheckout = async (plan: 'pro' | 'business') => {
    if (mode === 'guest') {
      flushDraftInvoice();
      const nextPath = `/pricing?plan=${plan}&interval=${interval}${
        plan === 'business' ? '&seats=3' : ''
      }`;
      window.location.assign(`/sign-up?next=${encodeURIComponent(nextPath)}`);
      return;
    }

    if (!termsAccepted) {
      setErrorMsg(
        'Please accept the Terms of Service (v2.0), Privacy Policy, Cookie Policy, and Refund Policy before checkout.'
      );
      return;
    }

    setErrorMsg(null);
    setLoadingPlan(plan);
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
          acceptedTermsVersion: TERMS_VERSION,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        setErrorMsg(data.message || 'Could not start checkout right now. Please try again.');
        setLoadingPlan(null);
        return;
      }
      const checkoutCents =
        plan === 'business' ? bizDiscountedTotalCents : proDiscountedTotalCents;
      trackBeginCheckout({
        plan,
        interval,
        seats: plan === 'business' ? 3 : 1,
        valueUsd: checkoutCents / 100,
        coupon: activePromo?.code ?? null,
      });
      window.location.assign(data.url);
    } catch {
      setErrorMsg('Network error starting checkout. Please check your connection and try again.');
      setLoadingPlan(null);
    }
  };

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4 focus:outline-none"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upgrade-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto">
        <div className="px-6 py-5 border-b border-slate-100 flex items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-full">
                <Sparkles className="w-3 h-3" aria-hidden="true" />
                <span>Pro &amp; Business Plans</span>
              </div>
              {activePromo && (
                <div
                  role="status"
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-bold bg-[#047857] text-white rounded-full shadow-2xs"
                >
                  <Sparkles className="w-3 h-3" aria-hidden="true" />
                  <span>
                    Early Adopter {activePromo.percentOff}% Off ({activePromo.code}) Applied
                  </span>
                </div>
              )}
            </div>
            <h2 id="upgrade-modal-title" className="text-lg font-bold text-slate-900 tracking-tight">
              {copy.title}
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">{copy.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close upgrade dialog"
            className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Billing Interval Toggle */}
          <div className="flex items-center justify-center">
            <div
              role="group"
              aria-label="Billing interval"
              className="inline-flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs font-semibold"
            >
              <button
                type="button"
                aria-pressed={interval === 'month'}
                onClick={() => setInterval('month')}
                className={`px-3.5 py-1.5 rounded-lg transition-colors cursor-pointer ${
                  interval === 'month'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                aria-pressed={interval === 'year'}
                onClick={() => setInterval('year')}
                className={`px-3.5 py-1.5 rounded-lg transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                  interval === 'year'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>Yearly</span>
                <span className="px-1.5 py-0.5 text-[10px] font-bold bg-emerald-100 text-emerald-800 rounded-full">
                  Save 20%
                </span>
              </button>
            </div>
          </div>

          {/* Pro Highlight Card */}
          <div className="border-2 border-slate-900 rounded-xl p-5 bg-slate-50/60 space-y-4">
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold text-slate-900">Pro Plan</h3>
                  <span className="px-2 py-0.5 text-[10px] font-semibold bg-emerald-100 text-emerald-800 rounded-full">
                    Most Popular
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  For freelancers &amp; solo businesses
                </p>
              </div>
              <div className="text-right tabular-nums">
                <div className="flex items-baseline justify-end gap-1.5">
                  {activePromo && (
                    <span className="text-sm font-mono text-slate-400 line-through">
                      {formatUsdCents(proCost.effectiveMonthlyCents)}
                    </span>
                  )}
                  <div className="text-2xl font-extrabold text-slate-900 font-mono">
                    {formatUsdCents(proDiscountedMonthlyCents)}
                    <span className="text-xs font-sans font-medium text-slate-500">/mo</span>
                  </div>
                </div>
                <p className="text-[11px] text-slate-500">
                  {activePromo ? (
                    <>
                      <span className="font-semibold text-emerald-700">
                        {activePromo.percentOff}% off ({activePromo.code})
                      </span>{' '}
                      ·{' '}
                      {interval === 'year'
                        ? `Billed ${formatUsdCents(proDiscountedTotalCents)}/yr`
                        : `Billed ${formatUsdCents(proDiscountedTotalCents)}/mo`}
                    </>
                  ) : interval === 'year' ? (
                    'Billed $144/year · Save 20% ($36/yr off)'
                  ) : (
                    'Billed monthly · Cancel anytime'
                  )}
                </p>
              </div>
            </div>

            <ul className="space-y-2 text-xs text-slate-700">
              {PRO_HIGHLIGHTS.map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <Check className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>

            <div className="space-y-2">
              {mode !== 'guest' && (
                <label className="flex items-start gap-2 text-[11px] text-slate-700 leading-snug rounded-lg border border-slate-200 bg-white p-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={termsAccepted}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setTermsAccepted(checked);
                      if (checked) {
                        setErrorMsg(null);
                        try {
                          window.localStorage.setItem(
                            TERMS_STORAGE_KEY,
                            JSON.stringify({
                              version: TERMS_VERSION,
                              acceptedAt: new Date().toISOString(),
                            })
                          );
                        } catch {
                          // Ignore storage errors
                        }
                      }
                    }}
                    required
                    className="mt-0.5 h-3.5 w-3.5 rounded border-slate-400 text-[#047857] focus:ring-2 focus:ring-emerald-700 shrink-0 cursor-pointer"
                  />
                  <span>
                    I agree to the{' '}
                    <Link href="/terms" target="_blank" className="text-emerald-700 underline font-medium">
                      Terms (v2.0)
                    </Link>
                    ,{' '}
                    <Link href="/privacy" target="_blank" className="text-emerald-700 underline font-medium">
                      Privacy
                    </Link>
                    ,{' '}
                    <Link href="/cookies" target="_blank" className="text-emerald-700 underline font-medium">
                      Cookies
                    </Link>
                    , and{' '}
                    <Link href="/refund-policy" target="_blank" className="text-emerald-700 underline font-medium">
                      Refund Policy
                    </Link>
                    .
                  </span>
                </label>
              )}
              <button
                type="button"
                disabled={loadingPlan !== null}
                onClick={() => void startCheckout('pro')}
                className="w-full py-2.5 px-4 bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer shadow-xs"
              >
                {loadingPlan === 'pro' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Redirecting to Dodo Payments...</span>
                  </>
                ) : (
                  <>
                    <span>
                      {mode === 'guest'
                        ? interval === 'year'
                          ? `Create Account & Upgrade to Pro (${formatUsdCents(proDiscountedMonthlyCents)}/mo billed yearly)`
                          : `Create Account & Upgrade to Pro (${formatUsdCents(proDiscountedMonthlyCents)}/mo)`
                        : interval === 'year'
                          ? `Upgrade to Pro — ${formatUsdCents(proDiscountedMonthlyCents)}/mo billed yearly`
                          : `Upgrade to Pro — ${formatUsdCents(proDiscountedMonthlyCents)}/mo`}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
              <p className="text-[11px] text-slate-500 text-center leading-snug">
                7-day free trial for eligible new users · Cancel anytime
              </p>
            </div>
          </div>

          {/* Business Team Option */}
          <div className="border border-slate-200 rounded-xl p-4 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                <Users className="w-4 h-4 text-slate-700" />
              </div>
              <div className="text-xs">
                <p className="font-bold text-slate-900 tabular-nums flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                  <span>Business Team —</span>
                  {activePromo && (
                    <span className="font-mono font-medium text-slate-400 line-through">
                      {formatUsdCents(bizCost.effectiveMonthlyCents)}/mo
                    </span>
                  )}
                  <span className="font-mono">
                    {formatUsdCents(bizDiscountedMonthlyCents)}/mo
                  </span>
                  {interval === 'year' ? (
                    <span className="font-normal text-slate-600">
                      {activePromo
                        ? `(${formatUsdCents(bizDiscountedTotalCents)}/yr · ${activePromo.percentOff}% off)`
                        : '($336/yr · Save 20%)'}
                    </span>
                  ) : activePromo ? (
                    <span className="font-semibold text-emerald-700">
                      ({activePromo.percentOff}% off)
                    </span>
                  ) : null}
                </p>
                <p className="text-slate-600 mt-0.5">
                  Includes 3 paid seats (+{interval === 'year' ? '$5/seat/mo ($60/yr)' : '$7/seat/mo'}{' '}
                  extra) plus up to 5 free Accountant &amp; Approver seats across 6 roles.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={loadingPlan !== null}
              onClick={() => void startCheckout('business')}
              className="shrink-0 px-3.5 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-xs font-semibold rounded-lg transition-colors disabled:opacity-60 cursor-pointer"
            >
              {loadingPlan === 'business'
                ? 'Opening...'
                : activePromo
                  ? `Choose Business (${formatUsdCents(bizDiscountedMonthlyCents)}/mo)`
                  : 'Choose Business'}
            </button>
          </div>

          {errorMsg && (
            <p
              role="alert"
              className="text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2"
            >
              {errorMsg}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 pt-2 border-t border-slate-100">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span>7-day free trial · Dodo Payments checkout · Cancel anytime</span>
            </span>
            <Link
              href="/pricing"
              onClick={() => {
                if (mode === 'guest') flushDraftInvoice();
                onClose();
              }}
              className="font-semibold text-emerald-800 hover:underline"
            >
              Compare all plans
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
