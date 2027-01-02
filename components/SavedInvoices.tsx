'use client';

import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { Invoice, InvoiceStatus, BusinessProfile, UUID_RE, type DocumentType } from '../lib/types';
import { formatCurrency, getInvoiceCurrency, localToday, parseLocalDate } from '../lib/calculations';
import {
  TAX_YEAR_REGIMES,
  getTaxYearBounds,
  listTaxYears,
  type TaxYearRegime,
} from '../lib/taxYear';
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
import { ProgressDrawModal } from './ProgressDrawModal';
import { ChangeOrderModal } from './ChangeOrderModal';
import { RecurringScheduleModal } from './RecurringScheduleModal';
import { toMinorUnits } from '../lib/server/money';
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
  Archive,
  BellOff,
  Filter,
  MoreHorizontal,
  FilePlus2,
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
  const [clientFilter, setClientFilter] = useState<string>('All');
  const [docTypeFilter, setDocTypeFilter] = useState<'all' | DocumentType>('all');
  const [dateFilterMode, setDateFilterMode] = useState<'all' | 'tax_year' | 'custom'>('all');
  const [filterRegime, setFilterRegime] = useState<TaxYearRegime>('calendar');
  const [filterTaxYear, setFilterTaxYear] = useState<number>(new Date().getFullYear());
  const [filterDateFrom, setFilterDateFrom] = useState<string>('');
  const [filterDateTo, setFilterDateTo] = useState<string>('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchBusy, setBatchBusy] = useState<string | null>(null);
  const [snoozingId, setSnoozingId] = useState<string | null>(null);
  const [waivingLateFeeId, setWaivingLateFeeId] = useState<string | null>(null);
  const [openMenuInvoiceId, setOpenMenuInvoiceId] = useState<string | null>(null);
  const menuTriggerRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const returnFocusElRef = useRef<HTMLElement | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const deleteDialogRef = useRef<HTMLDivElement | null>(null);
  const closeDeleteConfirm = useCallback(() => setDeleteConfirmId(null), []);
  useDialogA11y(Boolean(deleteConfirmId), closeDeleteConfirm, deleteDialogRef);
  const [sendTargetInvoice, setSendTargetInvoice] = useState<Invoice | null>(null);
  const [drawerInvoiceId, setDrawerInvoiceId] = useState<string | null>(null);
  const [recurringInvoiceId, setRecurringInvoiceId] = useState<string | null>(null);
  const [drawQuoteInvoice, setDrawQuoteInvoice] = useState<Invoice | null>(null);
  const [changeOrderTarget, setChangeOrderTarget] = useState<Invoice | null>(null);

  const anyMenuModalOpen = Boolean(
    deleteConfirmId ||
      sendTargetInvoice ||
      recurringInvoiceId ||
      drawQuoteInvoice ||
      changeOrderTarget
  );
  const wasMenuModalOpenRef = useRef(false);
  useEffect(() => {
    if (anyMenuModalOpen) {
      wasMenuModalOpenRef.current = true;
      return;
    }
    if (wasMenuModalOpenRef.current) {
      wasMenuModalOpenRef.current = false;
      const target = returnFocusElRef.current;
      returnFocusElRef.current = null;
      if (target && target.isConnected) {
        target.focus({ preventScroll: true });
      }
    }
  }, [anyMenuModalOpen]);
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
    mode === 'cloud' && hasPermission(planInfo.role, 'invoice:approve');
  const canManagePayments =
    mode === 'cloud' && hasPermission(planInfo.role, 'invoice:privileged_state');
  const canMarkPaid = mode === 'guest' || canManagePayments;
  const canDeleteRecord = (inv: Invoice): boolean => {
    if (mode !== 'cloud') return true;
    if (!hasPermission(planInfo.role, 'invoice:delete_own_draft')) return false;
    if (inv.status !== 'Draft' || Boolean(inv.voidedAt)) return false;
    if (
      planInfo.role === 'member' &&
      inv.createdByUserId &&
      planInfo.user?.id &&
      inv.createdByUserId !== planInfo.user.id
    ) {
      return false;
    }
    return true;
  };
  const canConvert = mode === 'cloud' && hasPermission(planInfo.role, 'invoice:write_draft');
  const canAddChangeOrder = (inv: Invoice) =>
    mode === 'cloud' &&
    canConvert &&
    UUID_RE.test(inv.id) &&
    inv.status !== 'Cancelled' &&
    !inv.voidedAt &&
    (!inv.documentType ||
      inv.documentType === 'invoice' ||
      inv.documentType === 'quote' ||
      inv.documentType === 'estimate');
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

  const handleWaiveLateFee = async (inv: Invoice) => {
    if (!UUID_RE.test(inv.id) || waivingLateFeeId) return;
    setExportError(null);
    setWaivingLateFeeId(inv.id);
    try {
      const res = await fetch(`/api/v1/invoices/${encodeURIComponent(inv.id)}/late-fee/waive`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        throw new Error(data.message || 'Could not waive late fee.');
      }
      if (onRefreshInvoices) await onRefreshInvoices();
    } catch (err) {
      setExportError({
        message: err instanceof Error ? err.message : 'Could not waive late fee.',
      });
    } finally {
      setWaivingLateFeeId(null);
    }
  };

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

  const needsDualApproval = (inv: Invoice): boolean => {
    const da = planInfo.dualApproval;
    if (!da?.enabled) return false;
    if (inv.voidedAt || inv.status === 'Cancelled' || inv.status === 'Paid') return false;
    const docType = inv.documentType ?? 'invoice';
    if (docType === 'quote' || docType === 'estimate') return false;
    if (getInvoiceApproval(inv)) return false;
    if ((inv.grandTotal || 0) <= 0) return false;
    const cur = getInvoiceCurrency(inv, businessProfile);
    const invCur = cur.code.trim().toUpperCase();
    const thresholdCur = (da.currencyCode || businessProfile.defaultCurrency || 'USD')
      .trim()
      .toUpperCase();
    if (invCur !== thresholdCur) return true;
    const sourceQuoteGrandTotalMu = (
      inv.progressDraw as (typeof inv.progressDraw & { sourceQuoteGrandTotalMu?: number }) | undefined
    )?.sourceQuoteGrandTotalMu;
    const effectiveGrandTotalMu =
      typeof sourceQuoteGrandTotalMu === 'number' && Number.isFinite(sourceQuoteGrandTotalMu)
        ? Math.max(toMinorUnits(inv.grandTotal || 0, invCur), Math.round(sourceQuoteGrandTotalMu))
        : toMinorUnits(inv.grandTotal || 0, invCur);
    return effectiveGrandTotalMu >= da.thresholdMu;
  };

  useEffect(() => {
    if (!openMenuInvoiceId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const trigger = menuTriggerRefs.current.get(openMenuInvoiceId);
        setOpenMenuInvoiceId(null);
        trigger?.focus({ preventScroll: true });
      }
    };
    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-row-menu]')) {
        setOpenMenuInvoiceId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onClick);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onClick);
    };
  }, [openMenuInvoiceId]);

  const canApproveRecord = (inv: Invoice) =>
    canApproveInvoices &&
    (planInfo.dualApproval?.enabled === true || planInfo.role === 'approver') &&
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
  const todayIso = localToday();

  const clientOptions = useMemo(() => {
    const names = new Set<string>();
    for (const inv of invoices) {
      const n = inv.clientName?.trim();
      if (n) names.add(n);
    }
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [invoices]);

  const effectiveDateBounds = useMemo(() => {
    if (dateFilterMode === 'tax_year') {
      const b = getTaxYearBounds(filterTaxYear, filterRegime);
      return { from: b.startDate, to: b.endDate };
    }
    if (dateFilterMode === 'custom') {
      return {
        from: filterDateFrom.trim() || null,
        to: filterDateTo.trim() || null,
      };
    }
    return { from: null, to: null };
  }, [dateFilterMode, filterTaxYear, filterRegime, filterDateFrom, filterDateTo]);

  const filteredInvoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return invoices.filter((inv) => {
      const matchQuery =
        !q ||
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.clientName.toLowerCase().includes(q) ||
        (inv.clientCompany || '').toLowerCase().includes(q) ||
        (inv.clientEmail || '').toLowerCase().includes(q) ||
        (inv.clientTaxId || '').toLowerCase().includes(q) ||
        (inv.projectTitle || '').toLowerCase().includes(q) ||
        (inv.poNumber || '').toLowerCase().includes(q) ||
        (inv.lineItems || []).some((li) =>
          (li.description || '').toLowerCase().includes(q)
        );

      const matchStatus = statusFilter === 'All' || inv.status === statusFilter;
      const matchClient =
        clientFilter === 'All' || (inv.clientName?.trim() || '') === clientFilter;
      const invDocType: DocumentType = inv.documentType || 'invoice';
      const matchDocType = docTypeFilter === 'all' || invDocType === docTypeFilter;

      let matchDate = true;
      if (effectiveDateBounds.from && (!inv.date || inv.date < effectiveDateBounds.from)) {
        matchDate = false;
      }
      if (effectiveDateBounds.to && (!inv.date || inv.date > effectiveDateBounds.to)) {
        matchDate = false;
      }

      return matchQuery && matchStatus && matchClient && matchDocType && matchDate;
    });
  }, [
    invoices,
    searchQuery,
    statusFilter,
    clientFilter,
    docTypeFilter,
    effectiveDateBounds,
  ]);

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const visibleSelectedIds = useMemo(
    () => filteredInvoices.filter((i) => selectedIdSet.has(i.id)).map((i) => i.id),
    [filteredInvoices, selectedIdSet]
  );
  const allVisibleSelected =
    filteredInvoices.length > 0 && visibleSelectedIds.length === filteredInvoices.length;

  const toggleSelectInvoice = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      const visibleSet = new Set(filteredInvoices.map((i) => i.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      setSelectedIds((prev) => [
        ...new Set([...prev, ...filteredInvoices.map((i) => i.id)]),
      ]);
    }
  };

  const computeSnoozeDatePlus7 = (): string => {
    const dt = new Date();
    dt.setDate(dt.getDate() + 7);
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  };

  const handleToggleSnoozeInvoice = async (inv: Invoice) => {
    if (mode !== 'cloud' || !UUID_RE.test(inv.id) || snoozingId) return;
    setSnoozingId(inv.id);
    setExportError(null);
    const isCurrentlySnoozed = Boolean(
      inv.reminderSnoozedUntil && inv.reminderSnoozedUntil >= todayIso
    );
    const nextDate = isCurrentlySnoozed ? null : computeSnoozeDatePlus7();
    try {
      const res = await fetch(`/api/v1/invoices/${encodeURIComponent(inv.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ reminderSnoozedUntil: nextDate }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        throw new Error(data.message || 'Could not update reminder snooze.');
      }
      setCsvNotice(
        nextDate
          ? `Paused automated reminders for #${inv.invoiceNumber} until ${nextDate}.`
          : `Resumed automated reminders for #${inv.invoiceNumber}.`
      );
      await onRefreshInvoices?.();
    } catch (err) {
      setExportError({
        message: err instanceof Error ? err.message : 'Could not update reminder snooze.',
      });
    } finally {
      setSnoozingId(null);
    }
  };

  const handleBatchAction = async (
    action: 'mark_paid' | 'send' | 'export_zip' | 'snooze_reminders'
  ) => {
    if (mode !== 'cloud' || visibleSelectedIds.length === 0 || batchBusy) return;
    const validIds = visibleSelectedIds.filter((id) => UUID_RE.test(id));
    if (validIds.length === 0) return;

    setBatchBusy(action);
    setExportError(null);
    setCsvNotice(null);
    try {
      const payload: Record<string, unknown> = {
        action,
        invoiceIds: validIds,
      };
      if (action === 'snooze_reminders') {
        payload.snoozeUntil = computeSnoozeDatePlus7();
      }
      const res = await fetch('/api/v1/invoices/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });

      if (action === 'export_zip') {
        if (!res.ok) {
          const errData = (await res.json().catch(() => ({}))) as { message?: string };
          throw new Error(errData.message || 'Could not build batch ZIP.');
        }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `egretbill-batch-${validIds.length}-invoices.zip`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        setCsvNotice(`Downloaded ZIP archive with ${validIds.length} selected invoices.`);
        return;
      }

      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
        succeeded?: string[];
        skipped?: Array<{ id: string; reason: string }>;
        failed?: Array<{ id: string; reason: string }>;
      };
      if (!res.ok) {
        throw new Error(data.message || 'Batch action failed.');
      }

      const okCount = data.succeeded?.length ?? 0;
      const skipCount = data.skipped?.length ?? 0;
      const failCount = data.failed?.length ?? 0;
      const actionLabel =
        action === 'mark_paid'
          ? 'marked paid'
          : action === 'send'
            ? 'sent by email'
            : 'snoozed for 7 days';
      const summaryText = `Batch complete: ${okCount} ${actionLabel}${skipCount ? ` · ${skipCount} skipped` : ''}${failCount ? ` · ${failCount} failed` : ''}.`;

      const formatReason = (reason: string) => {
        switch (reason) {
          case 'dual_approval_required':
            return 'requires dual approval';
          case 'daily_send_limit':
            return 'daily email limit reached';
          case 'missing_client_email':
            return 'missing client email';
          case 'voided_or_cancelled':
            return 'voided or cancelled';
          case 'email_unverified':
            return 'Reply-To email unverified';
          case 'sending_paused':
            return 'email sending paused';
          case 'not_found':
            return 'not found';
          default:
            return reason.replace(/_/g, ' ');
        }
      };
      const invNumById = new Map(invoices.map((i) => [i.id, i.invoiceNumber]));
      const issueDetails = [
        ...(data.failed ?? []).map((item) => {
          const label = invNumById.get(item.id) || item.id.slice(0, 8);
          return `#${label}: ${formatReason(item.reason)}`;
        }),
        ...(data.skipped ?? []).map((item) => {
          const label = invNumById.get(item.id) || item.id.slice(0, 8);
          return `#${label}: ${formatReason(item.reason)} (skipped)`;
        }),
      ];

      if (okCount > 0) {
        setCsvNotice(summaryText);
        if (issueDetails.length > 0) {
          setExportError({
            message: `${issueDetails.slice(0, 4).join('; ')}${issueDetails.length > 4 ? ` (+${issueDetails.length - 4} more)` : ''}.`,
          });
        }
      } else {
        setExportError({
          message: issueDetails.length > 0
            ? `${summaryText} ${issueDetails.slice(0, 4).join('; ')}${issueDetails.length > 4 ? ` (+${issueDetails.length - 4} more)` : ''}.`
            : summaryText,
        });
      }

      const succeededSet = new Set(data.succeeded ?? []);
      setSelectedIds((prev) => prev.filter((id) => !succeededSet.has(id)));
      await onRefreshInvoices?.();
    } catch (err) {
      setExportError({
        message: err instanceof Error ? err.message : 'Batch action failed.',
      });
    } finally {
      setBatchBusy(null);
    }
  };

  const hasGranularFilter =
    clientFilter !== 'All' || docTypeFilter !== 'all' || dateFilterMode !== 'all';
  const isFilteredView =
    statusFilter !== 'All' || searchQuery.trim().length > 0 || hasGranularFilter;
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
        return 'bg-[#EBF9E1] text-[#1A6E35] border-[#B7E999]';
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
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex items-center gap-3.5">
        <div className="w-11 h-11 bg-slate-100 text-slate-900 rounded-xl border border-slate-200 flex items-center justify-center shrink-0">
          <Receipt className="w-5 h-5" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
              Saved Invoices
            </h1>
            <span className="px-2 py-0.5 text-[11px] font-mono tabular-nums font-semibold rounded-full bg-slate-100 text-slate-700 border border-slate-200">
              {invoices.length}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Track payment status, download PDFs, export spreadsheets, and send client reminders.
          </p>
        </div>
      </div>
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
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col 2xl:flex-row 2xl:items-center justify-between gap-3.5">
        {/* Status Filter Pills with Live Counts */}
        <div className="flex flex-wrap items-center gap-1.5 min-w-0 text-xs">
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
        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 shrink-0 w-full 2xl:w-auto">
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
              placeholder="Search #, client, PO, or line items..."
              aria-label="Search invoices by number, client, project, PO, or line item description"
              className="pl-9 pr-4 py-2 text-xs rounded-lg border border-slate-200 bg-slate-50 text-slate-900 placeholder:text-[#5A6C61] w-full sm:w-56 xl:w-64 focus:outline-none focus:border-slate-900 focus-visible:ring-2 focus-visible:ring-[#112A1F]/30 focus:bg-white transition-colors"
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

      {/* Granular Filters Bar (Client, Document Type, Date / Tax-Year) */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-wrap items-center gap-2.5 text-xs">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 uppercase tracking-wider mr-1">
          <Filter className="w-3.5 h-3.5" aria-hidden="true" />
          Filters
        </span>

        <select
          value={clientFilter}
          onChange={(e) => setClientFilter(e.target.value)}
          aria-label="Filter by client"
          className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:bg-white focus:border-slate-900 focus:outline-none"
        >
          <option value="All">All Clients</option>
          {clientOptions.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>

        <select
          value={docTypeFilter}
          onChange={(e) => setDocTypeFilter(e.target.value as 'all' | DocumentType)}
          aria-label="Filter by document type"
          className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:bg-white focus:border-slate-900 focus:outline-none"
        >
          <option value="all">All Types</option>
          <option value="invoice">Invoices</option>
          <option value="estimate">Estimates</option>
          <option value="quote">Quotes</option>
          <option value="receipt">Receipts</option>
        </select>

        <select
          value={dateFilterMode}
          onChange={(e) =>
            setDateFilterMode(e.target.value as 'all' | 'tax_year' | 'custom')
          }
          aria-label="Filter by date range"
          className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:bg-white focus:border-slate-900 focus:outline-none"
        >
          <option value="all">All Dates</option>
          <option value="tax_year">Tax Year</option>
          <option value="custom">Custom Range</option>
        </select>

        {dateFilterMode === 'tax_year' && (
          <>
            <select
              value={filterRegime}
              onChange={(e) => {
                const next = e.target.value as TaxYearRegime;
                setFilterRegime(next);
                const n = new Date();
                const y = n.getFullYear();
                const m = n.getMonth() + 1;
                const d = n.getDate();
                if (next === 'uk') setFilterTaxYear(m > 4 || (m === 4 && d >= 6) ? y : y - 1);
                else if (next === 'au') setFilterTaxYear(m >= 7 ? y : y - 1);
                else if (next === 'nz') setFilterTaxYear(m >= 4 ? y : y - 1);
                else setFilterTaxYear(y);
              }}
              aria-label="Tax year calendar"
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
            >
              {TAX_YEAR_REGIMES.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.regions} ({r.shortLabel})
                </option>
              ))}
            </select>
            <select
              value={filterTaxYear}
              onChange={(e) => setFilterTaxYear(Number(e.target.value))}
              aria-label="Tax year"
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
            >
              {listTaxYears(Math.max(new Date().getFullYear(), new Date().getUTCFullYear()), 5).map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </>
        )}

        {dateFilterMode === 'custom' && (
          <div className="inline-flex items-center gap-1.5">
            <input
              type="date"
              value={filterDateFrom}
              onChange={(e) => setFilterDateFrom(e.target.value)}
              aria-label="From date"
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
            />
            <span className="text-slate-400">to</span>
            <input
              type="date"
              value={filterDateTo}
              onChange={(e) => setFilterDateTo(e.target.value)}
              aria-label="To date"
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
            />
          </div>
        )}

        {isFilteredView && (
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setStatusFilter('All');
              setClientFilter('All');
              setDocTypeFilter('all');
              setDateFilterMode('all');
              setFilterDateFrom('');
              setFilterDateTo('');
            }}
            className="ml-auto inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900 px-2 py-1 rounded-md hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-3 h-3" aria-hidden="true" />
            <span>Reset</span>
          </button>
        )}
      </div>

      {/* Multi-Select Batch Action Bar */}
      {visibleSelectedIds.length > 0 && (
        <div
          role="region"
          aria-label="Batch invoice actions"
          className="bg-slate-900 text-white rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-sm text-xs"
        >
          <div className="flex items-center gap-2.5">
            <span className="font-bold">
              {visibleSelectedIds.length} selected
            </span>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-slate-300 hover:text-white underline cursor-pointer"
            >
              Clear
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {mode === 'cloud' && canManagePayments && (
              <button
                type="button"
                disabled={batchBusy !== null}
                onClick={() => void handleBatchAction('mark_paid')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition-colors disabled:opacity-50 cursor-pointer"
              >
                {batchBusy === 'mark_paid' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCircle className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>Mark Paid</span>
              </button>
            )}

            {mode === 'cloud' && !isReadOnlyViewer && (
              <>
                <button
                  type="button"
                  disabled={batchBusy !== null}
                  onClick={() => void handleBatchAction('send')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {batchBusy === 'send' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>Send Email</span>
                </button>

                <button
                  type="button"
                  disabled={batchBusy !== null}
                  onClick={() => void handleBatchAction('snooze_reminders')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {batchBusy === 'snooze_reminders' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <BellOff className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>Snooze 7d</span>
                </button>
              </>
            )}

            {mode === 'cloud' && (
              <button
                type="button"
                disabled={batchBusy !== null}
                onClick={() => void handleBatchAction('export_zip')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-slate-900 hover:bg-slate-100 font-semibold transition-colors disabled:opacity-50 cursor-pointer"
              >
                {batchBusy === 'export_zip' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>Export ZIP</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                const chosen = filteredInvoices.filter((i) => selectedIdSet.has(i.id));
                if (chosen.length === 0) return;
                const { filename, rowCount } = downloadInvoicesCsv(chosen, businessProfile);
                setCsvNotice(`Exported ${rowCount} selected invoices to ${filename}.`);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white font-semibold transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>
      )}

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
                    <th className="py-3 pl-4 pr-2 w-8">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={toggleSelectAllVisible}
                        aria-label="Select all visible invoices"
                        className="rounded border-slate-300 text-slate-900 focus:ring-slate-900 cursor-pointer"
                      />
                    </th>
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
                    <tr
                      key={inv.id}
                      className={`hover:bg-slate-50/90 transition-colors group ${
                        selectedIdSet.has(inv.id) ? 'bg-emerald-50/40' : ''
                      }`}
                    >
                      <td className="py-3.5 pl-4 pr-2 w-8">
                        <input
                          type="checkbox"
                          checked={selectedIdSet.has(inv.id)}
                          onChange={() => toggleSelectInvoice(inv.id)}
                          aria-label={`Select invoice ${inv.invoiceNumber}`}
                          className="rounded border-slate-300 text-slate-900 focus:ring-slate-900 cursor-pointer"
                        />
                      </td>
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
                        {inv.progressDraw && (
                          <span className="inline-flex items-center mt-1 px-1.5 py-0.5 text-[10px] font-mono font-bold rounded bg-[#EFF5F0] border border-[#D4DFD7] text-[#112A1F]">
                            Draw #{inv.progressDraw.drawIndex} (
                            {(inv.progressDraw.percentBps / 100)
                              .toFixed(2)
                              .replace(/\.00$/, '')
                              .replace(/(\.\d)0$/, '$1')}
                            %)
                          </span>
                        )}
                        {Boolean(inv.isChangeOrder) && (
                          <span className="inline-flex items-center mt-1 px-1.5 py-0.5 text-[10px] font-mono font-bold rounded bg-[#EBF9E1] border border-[#B7E999] text-[#1A6E35]">
                            Change Order
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 max-w-[240px]">
                        <p
                          className={`truncate ${
                            inv.clientName
                              ? 'font-semibold text-slate-900'
                              : 'italic text-slate-500'
                          }`}
                        >
                          {inv.clientName || 'No client added'}
                        </p>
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
                            if (approval) {
                              return (
                                <span
                                  title={`Approved by ${approval.approvedBy} on ${formatSafeDate(approval.approvedAt, approval.approvedAt)}`}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-full"
                                >
                                  <ShieldCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
                                  <span>Approved</span>
                                </span>
                              );
                            }
                            if (needsDualApproval(inv)) {
                              return (
                                <span
                                  title="This invoice meets your workspace Dual Approval threshold and needs a teammate's approval before sending."
                                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold bg-amber-50 text-amber-900 border border-amber-200 rounded-full"
                                >
                                  <AlertCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
                                  <span>Needs Approval</span>
                                </span>
                              );
                            }
                            return null;
                          })()}
                          {inv.reminderSnoozedUntil && inv.reminderSnoozedUntil >= todayIso && (
                            <span
                              title={`Automated reminders paused until ${inv.reminderSnoozedUntil}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 rounded-full"
                            >
                              <BellOff className="w-3 h-3 shrink-0" aria-hidden="true" />
                              <span>Snoozed</span>
                            </span>
                          )}
                          {inv.lateFeeAppliedAt && !inv.lateFeeWaivedAt && (
                            <span
                              title="Automatic late fee applied"
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold bg-amber-50 text-amber-900 border border-amber-200 rounded-full"
                            >
                              <span>Late fee</span>
                            </span>
                          )}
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
                        <div className="flex items-center justify-end gap-1 opacity-90 group-hover:opacity-100 transition-opacity">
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

                          {canAddChangeOrder(inv) && (
                            <button
                              type="button"
                              onClick={(e) => {
                                returnFocusElRef.current = e.currentTarget;
                                setChangeOrderTarget(inv);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#112A1F] bg-[#EFF5F0] hover:bg-[#DCE9DF] border border-[#D4DFD7] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                              title="Add Change Order without altering original quote or prior draws"
                              aria-label={`Add Change Order for ${inv.invoiceNumber}`}
                            >
                              <FilePlus2 className="w-3 h-3 text-[#1A6E35] shrink-0" aria-hidden="true" />
                              <span>Add Change Order</span>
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
                            <div className="relative" data-row-menu>
                              <button
                                ref={(el) => {
                                  if (el) menuTriggerRefs.current.set(inv.id, el);
                                  else menuTriggerRefs.current.delete(inv.id);
                                }}
                                type="button"
                                aria-haspopup="menu"
                                aria-expanded={openMenuInvoiceId === inv.id}
                                aria-label={`More actions for ${inv.invoiceNumber}`}
                                onClick={() =>
                                  setOpenMenuInvoiceId((cur) => (cur === inv.id ? null : inv.id))
                                }
                                className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                              >
                                <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
                              </button>

                              {openMenuInvoiceId === inv.id && (
                                <div
                                  role="menu"
                                  className="absolute right-0 mt-1 w-48 bg-white border border-slate-200 rounded-xl shadow-xl z-40 py-1 text-left text-xs"
                                >
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      setOpenMenuInvoiceId(null);
                                      void handleDuplicate(inv);
                                    }}
                                    className="w-full px-3 py-2 flex items-center gap-2 text-slate-700 hover:bg-slate-50 cursor-pointer"
                                  >
                                    <Copy className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                                    <span>Duplicate</span>
                                  </button>

                                  {canMarkPaid && inv.status !== 'Paid' && (
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setOpenMenuInvoiceId(null);
                                        void handleSafeMarkAsPaid(inv.id);
                                      }}
                                      className="w-full px-3 py-2 flex items-center gap-2 text-emerald-800 hover:bg-emerald-50 cursor-pointer"
                                    >
                                      <CheckCircle className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                                      <span>Mark as Paid</span>
                                    </button>
                                  )}

                                  {canConvert &&
                                    UUID_RE.test(inv.id) &&
                                    (inv.documentType === 'quote' || inv.documentType === 'estimate') &&
                                    inv.status !== 'Cancelled' &&
                                    !inv.voidedAt && (
                                      <>
                                        <button
                                          type="button"
                                          role="menuitem"
                                          onClick={() => {
                                            returnFocusElRef.current =
                                              menuTriggerRefs.current.get(inv.id) ?? null;
                                            setOpenMenuInvoiceId(null);
                                            setDrawQuoteInvoice(inv);
                                          }}
                                          className="w-full px-3 py-2 flex items-center gap-2 text-[#112A1F] hover:bg-[#EFF5F0] cursor-pointer"
                                        >
                                          <Receipt className="w-3.5 h-3.5 text-[#1A6E35]" aria-hidden="true" />
                                          <span>Progress Draw</span>
                                        </button>
                                        <button
                                          type="button"
                                          role="menuitem"
                                          disabled={convertingId === inv.id}
                                          onClick={() => {
                                            setOpenMenuInvoiceId(null);
                                            void handleConvertToInvoice(inv);
                                          }}
                                          className="w-full px-3 py-2 flex items-center gap-2 text-sky-800 hover:bg-sky-50 cursor-pointer disabled:opacity-50"
                                        >
                                          <ArrowRightLeft className="w-3.5 h-3.5 text-sky-700" aria-hidden="true" />
                                          <span>Convert to Invoice</span>
                                        </button>
                                      </>
                                    )}

                                  {canScheduleRecurring &&
                                    UUID_RE.test(inv.id) &&
                                    inv.documentType !== 'quote' &&
                                    inv.documentType !== 'estimate' &&
                                    inv.status !== 'Cancelled' &&
                                    !inv.voidedAt && (
                                      <button
                                        type="button"
                                        role="menuitem"
                                        onClick={() => {
                                          returnFocusElRef.current =
                                            menuTriggerRefs.current.get(inv.id) ?? null;
                                          setOpenMenuInvoiceId(null);
                                          setRecurringInvoiceId(inv.id);
                                        }}
                                        className="w-full px-3 py-2 flex items-center gap-2 text-slate-700 hover:bg-slate-50 cursor-pointer"
                                      >
                                        <CalendarClock className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                                        <span>Make Recurring</span>
                                      </button>
                                    )}

                                  {mode === 'cloud' &&
                                    UUID_RE.test(inv.id) &&
                                    inv.status !== 'Paid' &&
                                    inv.status !== 'Cancelled' &&
                                    !inv.voidedAt && (
                                      <button
                                        type="button"
                                        role="menuitem"
                                        disabled={snoozingId === inv.id}
                                        onClick={() => {
                                          setOpenMenuInvoiceId(null);
                                          void handleToggleSnoozeInvoice(inv);
                                        }}
                                        className="w-full px-3 py-2 flex items-center gap-2 text-slate-700 hover:bg-amber-50 cursor-pointer disabled:opacity-50"
                                      >
                                        <BellOff className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
                                        <span>
                                          {inv.reminderSnoozedUntil && inv.reminderSnoozedUntil >= todayIso
                                            ? 'Resume Reminders'
                                            : 'Snooze Reminders (7d)'}
                                        </span>
                                      </button>
                                    )}

                                  {canManagePayments &&
                                    UUID_RE.test(inv.id) &&
                                    inv.lateFeeAppliedAt &&
                                    !inv.lateFeeWaivedAt &&
                                    !inv.voidedAt && (
                                      <button
                                        type="button"
                                        role="menuitem"
                                        disabled={waivingLateFeeId === inv.id}
                                        onClick={() => {
                                          setOpenMenuInvoiceId(null);
                                          void handleWaiveLateFee(inv);
                                        }}
                                        className="w-full px-3 py-2 flex items-center gap-2 text-amber-900 hover:bg-amber-50 cursor-pointer disabled:opacity-50"
                                      >
                                        <ShieldCheck className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
                                        <span>Waive Late Fee</span>
                                      </button>
                                    )}

                                  {canDeleteRecord(inv) && (
                                    <>
                                      <div className="my-1 border-t border-slate-100" />
                                      <button
                                        type="button"
                                        role="menuitem"
                                        onClick={() => {
                                          returnFocusElRef.current =
                                            menuTriggerRefs.current.get(inv.id) ?? null;
                                          setOpenMenuInvoiceId(null);
                                          setDeleteConfirmId(inv.id);
                                        }}
                                        className="w-full px-3 py-2 flex items-center gap-2 text-rose-700 hover:bg-rose-50 cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5 text-rose-600" aria-hidden="true" />
                                        <span>Delete</span>
                                      </button>
                                    </>
                                  )}
                                </div>
                              )}
                            </div>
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
            <label className="inline-flex items-center gap-2 px-1 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={toggleSelectAllVisible}
                aria-label="Select all visible invoices"
                className="rounded border-slate-300 text-slate-900 focus:ring-slate-900 cursor-pointer"
              />
              <span>Select all ({filteredInvoices.length})</span>
            </label>
            {filteredInvoices.map((inv) => (
              <div
                key={inv.id}
                className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <input
                        type="checkbox"
                        checked={selectedIdSet.has(inv.id)}
                        onChange={() => toggleSelectInvoice(inv.id)}
                        aria-label={`Select invoice ${inv.invoiceNumber}`}
                        className="rounded border-slate-300 text-slate-900 focus:ring-slate-900 cursor-pointer"
                      />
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
                      {inv.reminderSnoozedUntil && inv.reminderSnoozedUntil >= todayIso && (
                        <span
                          title={`Automated reminders paused until ${inv.reminderSnoozedUntil}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 rounded-full"
                        >
                          <BellOff className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span>Snoozed</span>
                        </span>
                      )}
                      {inv.progressDraw && (
                        <span className="px-1.5 py-0.5 text-[10px] font-mono font-bold rounded bg-[#EFF5F0] border border-[#D4DFD7] text-[#112A1F]">
                          Draw #{inv.progressDraw.drawIndex} (
                          {(inv.progressDraw.percentBps / 100)
                            .toFixed(2)
                            .replace(/\.00$/, '')
                            .replace(/(\.\d)0$/, '$1')}
                          %)
                        </span>
                      )}
                      {Boolean(inv.isChangeOrder) && (
                        <span className="px-1.5 py-0.5 text-[10px] font-mono font-bold rounded bg-[#EBF9E1] border border-[#B7E999] text-[#1A6E35]">
                          Change Order
                        </span>
                      )}
                      {(() => {
                        const approval = getInvoiceApproval(inv);
                        if (approval) {
                          return (
                            <span
                              title={`Approved by ${approval.approvedBy}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-full"
                            >
                              <ShieldCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
                              <span>Approved</span>
                            </span>
                          );
                        }
                        if (needsDualApproval(inv)) {
                          return (
                            <span
                              title="This invoice meets your workspace Dual Approval threshold and needs a teammate's approval before sending."
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold bg-amber-50 text-amber-900 border border-amber-200 rounded-full"
                            >
                              <AlertCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
                              <span>Needs Approval</span>
                            </span>
                          );
                        }
                        return null;
                      })()}
                    </div>
                    <p
                      className={`text-xs mt-1 truncate ${
                        inv.clientName
                          ? 'font-semibold text-slate-800'
                          : 'italic text-slate-500'
                      }`}
                    >
                      {inv.clientName || 'No client added'}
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
                    {canAddChangeOrder(inv) && (
                      <button
                        type="button"
                        onClick={(e) => {
                          returnFocusElRef.current = e.currentTarget;
                          setChangeOrderTarget(inv);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#112A1F] bg-[#EFF5F0] border border-[#D4DFD7] hover:bg-[#DCE9DF] rounded-lg cursor-pointer"
                        aria-label={`Add Change Order for ${inv.invoiceNumber}`}
                      >
                        <FilePlus2 className="w-3.5 h-3.5 text-[#1A6E35]" aria-hidden="true" />
                        <span>Add Change Order</span>
                      </button>
                    )}
                    {canManagePayments &&
                      UUID_RE.test(inv.id) &&
                      inv.lateFeeAppliedAt &&
                      !inv.lateFeeWaivedAt &&
                      !inv.voidedAt && (
                        <button
                          type="button"
                          disabled={waivingLateFeeId === inv.id}
                          onClick={() => void handleWaiveLateFee(inv)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-lg cursor-pointer disabled:opacity-50"
                        >
                          <span>
                            {waivingLateFeeId === inv.id ? 'Waiving...' : 'Waive Late Fee'}
                          </span>
                        </button>
                      )}
                    {canConvert &&
                      UUID_RE.test(inv.id) &&
                      (inv.documentType === 'quote' || inv.documentType === 'estimate') &&
                      inv.status !== 'Cancelled' &&
                      !inv.voidedAt && (
                        <>
                          <button
                            type="button"
                            onClick={() => setDrawQuoteInvoice(inv)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#112A1F] bg-[#EFF5F0] border border-[#D4DFD7] hover:bg-[#DCE9DF] rounded-lg cursor-pointer"
                          >
                            <span>Progress Draw</span>
                          </button>
                          <button
                            type="button"
                            disabled={convertingId === inv.id}
                            onClick={() => void handleConvertToInvoice(inv)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-sky-900 bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded-lg cursor-pointer disabled:opacity-50"
                          >
                            <ArrowRightLeft className="w-3.5 h-3.5" />
                            <span>Convert to Invoice</span>
                          </button>
                        </>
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
                      {mode === 'cloud' && UUID_RE.test(inv.id) && inv.status !== 'Paid' && (
                        <button
                          type="button"
                          onClick={() => void handleToggleSnoozeInvoice(inv)}
                          className={`p-2 rounded-lg cursor-pointer ${
                            inv.reminderSnoozedUntil && inv.reminderSnoozedUntil >= todayIso
                              ? 'text-amber-800 bg-amber-50 hover:bg-amber-100'
                              : 'text-slate-500 hover:text-amber-800 hover:bg-amber-50'
                          }`}
                          title={
                            inv.reminderSnoozedUntil && inv.reminderSnoozedUntil >= todayIso
                              ? `Reminders snoozed until ${inv.reminderSnoozedUntil} (click to resume)`
                              : 'Snooze reminders for 7 days (e.g. pending ACH/bank transfer)'
                          }
                          aria-label={`Snooze reminders for ${inv.invoiceNumber}`}
                        >
                          <BellOff className="w-4 h-4" />
                        </button>
                      )}
                      {canMarkPaid && inv.status !== 'Paid' && (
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
                      {canDeleteRecord(inv) && (
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmId(inv.id)}
                          className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                          title="Delete Invoice"
                          aria-label={`Delete ${inv.invoiceNumber}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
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
          ref={deleteDialogRef}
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

      {drawQuoteInvoice && (
        <ProgressDrawModal
          open={Boolean(drawQuoteInvoice)}
          onClose={() => setDrawQuoteInvoice(null)}
          sourceQuote={drawQuoteInvoice}
          onCreated={(created) => {
            setDrawQuoteInvoice(null);
            setCsvNotice(`Created progress draw invoice ${created.invoiceNumber}.`);
            void onRefreshInvoices?.();
            onOpenInvoice(created);
          }}
        />
      )}

      {changeOrderTarget && (
        <ChangeOrderModal
          open={Boolean(changeOrderTarget)}
          onClose={() => setChangeOrderTarget(null)}
          sourceDoc={changeOrderTarget}
          onApproved={(createdInvoice) => {
            setChangeOrderTarget(null);
            setCsvNotice(`Created change order draft invoice ${createdInvoice.invoiceNumber}.`);
            void onRefreshInvoices?.();
            onOpenInvoice(createdInvoice);
          }}
        />
      )}

      {mode === 'guest' && turnstile.widget}
    </div>
  );
}
