'use client';

import React from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowRight, X } from 'lucide-react';
import { useTranslation } from '../lib/i18n/LanguageContext';

export type CloudCapResource = 'invoices' | 'clients' | 'items';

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
            <span>Upgrade to Pro</span>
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
