'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import { Invoice, InvoiceStatus, BusinessProfile } from '../lib/types';
import { formatCurrency, formatDate, getInvoiceCurrency, parseLocalDate } from '../lib/calculations';
import { downloadInvoicePdf, PdfDownloadError, type PdfQuotaState, type QuotaInfo } from '../lib/pdfClient';
import { flushDraftInvoice } from '../lib/draft';
import { GUEST_PLAN_INFO, RepoError, type WorkspaceMode, type WorkspacePlanInfo } from '../lib/repo/types';
import { FREE_CLOUD_LIMITS } from '../lib/entitlements';
import { useTranslation } from '../lib/i18n/LanguageContext';
import { QuotaBanner } from './QuotaBanner';
import { CloudCapAlert, CloudUsagePill } from './CloudCapBanner';
import { SendInvoiceModal } from './SendInvoiceModal';
import { useTurnstile } from './TurnstileWidget';
import { 
  Search, 
  Plus, 
  Edit, 
  Copy, 
  Trash2, 
  Download, 
  CheckCircle, 
  Receipt,
  AlertCircle,
  Clock,
  DollarSign,
  Send
} from 'lucide-react';

interface SavedInvoicesProps {
  invoices: Invoice[];
  businessProfile: BusinessProfile;
  mode?: WorkspaceMode;
  planInfo?: WorkspacePlanInfo;
  quotaState?: PdfQuotaState;
  onQuotaUpdated?: (quota?: QuotaInfo) => void;
  onOpenInvoice: (invoice: Invoice) => void;
  onDuplicateInvoice: (invoice: Invoice) => Promise<unknown>;
  onMarkAsPaid: (invoiceId: string) => Promise<void>;
  onDeleteInvoice: (invoiceId: string) => Promise<void>;
  onRefreshInvoices?: () => Promise<unknown>;
  onCreateNewClick: () => void;
}

export function SavedInvoices({
  invoices,
  businessProfile,
  mode = 'guest',
  planInfo = GUEST_PLAN_INFO,
  quotaState,
  onQuotaUpdated,
  onOpenInvoice,
  onDuplicateInvoice,
  onMarkAsPaid,
  onDeleteInvoice,
  onRefreshInvoices,
  onCreateNewClick,
}: SavedInvoicesProps) {
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [sendTargetInvoice, setSendTargetInvoice] = useState<Invoice | null>(null);

  const [exportingId, setExportingId] = useState<string | null>(null);
  const [exportError, setExportError] = useState<{ message: string; showSignUp?: boolean } | null>(null);
  const [capAlert, setCapAlert] = useState<{ current?: number; limit?: number } | null>(null);
  const turnstile = useTurnstile();

  const defaultCurrencyCode = businessProfile.defaultCurrency || 'USD';
  const defaultCurrencySymbol = businessProfile.defaultCurrencySymbol || '$';

  const fmt = (amount: number, inv: Invoice) => {
    const cur = getInvoiceCurrency(inv, businessProfile);
    return formatCurrency(amount, cur.code, cur.symbol);
  };

  // Server-side PDF download (keeps the invoice's saved template)
  const handleDirectPdfExport = async (inv: Invoice) => {
    setExportingId(inv.id);
    setExportError(null);
    try {
      const token = mode === 'guest' ? await turnstile.getToken() : undefined;
      const result = await downloadInvoicePdf({
        invoice: inv,
        profile: businessProfile,
        turnstileToken: token,
        mode,
      });
      onQuotaUpdated?.(result.quota);
    } catch (err) {
      if (err instanceof PdfDownloadError) {
        if (err.quota) onQuotaUpdated?.(err.quota);
        setExportError({
          message: err.userMessage,
          showSignUp: err.code === 'quota' && mode === 'guest',
        });
      } else {
        console.error('PDF Export failed:', err);
        setExportError({
          message: 'Failed to export PDF. Please check your connection and try again.',
        });
      }
    } finally {
      if (mode === 'guest') turnstile.reset();
      setExportingId(null);
    }
  };

  const handleDuplicate = async (inv: Invoice) => {
    setCapAlert(null);
    setExportError(null);
    try {
      await onDuplicateInvoice(inv);
    } catch (err) {
      if (err instanceof RepoError && err.code === 'PLAN_LIMIT_REACHED') {
        setCapAlert({ current: err.meta?.current, limit: err.meta?.limit });
      } else if (err instanceof RepoError) {
        setExportError({ message: err.userMessage });
      } else {
        setExportError({ message: 'Failed to duplicate invoice. Please try again.' });
      }
    }
  };

  /**
   * Dashboard metrics, per currency (adding USD and EUR together would be meaningless).
   * - Total Invoiced: excludes Drafts and Cancelled invoices
   * - Total Paid: includes partial payments
   * - Outstanding: balance on Sent and Overdue invoices only
   */
  const metrics = useMemo(() => {
    type Bucket = { totalInvoiced: number; totalPaid: number; totalOutstanding: number; thisMonthTotal: number; symbol: string };
    const byCurrency = new Map<string, Bucket>();

    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();

    invoices.forEach((inv) => {
      if (inv.status === 'Draft' || inv.status === 'Cancelled') return;
      const cur = getInvoiceCurrency(inv, businessProfile);
      const b =
        byCurrency.get(cur.code) ??
        { totalInvoiced: 0, totalPaid: 0, totalOutstanding: 0, thisMonthTotal: 0, symbol: cur.symbol };

      const grandTotal = inv.grandTotal || 0;
      const balance = inv.balanceDue || 0;

      b.totalInvoiced += grandTotal;
      b.totalPaid += Math.max(0, grandTotal - balance);
      if (inv.status === 'Sent' || inv.status === 'Overdue') {
        b.totalOutstanding += balance;
      }

      const invDate = parseLocalDate(inv.date);
      if (invDate && invDate.getMonth() === currentMonth && invDate.getFullYear() === currentYear) {
        b.thisMonthTotal += grandTotal;
      }
      byCurrency.set(cur.code, b);
    });

    const primary =
      byCurrency.get(defaultCurrencyCode) ??
      { totalInvoiced: 0, totalPaid: 0, totalOutstanding: 0, thisMonthTotal: 0, symbol: defaultCurrencySymbol };
    const others = [...byCurrency.entries()].filter(([code]) => code !== defaultCurrencyCode);

    return { primary, others };
  }, [invoices, businessProfile, defaultCurrencyCode, defaultCurrencySymbol]);

  const otherCurrencyLine = (key: 'totalInvoiced' | 'totalPaid' | 'totalOutstanding' | 'thisMonthTotal') =>
    metrics.others
      .filter(([, b]) => b[key] > 0)
      .map(([code, b]) => formatCurrency(b[key], code, b.symbol))
      .join(' · ');

  // Search & Status filtering
  const filteredInvoices = useMemo(() => {
    return invoices.filter((inv) => {
      const matchQuery =
        inv.invoiceNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
        inv.clientName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (inv.clientTaxId || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        (inv.projectTitle || '').toLowerCase().includes(searchQuery.toLowerCase());

      const matchStatus = statusFilter === 'All' || inv.status === statusFilter;

      return matchQuery && matchStatus;
    });
  }, [invoices, searchQuery, statusFilter]);

  const getStatusBadgeStyle = (status: InvoiceStatus) => {
    switch (status) {
      case 'Paid':
        return 'bg-emerald-50 text-emerald-800 border-emerald-300';
      case 'Overdue':
        return 'bg-rose-50 text-rose-800 border-rose-300';
      case 'Sent':
        return 'bg-gray-100 text-gray-800 border-gray-300';
      case 'Viewed':
        return 'bg-sky-50 text-sky-800 border-sky-300';
      case 'Cancelled':
        return 'bg-gray-100 text-gray-500 border-gray-300';
      case 'Draft':
      default:
        return 'bg-amber-50 text-amber-800 border-amber-300';
    }
  };

  return (
    <div className="space-y-6 font-sans">
      <QuotaBanner quotaState={quotaState} mode={mode} />

      {capAlert && (
        <CloudCapAlert
          resource="invoices"
          current={capAlert.current}
          limit={capAlert.limit}
          onDismiss={() => setCapAlert(null)}
        />
      )}

      {exportError && (
        <div role="status" className="p-3 rounded-sm border text-xs flex flex-wrap items-center justify-between gap-2 bg-rose-50 text-rose-900 border-rose-300">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{exportError.message}</span>
            {exportError.showSignUp && (
              <Link
                href="/login?reason=guest_limit"
                onClick={() => flushDraftInvoice()}
                className="ml-1 inline-flex items-center px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-white bg-gray-900 hover:bg-gray-800 rounded-sm"
              >
                {t('quotaGuestCta')} →
              </Link>
            )}
          </span>
          <button onClick={() => setExportError(null)} className="text-gray-400 hover:text-gray-600 cursor-pointer" aria-label="Dismiss">
            ✕
          </button>
        </div>
      )}

      {/* Top Metrics Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-gray-200 rounded-sm p-4 space-y-1 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold text-gray-500 uppercase tracking-wider">
            <span>{t('metricTotalInvoiced')}</span>
            <Receipt className="w-4 h-4 text-gray-400" />
          </div>
          <p className="text-lg sm:text-xl font-bold font-mono text-gray-900">
            {formatCurrency(metrics.primary.totalInvoiced, defaultCurrencyCode, metrics.primary.symbol)}
          </p>
          {otherCurrencyLine('totalInvoiced') && (
            <p className="text-[10px] font-mono text-gray-500 truncate" title={otherCurrencyLine('totalInvoiced')}>
              + {otherCurrencyLine('totalInvoiced')}
            </p>
          )}
        </div>

        <div className="bg-white border border-gray-200 rounded-sm p-4 space-y-1 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold text-emerald-700 uppercase tracking-wider">
            <span>{t('metricTotalPaid')}</span>
            <CheckCircle className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-lg sm:text-xl font-bold font-mono text-emerald-800">
            {formatCurrency(metrics.primary.totalPaid, defaultCurrencyCode, metrics.primary.symbol)}
          </p>
          {otherCurrencyLine('totalPaid') && (
            <p className="text-[10px] font-mono text-gray-500 truncate" title={otherCurrencyLine('totalPaid')}>
              + {otherCurrencyLine('totalPaid')}
            </p>
          )}
        </div>

        <div className="bg-white border border-gray-200 rounded-sm p-4 space-y-1 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold text-rose-700 uppercase tracking-wider">
            <span>{t('metricOutstanding')}</span>
            <Clock className="w-4 h-4 text-rose-600" />
          </div>
          <p className="text-lg sm:text-xl font-bold font-mono text-rose-800">
            {formatCurrency(metrics.primary.totalOutstanding, defaultCurrencyCode, metrics.primary.symbol)}
          </p>
          {otherCurrencyLine('totalOutstanding') && (
            <p className="text-[10px] font-mono text-gray-500 truncate" title={otherCurrencyLine('totalOutstanding')}>
              + {otherCurrencyLine('totalOutstanding')}
            </p>
          )}
        </div>

        <div className="bg-white border border-gray-200 rounded-sm p-4 space-y-1 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold text-gray-500 uppercase tracking-wider">
            <span>{t('metricThisMonth')}</span>
            <DollarSign className="w-4 h-4 text-gray-400" />
          </div>
          <p className="text-lg sm:text-xl font-bold font-mono text-gray-900">
            {formatCurrency(metrics.primary.thisMonthTotal, defaultCurrencyCode, metrics.primary.symbol)}
          </p>
          {otherCurrencyLine('thisMonthTotal') && (
            <p className="text-[10px] font-mono text-gray-500 truncate" title={otherCurrencyLine('thisMonthTotal')}>
              + {otherCurrencyLine('thisMonthTotal')}
            </p>
          )}
        </div>
      </div>

      {/* Action Bar & Search Filters */}
      <div className="bg-white border border-gray-200 rounded-sm p-4 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        {/* Status Pills Filter */}
        <div className="flex items-center space-x-1 overflow-x-auto scrollbar-none pb-1 md:pb-0 text-xs font-semibold">
          {['All', 'Draft', 'Sent', 'Paid', 'Overdue', 'Cancelled'].map((status) => {
            const isActive = statusFilter === status;
            return (
              <button
                key={status}
                onClick={() => setStatusFilter(status)}
                className={`px-3 py-1.5 rounded-sm whitespace-nowrap transition-colors uppercase tracking-wider ${
                  isActive
                    ? 'bg-gray-900 text-white font-bold'
                    : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100'
                }`}
              >
                {status === 'All' ? t('filterAll') : status}
              </button>
            );
          })}
        </div>

        {/* Search, Usage Pill & New Invoice */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          {planInfo.effectivePlan === 'free' && (
            <CloudUsagePill
              resource="invoices"
              current={invoices.length}
              limit={planInfo.cloudLimits?.maxInvoices ?? FREE_CLOUD_LIMITS.maxInvoices}
            />
          )}
          <div className="relative">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('searchInvoicesPlaceholder')}
              className="pl-9 pr-4 py-2 text-xs rounded-sm border border-gray-200 bg-gray-50 text-gray-900 w-full sm:w-64 focus:outline-none focus:border-gray-900"
            />
          </div>

          <button
            onClick={onCreateNewClick}
            className="flex items-center justify-center space-x-1.5 px-4 py-2 text-xs font-bold uppercase tracking-wider text-white bg-gray-900 hover:bg-gray-800 rounded-sm shadow-xs transition-colors shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{t('btnNewInvoice')}</span>
          </button>
        </div>
      </div>

      {/* Invoices List Table - Responsive Overflow Container */}
      {filteredInvoices.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-sm p-12 text-center space-y-3">
          <Receipt className="w-10 h-10 text-gray-300 mx-auto" />
          <p className="text-sm font-semibold text-gray-700">{t('msgNoInvoices')}</p>
          <p className="text-xs text-gray-500 max-w-sm mx-auto">
            {searchQuery || statusFilter !== 'All'
              ? 'No invoices match your search filters.'
              : mode === 'cloud'
              ? 'Create your first invoice to save it to your cloud workspace.'
              : 'Create your first invoice to store it locally in browser storage.'}
          </p>
          <button
            onClick={onCreateNewClick}
            className="inline-flex items-center space-x-1.5 px-4 py-2 text-xs font-bold text-white bg-gray-900 rounded-sm hover:bg-gray-800 transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>{t('btnNewInvoice')}</span>
          </button>
        </div>
      ) : (
        <div className="bg-white border border-gray-200 rounded-sm overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse min-w-[700px]">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200 text-gray-700 uppercase text-[10px] tracking-wider font-bold">
                  <th className="py-3 px-4">Invoice #</th>
                  <th className="py-3 px-4">Client / Project</th>
                  <th className="py-3 px-4">Date & Due</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Grand Total</th>
                  <th className="py-3 px-4 text-right">Balance Due</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredInvoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-gray-50/80 transition-colors group">
                    <td className="py-3.5 px-4 font-mono font-bold text-gray-900">
                      #{inv.invoiceNumber}
                      {inv.templateStyle && (
                        <span className="block text-[9px] font-sans font-normal text-gray-400 uppercase tracking-widest">
                          {inv.templateStyle}
                        </span>
                      )}
                    </td>

                    <td className="py-3.5 px-4">
                      <p className="font-bold text-gray-900">{inv.clientName || 'No Client'}</p>
                      {inv.projectTitle && (
                        <p className="text-gray-500 text-[11px] mt-0.5 truncate">{inv.projectTitle}</p>
                      )}
                    </td>

                    <td className="py-3.5 px-4 space-y-0.5">
                      <p className="text-gray-900 font-medium">{formatDate(inv.date)}</p>
                      <p className="text-[11px] text-gray-500">Due {formatDate(inv.dueDate)}</p>
                    </td>

                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-block px-2.5 py-0.5 text-[10px] font-bold border rounded-sm uppercase tracking-wider ${getStatusBadgeStyle(
                          inv.status
                        )}`}
                      >
                        {inv.status}
                      </span>
                    </td>

                    <td className="py-3.5 px-4 text-right font-mono font-bold text-gray-900">
                      {fmt(inv.grandTotal, inv)}
                    </td>

                    <td className="py-3.5 px-4 text-right font-mono font-bold">
                      {inv.balanceDue > 0 ? (
                        <span className="text-rose-700">
                          {fmt(inv.balanceDue, inv)}
                        </span>
                      ) : (
                        <span className="text-emerald-700">
                          {fmt(0, inv)}
                        </span>
                      )}
                    </td>

                    <td className="py-3.5 px-4 text-right">
                      <div className="flex items-center justify-end space-x-1">
                        <button
                          onClick={() => onOpenInvoice(inv)}
                          className="p-1.5 text-gray-600 hover:text-gray-900 rounded-sm hover:bg-gray-100 transition-colors"
                          title="Open & Edit Invoice"
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </button>

                        <button
                          onClick={() => setSendTargetInvoice(inv)}
                          className="p-1.5 text-emerald-700 hover:text-emerald-900 rounded-sm hover:bg-emerald-50 transition-colors cursor-pointer"
                          title="Send via Email, WhatsApp or Link"
                        >
                          <Send className="w-3.5 h-3.5" />
                        </button>

                        <button
                          onClick={() => handleDirectPdfExport(inv)}
                          disabled={exportingId !== null}
                          aria-busy={exportingId === inv.id}
                          className="p-1.5 text-gray-600 hover:text-gray-900 rounded-sm hover:bg-gray-100 transition-colors disabled:opacity-50"
                          title="Download PDF"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>

                        <button
                          onClick={() => void handleDuplicate(inv)}
                          className="p-1.5 text-gray-600 hover:text-gray-900 rounded-sm hover:bg-gray-100 transition-colors"
                          title="Duplicate Invoice"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>

                        {inv.status !== 'Paid' && (
                          <button
                            onClick={() => onMarkAsPaid(inv.id)}
                            className="p-1.5 text-emerald-700 hover:text-emerald-900 hover:bg-emerald-50 rounded-sm transition-colors"
                            title="Mark as Paid"
                          >
                            <CheckCircle className="w-3.5 h-3.5" />
                          </button>
                        )}

                        <button
                          onClick={() => setDeleteConfirmId(inv.id)}
                          className="p-1.5 text-gray-500 hover:text-rose-600 rounded-sm hover:bg-rose-50 transition-colors"
                          title="Delete Invoice"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteConfirmId && (
        <div className="fixed inset-0 bg-gray-900/60 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-sm border border-gray-200 p-6 max-w-sm w-full space-y-4 shadow-lg">
            <div className="flex items-center space-x-2 text-rose-600">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <h3 className="text-sm font-bold uppercase tracking-tight">Delete Invoice?</h3>
            </div>
            <p className="text-xs text-gray-600">
              {mode === 'cloud'
                ? 'Are you sure you want to remove this invoice from your cloud workspace? This cannot be undone.'
                : 'Are you sure you want to remove this invoice from local browser storage? This cannot be undone.'}
            </p>
            <div className="flex justify-end space-x-2 pt-2">
              <button
                onClick={() => setDeleteConfirmId(null)}
                className="px-3 py-1.5 text-xs font-semibold text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-sm"
              >
                {t('btnCancel')}
              </button>
              <button
                onClick={async () => {
                  await onDeleteInvoice(deleteConfirmId);
                  setDeleteConfirmId(null);
                }}
                className="px-3 py-1.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-sm"
              >
                {t('btnConfirm')}
              </button>
            </div>
          </div>
        </div>
      )}

      {sendTargetInvoice && (
        <SendInvoiceModal
          open={Boolean(sendTargetInvoice)}
          invoice={sendTargetInvoice}
          businessProfile={businessProfile}
          mode={mode}
          planInfo={planInfo}
          onClose={() => setSendTargetInvoice(null)}
          onStatusUpdated={() => {
            void onRefreshInvoices?.();
          }}
        />
      )}

      {mode === 'guest' && turnstile.widget}
    </div>
  );
}
