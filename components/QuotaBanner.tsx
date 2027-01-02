'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { Info, AlertTriangle, Sparkles, ArrowRight, ShieldCheck, X } from 'lucide-react';
import { computePlanCostCents, formatUsdCents } from '../lib/billing/plans';
import {
  applyPromoDiscountCents,
  getActivePromoCodeSnapshot,
  getActivePromoServerSnapshot,
  normalizePromoCode,
  subscribePromoChange,
} from '../lib/billing/promo';
import { fetchGuestQuota, type PdfQuotaState, type QuotaInfo } from '../lib/pdfClient';
import { flushDraftInvoice } from '../lib/draft';
import { useTranslation } from '../lib/i18n/LanguageContext';
import type { WorkspaceMode } from '../lib/repo/types';
import {
  dismissNearLimitBanner,
  isNearLimitDismissed,
  subscribeNearLimitDismissal,
} from './CloudCapBanner';

function formatDailyReset(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'tomorrow';
  return d.toLocaleString(undefined, { hour: 'numeric', minute: '2-digit', weekday: 'short' });
}

function formatMonthReset(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'next month';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatTrialEnd(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

interface QuotaBannerProps {
  quotaState?: PdfQuotaState;
  mode: WorkspaceMode;
  /** Active organization ID used to scope persisted near-limit banner dismissals. */
  orgId?: string | null;
  /** True when a returning guest already has local invoices, clients, custom items, or customized business profile. */
  hasLocalData?: boolean;
  /** Optional handler to open the Privacy & Data Storage modal directly from the consolidated guest strip. */
  onOpenPrivacyModal?: () => void;
}

export function QuotaBanner({
  quotaState,
  mode,
  orgId,
  hasLocalData = false,
  onOpenPrivacyModal,
}: QuotaBannerProps) {
  const { t } = useTranslation();

  const planKey = quotaState?.plan ?? (mode === 'guest' ? 'guest' : 'free');
  const resetToken = quotaState?.quota?.resetsAt || '1';
  const nearLimitDismissed = useSyncExternalStore(
    subscribeNearLimitDismissal,
    () => isNearLimitDismissed(orgId, planKey, 'pdf_near_limit', resetToken),
    () => false
  );
  const activePromoCode = useSyncExternalStore(
    subscribePromoChange,
    getActivePromoCodeSnapshot,
    getActivePromoServerSnapshot
  );
  const activePromo = normalizePromoCode(activePromoCode);

  if (!quotaState) return null;

  const proMonthlyLabel = formatUsdCents(
    applyPromoDiscountCents(computePlanCostCents('pro', 'month', 1).totalCents, activePromo)
  );
  const proYearlyMonthlyLabel = formatUsdCents(
    applyPromoDiscountCents(
      computePlanCostCents('pro', 'year', 1).effectiveMonthlyCents,
      activePromo
    )
  );
  const promoBadge = activePromo ? (
    <Link
      href={`/pricing?promo=${encodeURIComponent(activePromo.code)}`}
      onClick={mode === 'guest' ? () => flushDraftInvoice() : undefined}
      className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] sm:text-[11px] font-bold bg-emerald-100 text-emerald-900 border border-emerald-300 hover:bg-emerald-200/80 rounded-full whitespace-nowrap transition-colors"
    >
      <Sparkles className="w-2.5 h-2.5 text-emerald-700 shrink-0" aria-hidden="true" />
      <span>
        {activePromo.percentOff}% Off ({activePromo.code})
      </span>
    </Link>
  ) : null;

  // Pro Trial active banner
  if (mode === 'cloud' && quotaState.trial?.active) {
    const days = quotaState.trial.daysRemaining;
    const endDate = formatTrialEnd(quotaState.trial.endsAt);

    if (days <= 5) {
      return (
        <div
          role="status"
          className="no-print px-3 sm:px-4 py-2 sm:py-3 rounded-xl border border-amber-200 bg-amber-50 text-amber-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-2.5"
        >
          <div className="flex items-start gap-2">
            <Sparkles className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
            <div className="leading-relaxed">
              <strong className="font-semibold">
                {t('planProTrial')} — {days} {t('daysLeft')}
                {endDate ? ` (${endDate})` : ''}.
              </strong>{' '}
              {t('quotaTrialExpiringDesc')}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {promoBadge}
            <Link
              href="/pricing"
              className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
            >
              <span>Keep Pro</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      );
    }

    return (
      <div className="no-print px-3 sm:px-4 py-1.5 sm:py-2.5 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-950 text-[11px] sm:text-xs flex items-center gap-2">
        <Sparkles className="w-3.5 h-3.5 shrink-0 text-emerald-700" />
        <span>
          <strong className="font-semibold">
            {t('planProTrial')}: {days} {t('daysLeft')}
          </strong>{' '}
          — {t('quotaTrialActiveDesc')}
        </span>
      </div>
    );
  }

  // Paid Pro / Business (unlimited, silent)
  if (!quotaState.quota) {
    return null;
  }

  const { quota } = quotaState;

  // Guest Mode
  if (mode === 'guest' || quotaState.plan === 'guest') {
    if (quota.remaining <= 0) {
      return (
        <div
          role="status"
          className="no-print p-3 sm:p-4 rounded-xl border border-amber-200 bg-amber-50 text-amber-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
            <div className="space-y-0.5 leading-relaxed">
              <p className="font-bold">
                {quota.limit} {t('quotaGuestExhaustedTitle')}
              </p>
              <p className="text-amber-900">
                {t('quotaGuestExhaustedDesc')} {formatDailyReset(quota.resetsAt)}.
                {hasLocalData ? ` ${t('quotaGuestTrialNote')}` : ''}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onOpenPrivacyModal && (
              <button
                type="button"
                onClick={onOpenPrivacyModal}
                className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-semibold text-amber-900 hover:text-amber-950 bg-amber-100/80 hover:bg-amber-200/70 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-amber-800 shrink-0" aria-hidden="true" />
                <span>{t('privacyStripDetails')}</span>
              </button>
            )}
            {promoBadge}
            <Link
              href="/sign-up?reason=guest_limit"
              onClick={() => flushDraftInvoice()}
              className="shrink-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
            >
              <span>{hasLocalData ? t('quotaGuestTrialCta') : t('quotaGuestCta')}</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      );
    }

    return (
      <div className="no-print px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl border border-slate-200 bg-white text-slate-600 text-[11px] sm:text-xs flex flex-col lg:flex-row lg:items-center justify-between gap-1 lg:gap-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="flex items-start sm:items-center gap-1.5 sm:gap-2 min-w-0">
          {hasLocalData ? (
            <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5 sm:mt-0 text-emerald-700" aria-hidden="true" />
          ) : (
            <ShieldCheck className="w-3.5 h-3.5 shrink-0 mt-0.5 sm:mt-0 text-emerald-700" aria-hidden="true" />
          )}
          <span className="leading-[1.35] sm:leading-snug">
            <strong className="text-slate-900 font-semibold tabular-nums">
              {quota.remaining} of {quota.limit}
            </strong>{' '}
            {t('quotaGuestLeft')}
            {hasLocalData ? (
              <span className="text-emerald-800 font-medium">
                {' '}· {t('quotaGuestTrialNote')}
              </span>
            ) : (
              <span className="text-slate-500 whitespace-nowrap">
                {' '}· {t('quotaGuestPrivacyChip')}
              </span>
            )}
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 sm:gap-2.5 shrink-0 pl-5 sm:pl-0">
          {onOpenPrivacyModal && (
            <button
              type="button"
              onClick={onOpenPrivacyModal}
              className="inline-flex items-center gap-1 min-h-[28px] px-2 py-1 text-[11px] font-semibold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/80 rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <ShieldCheck className="w-3 h-3 text-emerald-700 shrink-0" aria-hidden="true" />
              <span>{t('privacyStripDetails')}</span>
            </button>
          )}
          {promoBadge}
          <Link
            href={hasLocalData ? '/sign-up?reason=guest_trial' : '/sign-up?reason=guest_upsell'}
            onClick={() => flushDraftInvoice()}
            className="inline-flex items-center gap-1 min-h-[28px] text-[11px] sm:text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap transition-colors"
          >
            <span>{hasLocalData ? t('quotaGuestTrialCta') : t('quotaGuestUpsell')}</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>
    );
  }

  // Signed-in Free Plan (Monthly quota)
  if (quota.remaining <= 0) {
    return (
      <div
        role="status"
        className="no-print p-4 rounded-xl border border-amber-200 bg-amber-50 text-amber-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
          <div className="space-y-0.5 leading-relaxed">
            <p className="font-bold">{t('quotaFreeExhaustedTitle')}</p>
            <p className="text-amber-900">
              {t('quotaFreeExhaustedDesc')} {t('quotaResetsOn')} {formatMonthReset(quota.resetsAt)}.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {promoBadge}
          <Link
            href="/pricing"
            className="shrink-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
          >
            <span>
              Upgrade to Pro ({proMonthlyLabel}/mo · {proYearlyMonthlyLabel}/mo yearly)
            </span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>
    );
  }

  if (quota.remaining <= 2) {
    if (nearLimitDismissed) return null;
    return (
      <div
        role="status"
        className="no-print px-3 sm:px-4 py-1.5 sm:py-2.5 rounded-xl border border-amber-200 bg-amber-50/80 text-amber-950 text-[11px] sm:text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-2"
      >
        <div className="flex items-center gap-2 min-w-0">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-700" aria-hidden="true" />
          <span>
            <strong className="font-semibold tabular-nums">
              {quota.remaining} of {quota.limit}
            </strong>{' '}
            {t('quotaFreeLeft')} ({t('quotaResetsOn')} {formatMonthReset(quota.resetsAt)}).
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 shrink-0">
          {promoBadge}
          <Link
            href="/pricing"
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-900 hover:text-emerald-700 whitespace-nowrap transition-colors"
          >
            <span>
              Upgrade to Pro ({proMonthlyLabel}/mo · {proYearlyMonthlyLabel}/mo yearly)
            </span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
          <button
            type="button"
            onClick={() => dismissNearLimitBanner(orgId, planKey, 'pdf_near_limit', resetToken)}
            aria-label="Dismiss near free limit banner"
            className="text-amber-700 hover:text-amber-950 hover:bg-amber-100 p-1 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="no-print px-3 sm:px-4 py-1.5 sm:py-2.5 rounded-xl border border-slate-200 bg-white text-slate-600 text-[11px] sm:text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex items-center gap-2 min-w-0">
        <Info className="w-3.5 h-3.5 shrink-0 text-slate-400" />
        <span>
          <strong className="text-slate-900 font-semibold tabular-nums">
            {quota.remaining} of {quota.limit}
          </strong>{' '}
          {t('quotaFreeLeft')} {t('quotaResetsOn')} {formatMonthReset(quota.resetsAt)}.
        </span>
      </div>
      {activePromo && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {promoBadge}
          <Link
            href="/pricing"
            className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap transition-colors"
          >
            <span>Upgrade to Pro</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>
      )}
    </div>
  );
}

/** Legacy hook preserved for backwards compatibility. */
export function useGuestQuota() {
  const [quota, setQuota] = useState<QuotaInfo | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    void fetchGuestQuota().then((q) => {
      if (alive && q) setQuota(q);
    });
    return () => {
      alive = false;
    };
  }, []);

  const update = useCallback((q?: QuotaInfo) => {
    if (q) setQuota(q);
  }, []);

  return { quota, update };
}

/** Legacy notice wrapper preserved for backwards compatibility. */
export function GuestQuotaNotice({ quota }: { quota?: QuotaInfo }) {
  if (!quota) return null;
  return (
    <QuotaBanner
      mode="guest"
      quotaState={{ authenticated: false, plan: 'guest', trial: null, quota }}
    />
  );
}
