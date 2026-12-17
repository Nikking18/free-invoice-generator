'use client';

import React from 'react';
import { AlertTriangle, X } from 'lucide-react';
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

  let tone = 'bg-gray-50 text-gray-600 border-gray-200';
  let suffix = RESOURCE_LABEL[resource];

  if (current > limit) {
    tone = 'bg-amber-100 text-amber-900 border-amber-300 font-bold';
    suffix = '· Over Free cap';
  } else if (current >= limit) {
    tone = 'bg-amber-100 text-amber-900 border-amber-300 font-bold';
    suffix = '· Limit reached';
  } else if (ratio >= 0.8) {
    tone = 'bg-amber-50 text-amber-800 border-amber-200';
  }

  return (
    <span
      className={`inline-flex items-center text-[11px] font-mono px-2 py-0.5 rounded-sm border whitespace-nowrap ${tone}`}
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
      ? `Free accounts include up to ${resolvedLimit} saved cloud invoices${currentClause}. You can still edit existing invoices, download PDFs, export a JSON backup, or delete older invoices to make space. Unlimited cloud storage launches with Pro.`
      : resource === 'clients'
      ? `Free accounts include up to ${resolvedLimit} saved clients${currentClause}. You can still type client details manually on any invoice, edit existing clients, or delete an unused client.`
      : `Free accounts include up to ${resolvedLimit} saved items${currentClause}. You can still add custom line items directly on any invoice or delete unused presets.`;

  return (
    <div
      role="alert"
      className="no-print p-3.5 rounded-sm border border-amber-300 bg-amber-50 text-amber-950 text-xs flex items-start justify-between gap-3"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
        <div className="space-y-1 leading-relaxed">
          <p className="font-bold">{title}</p>
          <p className="text-amber-900">{body}</p>
          {extraHint && <p className="font-semibold text-amber-950">{extraHint}</p>}
        </div>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="text-amber-700 hover:text-amber-950 p-0.5 shrink-0 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}
