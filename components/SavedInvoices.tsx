'use client';

import { useState, useMemo, useEffect } from 'react';
import Link from 'next/link';
import { Invoice, InvoiceStatus, BusinessProfile, UUID_RE } from '../lib/types';
import { formatCurrency, getInvoiceCurrency, parseLocalDate } from '../lib/calculations';
import { formatSafeDate, isValidISODate } from '../lib/invoiceDefaults';
import {
  downloadInvoicePdf,
  downloadSavedInvoicePdf,
  PdfDownloadError,
  type PdfQuotaState,
  type QuotaInfo,
} from '../lib/pdfClient';
import { downloadInvoicesCsv } from '../lib/csvExport';
import { trackPdfGenerated } from '../lib/analytics';
import { flushDraftInvoice } from '../lib/draft';
import { GUEST_PLAN_INFO, RepoError, type WorkspaceMode, type WorkspacePlanInfo } from '../lib/repo/types';
import { FREE_CLOUD_LIMITS } from '../lib/entitlements';
import { isReadOnlyRole, hasPermission } from '../lib/roles';
import { useTranslation } from '../lib/i18n/LanguageContext';
import { QuotaBanner } from './QuotaBanner';
import { CloudCapAlert, CloudUsagePill, NearFreeLimitBanner } from './CloudCapBanner';
import { PaymentsAndCreditsDrawer } from './PaymentsAndCreditsDrawer';
import { RecurringScheduleModal } from './RecurringScheduleModal';
import { SendInvoiceModal } from './SendInvoiceModal';
import { useTurnstile } from './TurnstileWidget';
import {
  Search,
  Plus,
  Edit,
  Copy,
  Trash2,
  Download,
  FileSpreadsheet,
  CheckCircle,
  Receipt,
  AlertCircle,
  Clock,
  DollarSign,
  Send,
  X,
  Banknote,
  ArrowRightLeft,
  CalendarClock,
  ShieldCheck,
  Loader2,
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

const FILTER_STATUSES = ['All', 'Draft', 'Sent', 'Viewed', 'Paid', 'Overdue', 'Cancelled'] as const;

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
  const [drawerInvoiceId, setDrawerInvoiceId] = useState<string | null>(null);
  const [recurringInvoiceId, setRecurringInvoiceId] = useState<string | null>(null);
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [approvalOverrides, setApprovalOverrides] = useState<
    Record<string, { approvedAt: string; approvedBy: string; approvedByRole: string }>
  >({});
  const [prevInvoices, setPrevInvoices] = useState(invoices);
  if (invoices !== prevInvoices) {
    setPrevInvoices(invoices);
    setApprovalOverrides({});
  }

  const isReadOnlyViewer = mode === 'cloud' && isReadOnlyRole(planInfo.role);
  const canApproveInvoices =
    mode === 'cloud' &&
    (hasPermission(planInfo.role, 'invoice:approve') ||
      hasPermission(planInfo.role, 'invoice:privileged_state'));
  const canManagePayments =
    mode === 'cloud' && hasPermission(planInfo.role, 'invoice:privileged_state');
  const canConvert = mode === 'cloud' && hasPermission(planInfo.role, 'invoice:write_draft');
  const canScheduleRecurring =
    mode === 'cloud' && hasPermission(planInfo.role, 'invoice:privileged_state');
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [exportError, setExportError] = useState<{ message: string; showSignUp?: boolean } | null>(null);
  const [csvNotice, setCsvNotice] = useState<string | null>(null);
  const [capAlert, setCapAlert] = useState<{ current?: number; limit?: number } | null>(null);
  const turnstile = useTurnstile();

  const handleSafeMarkAsPaid = async (invoiceId: string) => {
    setExportError(null);
    try {
      await onMarkAsPaid(invoiceId);
    } catch (err) {
      setExportError({
        message:
          err instanceof RepoError
            ? err.userMessage
            : 'Could not mark invoice as paid. Please try again.',
      });
    }
  };

  const handleSafeDelete = async (invoiceId: string) => {
    setExportError(null);
    try {
      await onDeleteInvoice(invoiceId);
    } catch (err) {
      setExportError({
        message:
          err instanceof RepoError
            ? err.userMessage
            : 'Could not delete invoice. Please try again.',
      });
    } finally {
      setDeleteConfirmId(null);
    }
  };

  useEffect(() => {
    if (!deleteConfirmId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDeleteConfirmId(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [deleteConfirmId]);

  const defaultCurrencyCode = businessProfile.defaultCurrency || 'USD';
  const defaultCurrencySymbol = businessProfile.defaultCurrencySymbol || '$';

  const fmt = (amount: number, inv: Invoice) => {
    const cur = getInvoiceCurrency(inv, businessProfile);
    return formatCurrency(amount, cur.code, cur.symbol);
  };

  const handleDirectPdfExport = async (inv: Invoice) => {
    setExportingId(inv.id);
    setExportError(null);
    try {
      const result = isReadOnlyViewer
        ? await downloadSavedInvoicePdf(inv.id, inv.invoiceNumber)
        : await downloadInvoicePdf({
            invoice: inv,
            profile: businessProfile,
            turnstileToken: mode === 'guest' ? await turnstile.getToken() : undefined,
            mode,
          });
      trackPdfGenerated({
        plan: planInfo.effectivePlan,
        mode,
        currency: getInvoiceCurrency(inv, businessProfile).code,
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

  const handleConvertToInvoice = async (inv: Invoice) => {
    if (!UUID_RE.test(inv.id) || convertingId) return;
    setConvertingId(inv.id);
    setExportError(null);
    setCapAlert(null);
    try {
      const res = await fetch(`/api/v1/invoices/${encodeURIComponent(inv.id)}/convert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({}),
      });
      const data = (await res.json().catch(() => ({}))) as {
        invoice?: Invoice;
        message?: string;
        meta?: { current?: number; limit?: number };
      };
      if (!res.ok) {
        if (res.status === 403 && data.meta?.limit !== undefined) {
          setCapAlert({ current: data.meta.current, limit: data.meta.limit });
          return;
        }
        throw new Error(data.message || 'Could not convert to invoice.');
      }
      await onRefreshInvoices?.();
      if (data.invoice) {
        setCsvNotice(`Converted ${inv.invoiceNumber} to invoice ${data.invoice.invoiceNumber}.`);
        onOpenInvoice(data.invoice);
      } else {
        setCsvNotice(`Converted ${inv.invoiceNumber} to invoice.`);
      }
    } catch (err) {
      setExportError({
        message: err instanceof Error ? err.message : 'Could not convert to invoice.',
      });
    } finally {
      setConvertingId(null);
    }
  };

  const handleApproveInvoice = async (inv: Invoice) => {
    if (!UUID_RE.test(inv.id) || approvingId) return;
    setApprovingId(inv.id);
    setExportError(null);
    try {
      const res = await fetch(`/api/v1/invoices/${encodeURIComponent(inv.id)}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({}),
      });
      const data = (await res.json().catch(() => ({}))) as {
        approval?: {
          approvedAt: string;
          approvedByName: string;
          approvedByRole: string;
        };
        message?: string;
      };
      if (!res.ok) {
        throw new Error(data.message || 'Could not approve invoice.');
      }
      if (data.approval) {
        setApprovalOverrides((prev) => ({
          ...prev,
          [inv.id]: {
            approvedAt: data.approval!.approvedAt,
            approvedBy: data.approval!.approvedByName,
            approvedByRole: data.approval!.approvedByRole,
          },
        }));
      }
      setCsvNotice(`Approved #${inv.invoiceNumber}. Recorded in workspace Audit Log.`);
      await onRefreshInvoices?.();
    } catch (err) {
      setExportError({
        message: err instanceof Error ? err.message : 'Could not approve invoice.',
      });
    } finally {
      setApprovingId(null);
    }
  };

  const getInvoiceApproval = (inv: Invoice) => {
    if (inv.voidedAt || inv.status === 'Cancelled') return null;
    if (approvalOverrides[inv.id]) return approvalOverrides[inv.id];
    if (inv.internalApprovedAt) {
      return {
        approvedAt: inv.internalApprovedAt,
        approvedBy: inv.internalApprovedBy || 'Team member',
        approvedByRole: inv.internalApprovedByRole || 'approver',
      };
    }
    return null;
  };

  const canApproveRecord = (inv: Invoice) =>
    canApproveInvoices &&
    UUID_RE.test(inv.id) &&
    !getInvoiceApproval(inv) &&
    inv.status !== 'Cancelled' &&
    !inv.voidedAt &&
    !(inv.status === 'Draft' && inv.lineItems.length === 0);

  const metrics = useMemo(() => {
    type Bucket = {
      totalInvoiced: number;
      totalPaid: number;
      totalOutstanding: number;
      thisMonthTotal: number;
      symbol: string;
    };
    const byCurrency = new Map<string, Bucket>();

    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();

    invoices.forEach((inv) => {
      if (inv.status === 'Draft' || inv.status === 'Cancelled') return;
      const cur = getInvoiceCurrency(inv, businessProfile);
      const b =
        byCurrency.get(cur.code) ??
        {
          totalInvoiced: 0,
          totalPaid: 0,
          totalOutstanding: 0,
          thisMonthTotal: 0,
          symbol: cur.symbol,
        };

      const grandTotal = inv.grandTotal || 0;
      const netPayable = inv.netPayable ?? grandTotal;
      const balance = inv.balanceDue || 0;

      b.totalInvoiced += grandTotal;
      b.totalPaid += inv.status === 'Paid' ? netPayable : Math.max(0, netPayable - balance);
      if (inv.status === 'Sent' || inv.status === 'Overdue' || inv.status === 'Viewed') {
        b.totalOutstanding += balance;
      }

      const invDate = isValidISODate(inv.date) ? parseLocalDate(inv.date) : null;
      if (invDate && invDate.getMonth() === currentMonth && invDate.getFullYear() === currentYear) {
        b.thisMonthTotal += grandTotal;
      }
      byCurrency.set(cur.code, b);
    });

    const primary =
      byCurrency.get(defaultCurrencyCode) ??
      {
        totalInvoiced: 0,
        totalPaid: 0,
        totalOutstanding: 0,
        thisMonthTotal: 0,
        symbol: defaultCurrencySymbol,
      };
    const others = [...byCurrency.entries()].filter(([code]) => code !== defaultCurrencyCode);

    return { primary, others };
  }, [invoices, businessProfile, defaultCurrencyCode, defaultCurrencySymbol]);

  const otherCurrencyLine = (
    key: 'totalInvoiced' | 'totalPaid' | 'totalOutstanding' | 'thisMonthTotal'
  ) =>
    metrics.others
      .filter(([, b]) => b[key] > 0)
      .map(([code, b]) => formatCurrency(b[key], code, b.symbol))
      .join(' · ');

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { All: invoices.length };
    for (const s of FILTER_STATUSES) {
      if (s !== 'All') counts[s] = 0;
    }
    invoices.forEach((inv) => {
      counts[inv.status] = (counts[inv.status] || 0) + 1;
    });
    return counts;
  }, [invoices]);

  const draftCount = statusCounts.Draft ?? 0;

  const filteredInvoices = useMemo(() => {
    const q = searchQuery.toLowerCase();
    return invoices.filter((inv) => {
      const matchQuery =
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.clientName.toLowerCase().includes(q) ||
        (inv.clientTaxId || '').toLowerCase().includes(q) ||
        (inv.projectTitle || '').toLowerCase().includes(q);

      const matchStatus = statusFilter === 'All' || inv.status === statusFilter;

      return matchQuery && matchStatus;
    });
  }, [invoices, searchQuery, statusFilter]);

  const isFilteredView = statusFilter !== 'All' || searchQuery.trim().length > 0;
  const csvExportTarget = isFilteredView ? filteredInvoices : invoices;

  const handleExportCsv = () => {
    if (csvExportTarget.length === 0) return;
    setExportError(null);
    try {
      const { filename, rowCount } = downloadInvoicesCsv(csvExportTarget, businessProfile);
      setCsvNotice(
        `Exported ${rowCount} ${isFilteredView ? 'filtered ' : ''}${rowCount === 1 ? 'invoice' : 'invoices'} to ${filename} (Excel & QuickBooks ready).`
      );
    } catch (err) {
      console.error('CSV Export failed:', err);
      setExportError({
        message: 'Failed to export CSV ledger. Please try again.',
      });
    }
  };

  const getStatusBadgeStyle = (status: InvoiceStatus) => {
    switch (status) {
      case 'Paid':
        return 'bg-emerald-50 text-emerald-800 border-emerald-200';
      case 'Overdue':
        return 'bg-rose-50 text-rose-800 border-rose-200';
      case 'Sent':
        return 'bg-slate-100 text-slate-700 border-slate-200';
      case 'Viewed':
        return 'bg-sky-50 text-sky-800 border-sky-200';
      case 'Cancelled':
        return 'bg-slate-100 text-slate-500 border-slate-200';
      case 'Draft':
      default:
        return 'bg-amber-50 text-amber-800 border-amber-200';
    }
  };

  const drawerInvoice = drawerInvoiceId
    ? invoices.find((i) => i.id === drawerInvoiceId) ?? null
    : null;
  const recurringInvoice = recurringInvoiceId
    ? invoices.find((i) => i.id === recurringInvoiceId) ?? null
    : null;

  return (
    <div className="space-y-5 font-sans">
      <QuotaBanner quotaState={quotaState} mode={mode} orgId={planInfo.orgId} />

      {mode === 'cloud' && planInfo.effectivePlan === 'free' && (
        <NearFreeLimitBanner
          resource="invoices"
          current={invoices.length}
          limit={planInfo.cloudLimits?.maxInvoices ?? FREE_CLOUD_LIMITS.maxInvoices}
          orgId={planInfo.orgId}
          plan={planInfo.effectivePlan}
        />
      )}

      {capAlert && (
        <CloudCapAlert
          resource="invoices"
          current={capAlert.current}
          limit={capAlert.limit}
          onDismiss={() => setCapAlert(null)}
        />
      )}

      {exportError && (
        <div
          role="status"
          className="px-4 py-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 bg-rose-50 text-rose-950 border-rose-200"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{exportError.message}</span>
            {exportError.showSignUp && (
              <Link
                href="/sign-up?reason=guest_limit"
                onClick={() => flushDraftInvoice()}
                className="ml-1 inline-flex items-center px-3 py-1 text-[11px] font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
              >
                {t('quotaGuestCta')}
              </Link>
            )}
          </span>
          <button
            type="button"
            onClick={() => setExportError(null)}
            className="text-slate-500 hover:text-slate-800 min-w-[24px] min-h-[24px] inline-flex items-center justify-center rounded-lg cursor-pointer"
            aria-label="Dismiss"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {csvNotice && (
        <div
          role="status"
          className="px-4 py-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 bg-emerald-50 text-emerald-950 border-emerald-200"
        >
          <span className="flex items-center gap-2">
            <CheckCircle className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{csvNotice}</span>
          </span>
          <button
            type="button"
            onClick={() => setCsvNotice(null)}
            className="text-emerald-700 hover:text-emerald-950 min-w-[24px] min-h-[24px] inline-flex items-center justify-center rounded-lg cursor-pointer"
            aria-label="Dismiss CSV export notice"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 4 Health-First KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <div className="bg-white border border-slate-200 border-l-[3px] border-l-slate-900 rounded-xl p-4 space-y-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>{t('metricTotalInvoiced')}</span>
            <Receipt className="w-4 h-4 text-slate-400 shrink-0" />
          </div>
          <p className="text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900 truncate">
            {formatCurrency(metrics.primary.totalInvoiced, defaultCurrencyCode, metrics.primary.symbol)}
          </p>
          {draftCount > 0 && (
            <p className="text-[11px] text-slate-500">
              Excludes {draftCount} draft{draftCount === 1 ? '' : 's'}
            </p>
          )}
          {otherCurrencyLine('totalInvoiced') && (
            <p
              className="text-[10px] font-mono tabular-nums text-slate-500 truncate"
              title={otherCurrencyLine('totalInvoiced')}
            >
              + {otherCurrencyLine('totalInvoiced')}
            </p>
          )}
        </div>

        <div className="bg-white border border-slate-200 border-l-[3px] border-l-emerald-600 rounded-xl p-4 space-y-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-700">
            <span>Collected</span>
            <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
          </div>
          <p className="text-lg sm:text-xl font-bold font-mono tabular-nums text-emerald-800 truncate">
            {formatCurrency(metrics.primary.totalPaid, defaultCurrencyCode, metrics.primary.symbol)}
          </p>
          {otherCurrencyLine('totalPaid') && (
            <p
              className="text-[10px] font-mono tabular-nums text-slate-500 truncate"
              title={otherCurrencyLine('totalPaid')}
            >
              + {otherCurrencyLine('totalPaid')}
            </p>
          )}
        </div>

        <div className="bg-white border border-slate-200 border-l-[3px] border-l-rose-600 rounded-xl p-4 space-y-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between text-[11px] font-semibold text-rose-700">
            <span>{t('metricOutstanding')}</span>
            <Clock className="w-4 h-4 text-rose-600 shrink-0" />
          </div>
          <p className="text-lg sm:text-xl font-bold font-mono tabular-nums text-rose-800 truncate">
            {formatCurrency(metrics.primary.totalOutstanding, defaultCurrencyCode, metrics.primary.symbol)}
          </p>
          {otherCurrencyLine('totalOutstanding') && (
            <p
              className="text-[10px] font-mono tabular-nums text-slate-500 truncate"
              title={otherCurrencyLine('totalOutstanding')}
            >
              + {otherCurrencyLine('totalOutstanding')}
            </p>
          )}
        </div>

        <div className="bg-white border border-slate-200 border-l-[3px] border-l-sky-600 rounded-xl p-4 space-y-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>{t('metricThisMonth')}</span>
            <DollarSign className="w-4 h-4 text-sky-600 shrink-0" />
          </div>
          <p className="text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900 truncate">
            {formatCurrency(metrics.primary.thisMonthTotal, defaultCurrencyCode, metrics.primary.symbol)}
          </p>
          {otherCurrencyLine('thisMonthTotal') && (
            <p
              className="text-[10px] font-mono tabular-nums text-slate-500 truncate"
              title={otherCurrencyLine('thisMonthTotal')}
            >
              + {otherCurrencyLine('thisMonthTotal')}
            </p>
          )}
        </div>
      </div>

      {/* Filter Pills, Search & Primary CTA */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col xl:flex-row xl:items-center justify-between gap-3.5">
        {/* Status Filter Pills with Live Counts */}
        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-1 xl:pb-0 min-w-0 text-xs">
          {FILTER_STATUSES.map((status) => {
            const isActive = statusFilter === status;
            const count = statusCounts[status] ?? 0;
            return (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg whitespace-nowrap font-semibold transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <span>{status === 'All' ? t('filterAll') : status}</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono tabular-nums ${
                    isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Search, Usage Pill, Export CSV & New Invoice */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 shrink-0">
          {planInfo.effectivePlan === 'free' && (
            <CloudUsagePill
              resource="invoices"
              current={invoices.length}
              limit={planInfo.cloudLimits?.maxInvoices ?? FREE_CLOUD_LIMITS.maxInvoices}
            />
          )}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('searchInvoicesPlaceholder')}
              aria-label={t('searchInvoicesPlaceholder')}
              className="pl-9 pr-4 py-2 text-xs rounded-lg border border-slate-200 bg-slate-50 text-slate-900 w-full sm:w-52 xl:w-56 focus:outline-none focus:border-slate-900 focus:bg-white transition-colors"
            />
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={csvExportTarget.length === 0}
            title={
              csvExportTarget.length === 0
                ? isFilteredView
                  ? 'No invoices match the current filter to export'
                  : 'Save at least one invoice to export CSV'
                : `Export ${csvExportTarget.length} ${isFilteredView ? 'filtered ' : ''}${csvExportTarget.length === 1 ? 'invoice' : 'invoices'} to CSV (Excel & QuickBooks ready)`
            }
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg shadow-2xs transition-colors shrink-0 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>
              {isFilteredView ? `Export CSV (${csvExportTarget.length})` : 'Export CSV'}
            </span>
          </button>

          {!isReadOnlyViewer && (
            <button
              type="button"
              onClick={onCreateNewClick}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg shadow-xs transition-colors shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{t('btnNewInvoice')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Invoices List */}
      {filteredInvoices.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="w-12 h-12 rounded-xl bg-slate-100 border border-slate-200 text-slate-400 flex items-center justify-center mx-auto">
            <Receipt className="w-6 h-6" />
          </div>
          <p className="text-sm font-bold text-slate-900">{t('msgNoInvoices')}</p>
          <p className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
            {searchQuery || statusFilter !== 'All'
              ? 'No invoices match your current search or status filter.'
              : mode === 'cloud'
                ? 'Create your first invoice to save it to your cloud workspace.'
                : 'Create your first invoice to store it privately in your browser.'}
          </p>
          {!isReadOnlyViewer && (
            <button
              type="button"
              onClick={onCreateNewClick}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{t('btnNewInvoice')}</span>
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Desktop Dense Ledger Table (md+) */}
          <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px] tracking-wider font-semibold">
                    <th className="py-3 px-4">Invoice #</th>
                    <th className="py-3 px-4">Client / Project</th>
                    <th className="py-3 px-4">Issued &amp; Due</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Total</th>
                    <th className="py-3 px-4 text-right">Balance Due</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredInvoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50/90 transition-colors group">
                      <td className="py-3.5 px-4 font-mono font-bold text-slate-900 tabular-nums">
                        <button
                          type="button"
                          onClick={() => onOpenInvoice(inv)}
                          className="min-h-[24px] inline-flex items-center hover:underline text-left cursor-pointer"
                        >
                          #{inv.invoiceNumber}
                        </button>
                        {inv.templateStyle && (
                          <span className="block text-[10px] font-sans font-normal text-slate-500 capitalize mt-0.5">
                            {inv.templateStyle}
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 max-w-[240px]">
                        <p className="font-semibold text-slate-900 truncate">{inv.clientName || 'No Client'}</p>
                        {inv.projectTitle && (
                          <p className="text-slate-500 text-[11px] mt-0.5 truncate">{inv.projectTitle}</p>
                        )}
                      </td>

                      <td className="py-3.5 px-4 space-y-0.5 tabular-nums whitespace-nowrap">
                        <p className="text-slate-900 font-medium">{formatSafeDate(inv.date, '—')}</p>
                        <p className="text-[11px] text-slate-500">
                          {formatSafeDate(inv.dueDate, '')
                            ? `Due ${formatSafeDate(inv.dueDate, '')}`
                            : 'No due date'}
                        </p>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 text-[11px] font-semibold border rounded-full ${getStatusBadgeStyle(
                              inv.status
                            )}`}
                          >
                            {inv.status}
                          </span>
                          {(() => {
                            const approval = getInvoiceApproval(inv);
                            if (!approval) return null;
                            return (
                              <span
                                title={`Approved by ${approval.approvedBy} on ${formatSafeDate(approval.approvedAt, approval.approvedAt)}`}
                                className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-full"
                              >
                                <ShieldCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
                                <span>Approved</span>
                              </span>
                            );
                          })()}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {fmt(inv.grandTotal, inv)}
                      </td>

                      <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                        {inv.balanceDue > 0 ? (
                          <span className="text-rose-700">{fmt(inv.balanceDue, inv)}</span>
                        ) : (
                          <span className="text-emerald-700">{fmt(0, inv)}</span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1 opacity-85 group-hover:opacity-100 transition-opacity">
                          <button
                            type="button"
                            onClick={() => onOpenInvoice(inv)}
                            className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                            title={isReadOnlyViewer ? 'View Invoice' : 'Open & Edit Invoice'}
                            aria-label={`${isReadOnlyViewer ? 'View' : 'Edit'} ${inv.invoiceNumber}`}
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>

                          {canApproveRecord(inv) && (
                            <button
                              type="button"
                              disabled={approvingId === inv.id}
                              onClick={() => void handleApproveInvoice(inv)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                              title="Approve Invoice"
                              aria-label={`Approve ${inv.invoiceNumber}`}
                            >
                              {approvingId === inv.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                              ) : (
                                <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                              )}
                              <span>Approve</span>
                            </button>
                          )}

                          {!isReadOnlyViewer && (
                            <button
                              type="button"
                              onClick={() => setSendTargetInvoice(inv)}
                              className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-emerald-700 hover:text-emerald-900 rounded-lg hover:bg-emerald-50 transition-colors cursor-pointer"
                              title="Send via Email, WhatsApp or Link"
                              aria-label={`Send ${inv.invoiceNumber}`}
                            >
                              <Send className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {mode === 'cloud' && UUID_RE.test(inv.id) && (
                            <button
                              type="button"
                              onClick={() => setDrawerInvoiceId(inv.id)}
                              className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-slate-700 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                              title="Payments & Credits"
                              aria-label={`Payments & Credits for ${inv.invoiceNumber}`}
                            >
                              <Banknote className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {canConvert &&
                            UUID_RE.test(inv.id) &&
                            (inv.documentType === 'quote' || inv.documentType === 'estimate') &&
                            inv.status !== 'Cancelled' &&
                            !inv.voidedAt && (
                              <button
                                type="button"
                                disabled={convertingId === inv.id}
                                onClick={() => void handleConvertToInvoice(inv)}
                                className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-sky-700 hover:text-sky-900 rounded-lg hover:bg-sky-50 transition-colors cursor-pointer disabled:opacity-50"
                                title="Convert to Invoice"
                                aria-label={`Convert ${inv.invoiceNumber} to Invoice`}
                              >
                                <ArrowRightLeft className="w-3.5 h-3.5" />
                              </button>
                            )}

                          {canScheduleRecurring &&
                            UUID_RE.test(inv.id) &&
                            inv.documentType !== 'quote' &&
                            inv.documentType !== 'estimate' &&
                            inv.status !== 'Cancelled' &&
                            !inv.voidedAt && (
                              <button
                                type="button"
                                onClick={() => setRecurringInvoiceId(inv.id)}
                                className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-emerald-700 hover:text-emerald-900 rounded-lg hover:bg-emerald-50 transition-colors cursor-pointer"
                                title="Make Recurring"
                                aria-label={`Make ${inv.invoiceNumber} recurring`}
                              >
                                <CalendarClock className="w-3.5 h-3.5" />
                              </button>
                            )}

                          <button
                            type="button"
                            onClick={() => handleDirectPdfExport(inv)}
                            disabled={exportingId !== null}
                            aria-busy={exportingId === inv.id}
                            className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors disabled:opacity-50 cursor-pointer"
                            title="Download PDF"
                            aria-label={`Download PDF ${inv.invoiceNumber}`}
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>

                          {!isReadOnlyViewer && (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleDuplicate(inv)}
                                className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                                title="Duplicate Invoice"
                                aria-label={`Duplicate ${inv.invoiceNumber}`}
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>

                              {inv.status !== 'Paid' && (
                                <button
                                  type="button"
                                  onClick={() => void handleSafeMarkAsPaid(inv.id)}
                                  className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-emerald-700 hover:text-emerald-900 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer"
                                  title="Mark as Paid"
                                  aria-label={`Mark ${inv.invoiceNumber} as paid`}
                                >
                                  <CheckCircle className="w-3.5 h-3.5" />
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => setDeleteConfirmId(inv.id)}
                                className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-slate-500 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer"
                                title="Delete Invoice"
                                aria-label={`Delete ${inv.invoiceNumber}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Structured Ledger Cards (< md, zero horizontal overflow) */}
          <div className="md:hidden space-y-3">
            {filteredInvoices.map((inv) => (
              <div
                key={inv.id}
                className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => onOpenInvoice(inv)}
                        className="min-h-[24px] inline-flex items-center font-mono font-bold text-sm text-slate-900 hover:underline tabular-nums cursor-pointer"
                      >
                        #{inv.invoiceNumber}
                      </button>
                      <span
                        className={`px-2 py-0.5 text-[10px] font-semibold border rounded-full ${getStatusBadgeStyle(
                          inv.status
                        )}`}
                      >
                        {inv.status}
                      </span>
                      {(() => {
                        const approval = getInvoiceApproval(inv);
                        if (!approval) return null;
                        return (
                          <span
                            title={`Approved by ${approval.approvedBy}`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-full"
                          >
                            <ShieldCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span>Approved</span>
                          </span>
                        );
                      })()}
                    </div>
                    <p className="text-xs font-semibold text-slate-800 mt-1 truncate">
                      {inv.clientName || 'No Client'}
                    </p>
                    {inv.projectTitle && (
                      <p className="text-[11px] text-slate-500 truncate">{inv.projectTitle}</p>
                    )}
                  </div>

                  <div className="text-right shrink-0">
                    <p className="text-sm font-mono font-bold text-slate-900 tabular-nums">
                      {fmt(inv.grandTotal, inv)}
                    </p>
                    <p
                      className={`text-[11px] font-mono tabular-nums mt-0.5 ${
                        inv.balanceDue > 0 ? 'text-rose-700 font-semibold' : 'text-emerald-700'
                      }`}
                    >
                      {inv.balanceDue > 0 ? `Due ${fmt(inv.balanceDue, inv)}` : 'Settled'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] text-slate-500 pt-2 border-t border-slate-100">
                  <span>Issued {formatSafeDate(inv.date, '—')}</span>
                  <span>
                    {formatSafeDate(inv.dueDate, '')
                      ? `Due ${formatSafeDate(inv.dueDate, '')}`
                      : 'No due date'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenInvoice(inv)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                    >
                      <Edit className="w-3.5 h-3.5" />
                      <span>{isReadOnlyViewer ? 'View' : 'Edit'}</span>
                    </button>
                    {canApproveRecord(inv) && (
                      <button
                        type="button"
                        disabled={approvingId === inv.id}
                        onClick={() => void handleApproveInvoice(inv)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg cursor-pointer disabled:opacity-50"
                      >
                        {approvingId === inv.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>Approve</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDirectPdfExport(inv)}
                      disabled={exportingId !== null}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>PDF</span>
                    </button>
                    {!isReadOnlyViewer && (
                      <button
                        type="button"
                        onClick={() => setSendTargetInvoice(inv)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Send</span>
                      </button>
                    )}
                    {mode === 'cloud' && UUID_RE.test(inv.id) && (
                      <button
                        type="button"
                        onClick={() => setDrawerInvoiceId(inv.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                      >
                        <Banknote className="w-3.5 h-3.5" />
                        <span>Payments &amp; Credits</span>
                      </button>
                    )}
                    {canConvert &&
                      UUID_RE.test(inv.id) &&
                      (inv.documentType === 'quote' || inv.documentType === 'estimate') &&
                      inv.status !== 'Cancelled' &&
                      !inv.voidedAt && (
                        <button
                          type="button"
                          disabled={convertingId === inv.id}
                          onClick={() => void handleConvertToInvoice(inv)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-sky-900 bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded-lg cursor-pointer disabled:opacity-50"
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5" />
                          <span>Convert to Invoice</span>
                        </button>
                      )}
                    {canScheduleRecurring &&
                      UUID_RE.test(inv.id) &&
                      inv.documentType !== 'quote' &&
                      inv.documentType !== 'estimate' &&
                      inv.status !== 'Cancelled' &&
                      !inv.voidedAt && (
                        <button
                          type="button"
                          onClick={() => setRecurringInvoiceId(inv.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg cursor-pointer"
                        >
                          <CalendarClock className="w-3.5 h-3.5" />
                          <span>Make Recurring</span>
                        </button>
                      )}
                  </div>

                  {!isReadOnlyViewer && (
                    <div className="flex items-center gap-1">
                      {inv.status !== 'Paid' && (
                        <button
                          type="button"
                          onClick={() => void handleSafeMarkAsPaid(inv.id)}
                          className="p-2 text-emerald-700 hover:bg-emerald-50 rounded-lg cursor-pointer"
                          title="Mark as Paid"
                          aria-label={`Mark ${inv.invoiceNumber} as paid`}
                        >
                          <CheckCircle className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDuplicate(inv)}
                        className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
                        title="Duplicate Invoice"
                        aria-label={`Duplicate ${inv.invoiceNumber}`}
                      >
                        <Copy className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmId(inv.id)}
                        className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                        title="Delete Invoice"
                        aria-label={`Delete ${inv.invoiceNumber}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Delete Confirmation Modal */}
      {deleteConfirmId && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-invoice-title"
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4 z-50"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDeleteConfirmId(null);
          }}
        >
          <div className="bg-white rounded-xl border border-slate-200 p-6 max-w-sm w-full space-y-4 shadow-xl">
            <div className="flex items-center gap-2.5 text-rose-600">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <h3 id="delete-invoice-title" className="text-sm font-bold text-slate-900">
                Delete Invoice?
              </h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {mode === 'cloud'
                ? 'Are you sure you want to remove this invoice from your cloud workspace? This action cannot be undone.'
                : 'Are you sure you want to remove this invoice from local browser storage? This action cannot be undone.'}
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmId(null)}
                className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                {t('btnCancel')}
              </button>
              <button
                type="button"
                onClick={() => void handleSafeDelete(deleteConfirmId)}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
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

      {drawerInvoice && (() => {
        const cur = getInvoiceCurrency(drawerInvoice, businessProfile);
        return (
          <PaymentsAndCreditsDrawer
            open={Boolean(drawerInvoice)}
            onClose={() => setDrawerInvoiceId(null)}
            canManagePayments={canManagePayments}
            canConvert={canConvert}
            invoice={{
              id: drawerInvoice.id,
              invoiceNumber: drawerInvoice.invoiceNumber,
              status: drawerInvoice.status,
              currencyCode: cur.code,
              currencySymbol: cur.symbol,
              grandTotal: drawerInvoice.grandTotal,
              amountPaid: drawerInvoice.amountPaid,
              balanceDue: drawerInvoice.balanceDue,
              clientEmail: drawerInvoice.clientEmail,
              documentType: drawerInvoice.documentType,
              voidedAt: drawerInvoice.voidedAt,
              depositRequired: drawerInvoice.depositRequired,
              estimateApprovedAt: drawerInvoice.estimateApprovedAt,
              estimateApprovedBy: drawerInvoice.estimateApprovedBy,
            }}
            onUpdated={() => {
              void onRefreshInvoices?.();
            }}
          />
        );
      })()}

      {recurringInvoice && (
        <RecurringScheduleModal
          open={Boolean(recurringInvoice)}
          onClose={() => setRecurringInvoiceId(null)}
          invoice={recurringInvoice}
          planInfo={planInfo}
          onCreated={() => {
            void onRefreshInvoices?.();
          }}
        />
      )}

      {mode === 'guest' && turnstile.widget}
    </div>
  );
}
