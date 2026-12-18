'use client';

import React, { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowRight, X } from 'lucide-react';
import { useTranslation } from '../lib/i18n/LanguageContext';

export type CloudCapResource = 'invoices' | 'clients' | 'items';

const NEAR_LIMIT_DISMISS_EVENT = 'fig-near-limit-dismiss-change';

export function getNearLimitDismissKey(
  orgId: string | null | undefined,
  plan: string,
  scope: string
): string {
  return `fig_near_limit_dismissed:${orgId || 'default'}:${plan}:${scope}`;
}

export function subscribeNearLimitDismissal(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onChange = () => callback();
  window.addEventListener('storage', onChange);
  window.addEventListener(NEAR_LIMIT_DISMISS_EVENT, onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener(NEAR_LIMIT_DISMISS_EVENT, onChange);
  };
}

export function isNearLimitDismissed(
  orgId: string | null | undefined,
  plan: string,
  scope: string,
  token = '1'
): boolean {
  if (typeof window === 'undefined') return false;
  const key = getNearLimitDismissKey(orgId, plan, scope);
  try {
    const val = window.localStorage.getItem(key);
    if (val !== null) return val === token;
  } catch {
    /* localStorage unavailable */
  }
  try {
    return window.sessionStorage.getItem(key) === token;
  } catch {
    return false;
  }
}

export function dismissNearLimitBanner(
  orgId: string | null | undefined,
  plan: string,
  scope: string,
  token = '1'
): void {
  if (typeof window === 'undefined') return;
  const key = getNearLimitDismissKey(orgId, plan, scope);
  try {
    window.localStorage.setItem(key, token);
  } catch {
    /* fallback to sessionStorage */
  }
  try {
    window.sessionStorage.setItem(key, token);
  } catch {
    /* storage blocked */
  }
  window.dispatchEvent(new Event(NEAR_LIMIT_DISMISS_EVENT));
}

interface CloudUsagePillProps {
  resource: CloudCapResource;
  current: number;
  limit: number;
}

const RESOURCE_LABEL: Record<CloudCapResource, string> = {
  invoices: 'invoices',
  clients: 'clients',
  items: 'items',
};

export function CloudUsagePill({ resource, current, limit }: CloudUsagePillProps) {
  const ratio = limit > 0 ? current / limit : 0;

  let tone = 'bg-slate-100 text-slate-600 border-slate-200';
  let suffix = RESOURCE_LABEL[resource];

  if (current > limit) {
    tone = 'bg-amber-100 text-amber-900 border-amber-300 font-semibold';
    suffix = '· Over Free cap';
  } else if (current >= limit) {
    tone = 'bg-amber-100 text-amber-900 border-amber-300 font-semibold';
    suffix = '· Limit reached';
  } else if (ratio >= 0.8) {
    tone = 'bg-amber-50 text-amber-800 border-amber-200';
  }

  return (
    <span
      className={`inline-flex items-center text-[11px] font-mono tabular-nums px-2.5 py-0.5 rounded-full border whitespace-nowrap ${tone}`}
      title={`Free plan cloud storage: ${current} of ${limit} ${RESOURCE_LABEL[resource]}`}
    >
      {current} / {limit} {suffix}
    </span>
  );
}

interface NearFreeLimitBannerProps {
  resource: CloudCapResource;
  current: number;
  limit: number;
  orgId?: string | null;
  plan?: string;
}

/**
 * Dismissible proactive "Near Free Limit" banner (>= 80% of Free cloud storage cap).
 * Dismissal persists per (orgId, plan, resource) so Free users aren't re-nagged on reload.
 */
export function NearFreeLimitBanner({
  resource,
  current,
  limit,
  orgId,
  plan = 'free',
}: NearFreeLimitBannerProps) {
  const scope = `cloud_${resource}`;
  const dismissed = useSyncExternalStore(
    subscribeNearLimitDismissal,
    () => isNearLimitDismissed(orgId, plan, scope),
    () => true
  );

  const ratio = limit > 0 ? current / limit : 0;
  if (plan !== 'free' || ratio < 0.8 || dismissed) return null;

  const atOrOver = current >= limit;

  return (
    <div
      role="status"
      className="no-print px-4 py-2.5 rounded-xl border border-amber-200 bg-amber-50/90 text-amber-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
    >
      <div className="flex items-start sm:items-center gap-2 min-w-0">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0 text-amber-700" aria-hidden="true" />
        <span className="leading-relaxed">
          <strong className="font-semibold">
            {atOrOver ? 'Free storage limit reached:' : 'Near Free limit:'}
          </strong>{' '}
          You&apos;re using{' '}
          <strong className="font-mono tabular-nums">
            {current} of {limit}
          </strong>{' '}
          saved cloud {RESOURCE_LABEL[resource]}. Upgrade to Pro ($10/mo · $8/mo yearly) for unlimited storage.
        </span>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <Link
          href="/pricing"
          className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold rounded-lg transition-colors whitespace-nowrap"
        >
          <span>Upgrade to Pro</span>
          <ArrowRight className="w-3 h-3" aria-hidden="true" />
        </Link>
        <button
          type="button"
          onClick={() => dismissNearLimitBanner(orgId, plan, scope)}
          aria-label="Dismiss near free limit banner"
          className="text-amber-700 hover:text-amber-950 hover:bg-amber-100 p-1 rounded-lg shrink-0 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

interface CloudCapAlertProps {
  resource: CloudCapResource;
  current?: number;
  limit?: number;
  onDismiss?: () => void;
  extraHint?: string;
}

export function CloudCapAlert({
  resource,
  current,
  limit,
  onDismiss,
  extraHint,
}: CloudCapAlertProps) {
  const { t } = useTranslation();

  const resolvedLimit =
    limit ?? (resource === 'invoices' ? 25 : resource === 'clients' ? 5 : 10);
  const currentClause = typeof current === 'number' ? ` (currently ${current})` : '';

  const title =
    resource === 'invoices'
      ? t('capInvoicesTitle')
      : resource === 'clients'
        ? t('capClientsTitle')
        : t('capItemsTitle');

  const body =
    resource === 'invoices'
      ? `Free accounts include up to ${resolvedLimit} saved cloud invoices${currentClause}. You can edit existing invoices, export a JSON backup, delete older invoices, or upgrade to Pro for unlimited cloud storage.`
      : resource === 'clients'
        ? `Free accounts include up to ${resolvedLimit} saved clients${currentClause}. You can still type client details manually on any invoice, delete an unused client, or upgrade to Pro for unlimited clients.`
        : `Free accounts include up to ${resolvedLimit} saved items${currentClause}. You can still add custom line items directly on any invoice, delete unused presets, or upgrade to Pro for unlimited items.`;

  return (
    <div
      role="alert"
      className="no-print p-4 rounded-xl border border-amber-200 bg-amber-50 text-amber-950 text-xs flex items-start justify-between gap-3"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
        <div className="space-y-1.5 leading-relaxed">
          <p className="font-bold">{title}</p>
          <p className="text-amber-900">{body}</p>
          {extraHint && <p className="font-semibold text-amber-950">{extraHint}</p>}
          <Link
            href="/pricing"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg transition-colors mt-1"
          >
            <span>Upgrade to Pro ($10/mo · $8/mo yearly)</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="text-amber-700 hover:text-amber-950 p-1 rounded-lg shrink-0 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}
