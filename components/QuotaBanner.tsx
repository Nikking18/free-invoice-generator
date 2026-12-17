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
}

export function QuotaBanner({ quotaState, mode }: QuotaBannerProps) {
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
          className="no-print px-3.5 py-2.5 rounded-sm border border-amber-300 bg-amber-50 text-amber-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
        >
          <div className="flex items-start gap-2">
            <Sparkles className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
            <div className="leading-relaxed">
              <strong className="font-bold">
                {t('planProTrial')} — {days} {t('daysLeft')}
                {endDate ? ` (${endDate})` : ''}.
              </strong>{' '}
              {t('quotaTrialExpiringDesc')}
            </div>
          </div>
          <Link
            href="/pricing"
            className="shrink-0 inline-flex items-center justify-center gap-1 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-white bg-gray-900 hover:bg-gray-800 rounded-sm transition-colors"
          >
            <span>Keep Pro</span>
            <ArrowRight className="w-3 h-3" />
          </Link>
        </div>
      );
    }

    return (
      <div className="no-print px-3.5 py-2 rounded-sm border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs flex items-center gap-2">
        <Sparkles className="w-3.5 h-3.5 shrink-0 text-emerald-700" />
        <span>
          <strong className="font-bold">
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
          className="no-print p-3.5 rounded-sm border border-amber-300 bg-amber-50 text-amber-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
            <div className="space-y-0.5 leading-relaxed">
              <p className="font-bold">
                {quota.limit} {t('quotaGuestExhaustedTitle')}
              </p>
              <p className="text-amber-900">
                {t('quotaGuestExhaustedDesc')} {formatDailyReset(quota.resetsAt)}.
              </p>
            </div>
          </div>
          <Link
            href="/login?reason=guest_limit"
            onClick={() => flushDraftInvoice()}
            className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-white bg-gray-900 hover:bg-gray-800 rounded-sm transition-colors"
          >
            <span>{t('quotaGuestCta')}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      );
    }

    return (
      <div className="no-print px-3.5 py-2 rounded-sm border border-gray-200 bg-white text-gray-700 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Info className="w-3.5 h-3.5 shrink-0 text-gray-500" />
          <span>
            <strong className="text-gray-900">
              {quota.remaining} of {quota.limit}
            </strong>{' '}
            {t('quotaGuestLeft')}
          </span>
        </div>
        <Link
          href="/login?reason=guest_upsell"
          onClick={() => flushDraftInvoice()}
          className="inline-flex items-center gap-1 text-xs font-bold text-gray-900 hover:text-emerald-700 whitespace-nowrap transition-colors"
        >
          <span>{t('quotaGuestUpsell')}</span>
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
        className="no-print p-3.5 rounded-sm border border-amber-300 bg-amber-50 text-amber-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div className="flex items-start gap-2">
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
          className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-white bg-gray-900 hover:bg-gray-800 rounded-sm transition-colors"
        >
          <span>Upgrade to Pro</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>
    );
  }

  if (quota.remaining <= 2) {
    return (
      <div className="no-print px-3.5 py-2 rounded-sm border border-amber-200 bg-amber-50/70 text-amber-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-700" />
          <span>
            <strong className="font-bold">
              {quota.remaining} of {quota.limit}
            </strong>{' '}
            {t('quotaFreeLeft')} ({t('quotaResetsOn')} {formatMonthReset(quota.resetsAt)}).
          </span>
        </div>
        <Link
          href="/pricing"
          className="inline-flex items-center gap-1 text-xs font-bold text-gray-900 hover:text-emerald-700 whitespace-nowrap transition-colors"
        >
          <span>Upgrade to Pro</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>
    );
  }

  return (
    <div className="no-print px-3.5 py-2 rounded-sm border border-gray-200 bg-white text-gray-700 text-xs flex items-center gap-2">
      <Info className="w-3.5 h-3.5 shrink-0 text-gray-500" />
      <span>
        <strong className="text-gray-900">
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
