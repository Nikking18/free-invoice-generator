'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Info, AlertTriangle, Sparkles, ArrowRight } from 'lucide-react';
import { fetchGuestQuota, type PdfQuotaState, type QuotaInfo } from '../lib/pdfClient';
import { flushDraftInvoice } from '../lib/draft';
import { useTranslation } from '../lib/i18n/LanguageContext';
import type { WorkspaceMode } from '../lib/repo/types';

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
  /** True when a returning guest already has local invoices, clients, custom items, or customized business profile. */
  hasLocalData?: boolean;
}

export function QuotaBanner({ quotaState, mode, hasLocalData = false }: QuotaBannerProps) {
  const { t } = useTranslation();

  if (!quotaState) return null;

  // Pro Trial active banner
  if (mode === 'cloud' && quotaState.trial?.active) {
    const days = quotaState.trial.daysRemaining;
    const endDate = formatTrialEnd(quotaState.trial.endsAt);

    if (days <= 5) {
      return (
        <div
          role="status"
          className="no-print px-4 py-3 rounded-xl border border-amber-200 bg-amber-50 text-amber-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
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
          <Link
            href="/pricing"
            className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
          >
            <span>Keep Pro</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      );
    }

    return (
      <div className="no-print px-4 py-2.5 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-950 text-xs flex items-center gap-2">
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
          className="no-print p-3.5 sm:p-4 rounded-xl border border-amber-200 bg-amber-50 text-amber-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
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
          <Link
            href="/login?reason=guest_limit"
            onClick={() => flushDraftInvoice()}
            className="shrink-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
          >
            <span>{hasLocalData ? t('quotaGuestTrialCta') : t('quotaGuestCta')}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      );
    }

    return (
      <div className="no-print px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-600 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="flex items-start sm:items-center gap-2 min-w-0">
          {hasLocalData ? (
            <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5 sm:mt-0 text-emerald-700" />
          ) : (
            <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 sm:mt-0 text-slate-400" />
          )}
          <span className="leading-snug">
            <strong className="text-slate-900 font-semibold tabular-nums">
              {quota.remaining} of {quota.limit}
            </strong>{' '}
            {t('quotaGuestLeft')}
            {hasLocalData && (
              <span className="text-emerald-800 font-medium">
                {' '}· {t('quotaGuestTrialNote')}
              </span>
            )}
          </span>
        </div>
        <Link
          href={hasLocalData ? '/login?reason=guest_trial' : '/login?reason=guest_upsell'}
          onClick={() => flushDraftInvoice()}
          className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap transition-colors shrink-0 self-start sm:self-auto"
        >
          <span>{hasLocalData ? t('quotaGuestTrialCta') : t('quotaGuestUpsell')}</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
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
        <Link
          href="/pricing"
          className="shrink-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
        >
          <span>Upgrade to Pro</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>
    );
  }

  if (quota.remaining <= 2) {
    return (
      <div className="no-print px-4 py-2.5 rounded-xl border border-amber-200 bg-amber-50/80 text-amber-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-700" />
          <span>
            <strong className="font-semibold tabular-nums">
              {quota.remaining} of {quota.limit}
            </strong>{' '}
            {t('quotaFreeLeft')} ({t('quotaResetsOn')} {formatMonthReset(quota.resetsAt)}).
          </span>
        </div>
        <Link
          href="/pricing"
          className="inline-flex items-center gap-1 text-xs font-semibold text-slate-900 hover:text-emerald-700 whitespace-nowrap transition-colors"
        >
          <span>Upgrade to Pro</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>
    );
  }

  return (
    <div className="no-print px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-600 text-xs flex items-center gap-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <Info className="w-3.5 h-3.5 shrink-0 text-slate-400" />
      <span>
        <strong className="text-slate-900 font-semibold tabular-nums">
          {quota.remaining} of {quota.limit}
        </strong>{' '}
        {t('quotaFreeLeft')} {t('quotaResetsOn')} {formatMonthReset(quota.resetsAt)}.
      </span>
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
