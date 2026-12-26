'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Archive,
  ArrowRight,
  Bell,
  CalendarClock,
  CheckCircle2,
  Circle,
  ExternalLink,
  FileText,
  Loader2,
  Pause,
  Play,
  Receipt,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { computeLargestRemainderPercentages } from '../lib/arPipeline';
import { formatCurrency } from '../lib/calculations';
import {
  TAX_YEAR_REGIMES,
  listTaxYears,
  type TaxYearRegime,
} from '../lib/taxYear';

export interface AgingBucketStats {
  count: number;
  amountMu: number;
  amount: number;
}

export interface PipelineStageStats {
  count: number;
  amountMu: number;
  amount: number;
}

export interface OpenInvoiceRow {
  id: string;
  invoiceNumber: string;
  clientName: string;
  status: string;
  documentType: string;
  dueDate: string;
  lastViewedAt: string | null;
  grandTotal: number;
  balanceDue: number;
  agingBucket: 'current' | '1-30' | '31-60' | '61-90' | '90+';
  publicToken: string;
}

export interface SignedEstimateRow {
  id: string;
  invoiceNumber: string;
  clientName: string;
  grandTotal: number;
  approvedAt: string;
  approvedBy: string | null;
}

export interface MonthlySettledPoint {
  monthKey: string;
  label: string;
  amountMu: number;
  amount: number;
}

export interface AgingCurrencySummary {
  currencyCode: string;
  currencySymbol?: string;
  buckets: {
    current: AgingBucketStats;
    '1-30': AgingBucketStats;
    '31-60': AgingBucketStats;
    '61-90': AgingBucketStats;
    '90+': AgingBucketStats;
  };
  totalOutstandingMu?: number;
  totalOutstanding: number;
  openInvoicesCount: number;
  overdueCount: number;
  paidLast30DaysMu?: number;
  paidLast30Days: number;
  pipeline?: {
    drafting: PipelineStageStats;
    sent: PipelineStageStats;
    viewed: PipelineStageStats;
    settledLast6m: PipelineStageStats;
  };
  feeSavingsLast6m?: number;
  openInvoices?: OpenInvoiceRow[];
  openInvoicesTotal?: number;
  signedEstimates?: SignedEstimateRow[];
  signedEstimatesTotal?: number;
  monthlySettled?: MonthlySettledPoint[];
}

export interface FtuProgress {
  dismissed?: boolean;
  hasBusinessProfile?: boolean;
  hasClient?: boolean;
  hasInvoice?: boolean;
  hasSentInvoice?: boolean;
  hasRecordedPayment?: boolean;
  reviewLinkUrl?: string | null;
}

export interface ArAgingResponse {
  asOfDate?: string;
  byCurrency?: Record<string, AgingCurrencySummary>;
  ftu?: FtuProgress;
}

export interface RecurringScheduleItem {
  id: string;
  sourceInvoiceId: string;
  invoiceNumber: string;
  clientName: string;
  clientEmail: string;
  grandTotal: number;
  currencyCode: string;
  currencySymbol: string;
  frequency: 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly';
  nextRunDate: string;
  endDate?: string | null;
  maxRuns?: number | null;
  autoSend: boolean;
  active: boolean;
  lastRunAt: string | null;
  runCount: number;
}

interface TaxSummaryCurrencyItem {
  currencyCode: string;
  invoiceCount: number;
  paidCount: number;
  unpaidCount: number;
  grossSales: number;
  netSubtotal: number;
  taxableSales: number;
  exemptSales: number;
  reverseChargeSales: number;
  primaryTaxCollected: number;
  secondaryTaxCollected: number;
  withholdingTaxTotal: number;
  netPayableTotal: number;
  collectedCash: number;
}

interface TaxSummaryResponse {
  period: {
    startDate: string | null;
    endDate: string | null;
    label: string;
  };
  byCurrency: Record<string, TaxSummaryCurrencyItem>;
  invoiceCount: number;
}

interface ReminderConfigResponse {
  config: {
    offsets: number[];
    subjectTemplate?: string;
    bodyTemplate?: string;
  };
  isCustom: boolean;
}

export const FTU_TASK_LIST = [
  {
    id: 'hasBusinessProfile',
    title: 'Complete your business profile',
    description: 'Add your business name, address, tax ID, and logo so invoices look ready to send.',
    href: '/builder?tab=settings',
    cta: 'Open Settings',
  },
  {
    id: 'hasInvoice',
    title: 'Save your first invoice',
    description: 'Create an invoice directly on paper and save it to your cloud workspace.',
    href: '/builder',
    cta: 'Create Invoice',
  },
  {
    id: 'hasSentOrPaid',
    title: 'Send an invoice or record a payment',
    description: 'Share a hosted invoice link, send by email, or log a manual payment to track AR.',
    href: '/builder?tab=saved',
    cta: 'Manage Invoices',
  },
] as const;

type FtuTaskId = (typeof FTU_TASK_LIST)[number]['id'];
type StageFilter = 'all' | 'drafting' | 'sent' | 'viewed' | 'overdue';

function isFtuTaskDone(ftu: FtuProgress | undefined, id: FtuTaskId): boolean {
  if (!ftu) return false;
  if (id === 'hasSentOrPaid') {
    return Boolean(ftu.hasSentInvoice || ftu.hasRecordedPayment);
  }
  return Boolean(ftu[id]);
}

const FREQUENCY_LABELS: Record<RecurringScheduleItem['frequency'], string> = {
  weekly: 'Weekly',
  biweekly: 'Every 2 weeks',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  yearly: 'Yearly',
};

function normalizeCurrencyBuckets(data: ArAgingResponse | null): AgingCurrencySummary[] {
  if (!data?.byCurrency) return [];
  return Object.entries(data.byCurrency).map(([code, entry]) => ({
    ...entry,
    currencyCode: entry.currencyCode || code,
  }));
}

export function ArDashboardPanel() {
  const [aging, setAging] = useState<ArAgingResponse | null>(null);
  const [schedules, setSchedules] = useState<RecurringScheduleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [requiresAuth, setRequiresAuth] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedCurrency, setSelectedCurrency] = useState<string>('');
  const [stageFilter, setStageFilter] = useState<StageFilter>('all');
  const [busyScheduleId, setBusyScheduleId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [ftuDismissed, setFtuDismissed] = useState(false);
  const [dismissingFtu, setDismissingFtu] = useState(false);
  const [convertingEstimateId, setConvertingEstimateId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  // Tax-Year Summary state
  const currentYear = new Date().getFullYear();
  const [taxRegime, setTaxRegime] = useState<TaxYearRegime>('calendar');
  const [taxYear, setTaxYear] = useState<number>(currentYear);
  const [taxSummary, setTaxSummary] = useState<TaxSummaryResponse | null>(null);
  const [loadingTaxSummary, setLoadingTaxSummary] = useState(false);

  // Custom Reminder Config state
  const [reminderOffsetsText, setReminderOffsetsText] = useState('-3, 1, 7, 14');
  const [reminderSubject, setReminderSubject] = useState('');
  const [reminderBody, setReminderBody] = useState('');
  const [savingReminders, setSavingReminders] = useState(false);
  const [reminderNotice, setReminderNotice] = useState<string | null>(null);

  const loadTaxSummary = useCallback(async (year: number, regime: TaxYearRegime) => {
    setLoadingTaxSummary(true);
    try {
      const res = await fetch(
        `/api/v1/reports/tax-summary?taxYear=${year}&regime=${encodeURIComponent(regime)}`,
        { cache: 'no-store' }
      );
      if (res.ok) {
        const json = (await res.json()) as TaxSummaryResponse;
        setTaxSummary(json);
      }
    } finally {
      setLoadingTaxSummary(false);
    }
  }, []);

  const loadReminderConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/reminders/config', { cache: 'no-store' });
      if (res.ok) {
        const json = (await res.json()) as ReminderConfigResponse;
        if (json.config?.offsets?.length) {
          setReminderOffsetsText(json.config.offsets.join(', '));
        }
        setReminderSubject(json.config?.subjectTemplate ?? '');
        setReminderBody(json.config?.bodyTemplate ?? '');
      }
    } catch {
      // non-fatal
    }
  }, []);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    setRequiresAuth(false);
    try {
      const [agingRes, recRes] = await Promise.all([
        fetch('/api/v1/dashboard/ar-aging', { cache: 'no-store' }),
        fetch('/api/v1/recurring', { cache: 'no-store' }),
      ]);

      if (agingRes.status === 401 || recRes.status === 401) {
        setRequiresAuth(true);
        setLoading(false);
        return;
      }

      if (!agingRes.ok && !recRes.ok) {
        throw new Error('Could not load dashboard metrics right now.');
      }

      if (agingRes.ok) {
        const agingJson = (await agingRes.json()) as ArAgingResponse;
        setAging(agingJson);
        setFtuDismissed(Boolean(agingJson.ftu?.dismissed));
      } else {
        setAging(null);
      }

      if (recRes.ok) {
        const recJson = (await recRes.json()) as { schedules?: RecurringScheduleItem[] };
        setSchedules(Array.isArray(recJson.schedules) ? recJson.schedules : []);
      } else {
        setSchedules([]);
      }

      void loadTaxSummary(taxYear, taxRegime);
      void loadReminderConfig();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Money-in-Flight pipeline.');
    } finally {
      setLoading(false);
    }
  }, [loadReminderConfig, loadTaxSummary, taxRegime, taxYear]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [agingRes, recRes] = await Promise.all([
          fetch('/api/v1/dashboard/ar-aging', { cache: 'no-store' }),
          fetch('/api/v1/recurring', { cache: 'no-store' }),
        ]);
        if (!active) return;

        if (agingRes.status === 401 || recRes.status === 401) {
          setRequiresAuth(true);
          setLoading(false);
          return;
        }

        if (!agingRes.ok && !recRes.ok) {
          throw new Error('Could not load dashboard metrics right now.');
        }

        if (agingRes.ok) {
          const agingJson = (await agingRes.json()) as ArAgingResponse;
          if (!active) return;
          setAging(agingJson);
          setFtuDismissed(Boolean(agingJson.ftu?.dismissed));
        } else {
          setAging(null);
        }

        if (recRes.ok) {
          const recJson = (await recRes.json()) as { schedules?: RecurringScheduleItem[] };
          if (!active) return;
          setSchedules(Array.isArray(recJson.schedules) ? recJson.schedules : []);
        } else {
          setSchedules([]);
        }
        void loadReminderConfig();
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load Money-in-Flight pipeline.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadReminderConfig]);

  useEffect(() => {
    if (loading || requiresAuth) return;
    let active = true;
    (async () => {
      try {
        const res = await fetch(
          `/api/v1/reports/tax-summary?taxYear=${taxYear}&regime=${encodeURIComponent(taxRegime)}`,
          { cache: 'no-store' }
        );
        if (!active) return;
        if (res.ok) {
          const json = (await res.json()) as TaxSummaryResponse;
          if (active) setTaxSummary(json);
        }
      } catch {
        // non-fatal
      }
    })();
    return () => {
      active = false;
    };
  }, [loading, requiresAuth, taxRegime, taxYear]);

  const currencyRows = useMemo(() => normalizeCurrencyBuckets(aging), [aging]);
  const activeEntry = useMemo(() => {
    if (currencyRows.length === 0) return null;
    return currencyRows.find((c) => c.currencyCode === selectedCurrency) ?? currencyRows[0];
  }, [currencyRows, selectedCurrency]);

  const activeCode = activeEntry?.currencyCode || 'USD';
  const activeSym = activeEntry?.currencySymbol || activeCode;

  const agingBreakdown = useMemo(() => {
    if (!activeEntry) return null;
    const current = activeEntry.buckets?.current?.amount ?? 0;
    const d1_30 = activeEntry.buckets?.['1-30']?.amount ?? 0;
    const d31_60 = activeEntry.buckets?.['31-60']?.amount ?? 0;
    const d61_90 = activeEntry.buckets?.['61-90']?.amount ?? 0;
    const d90p = activeEntry.buckets?.['90+']?.amount ?? 0;
    const severe = d31_60 + d61_90 + d90p;
    const pcts = computeLargestRemainderPercentages([current, d1_30, severe]);
    return {
      total: activeEntry.totalOutstanding ?? 0,
      segments: [
        { key: 'current', label: 'Current', amount: current, pct: pcts[0], className: 'bg-[#112A1F]' },
        { key: '1-30', label: '1–30d Overdue', amount: d1_30, pct: pcts[1], className: 'bg-[#D97706]' },
        { key: '31+', label: '31–90+ Overdue', amount: severe, pct: pcts[2], className: 'aging-hatch-overdue' },
      ],
    };
  }, [activeEntry]);

  const filteredOpenInvoices = useMemo(() => {
    const rows = activeEntry?.openInvoices ?? [];
    if (stageFilter === 'all') return rows;
    if (stageFilter === 'drafting') return rows.filter((r) => r.status === 'Draft');
    if (stageFilter === 'viewed') return rows.filter((r) => r.status !== 'Draft' && Boolean(r.lastViewedAt || r.status === 'Viewed'));
    if (stageFilter === 'sent') return rows.filter((r) => r.status !== 'Draft' && !r.lastViewedAt && r.status !== 'Viewed');
    return rows.filter((r) => r.agingBucket !== 'current');
  }, [activeEntry, stageFilter]);

  const handleConvertEstimate = async (estimate: SignedEstimateRow) => {
    setConvertingEstimateId(estimate.id);
    setError(null);
    setActionNotice(null);
    try {
      const res = await fetch(`/api/v1/invoices/${estimate.id}/convert`, { method: 'POST' });
      const json = (await res.json().catch(() => ({}))) as { message?: string; invoice?: { invoiceNumber?: string } };
      if (!res.ok) {
        throw new Error(json.message || 'Could not convert estimate right now.');
      }
      setActionNotice(
        `Converted ${estimate.invoiceNumber} to invoice ${json.invoice?.invoiceNumber ?? ''}.`.trim()
      );
      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to convert estimate.');
    } finally {
      setConvertingEstimateId(null);
    }
  };

  const handleSaveReminderConfig = async (resetToDefault = false) => {
    setSavingReminders(true);
    setReminderNotice(null);
    setError(null);
    try {
      const parsedOffsets = reminderOffsetsText
        .split(/[,\s]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => Number.parseInt(s, 10))
        .filter((n) => Number.isFinite(n));

      if (!resetToDefault && parsedOffsets.length === 0) {
        throw new Error('Enter at least one day offset (e.g. -3, 1, 7, 14).');
      }

      const res = await fetch('/api/v1/reminders/config', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(
          resetToDefault
            ? { offsets: [-3, 1, 7, 14], resetToDefault: true }
            : {
                offsets: parsedOffsets,
                subjectTemplate: reminderSubject,
                bodyTemplate: reminderBody,
              }
        ),
      });
      const json = (await res.json().catch(() => ({}))) as ReminderConfigResponse & {
        message?: string;
      };
      if (!res.ok) {
        throw new Error(json.message || 'Could not update reminder settings.');
      }
      if (json.config?.offsets) {
        setReminderOffsetsText(json.config.offsets.join(', '));
      }
      setReminderSubject(json.config?.subjectTemplate ?? '');
      setReminderBody(json.config?.bodyTemplate ?? '');
      setReminderNotice(
        resetToDefault
          ? 'Reset automated reminders to default schedule (-3, +1, +7, +14 days).'
          : 'Saved custom automated reminder schedule.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save reminder settings.');
    } finally {
      setSavingReminders(false);
    }
  };

  const handleDismissFtu = async () => {
    setDismissingFtu(true);
    try {
      const res = await fetch('/api/v1/dashboard/ftu', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ dismissed: true }),
      });
      if (res.ok) {
        setFtuDismissed(true);
      }
    } finally {
      setDismissingFtu(false);
    }
  };

  const handleToggleActive = async (item: RecurringScheduleItem) => {
    setBusyScheduleId(item.id);
    setError(null);
    try {
      const res = await fetch(`/api/v1/recurring/${item.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ active: !item.active }),
      });
      const json = (await res.json()) as { schedule?: RecurringScheduleItem; message?: string };
      if (!res.ok || !json.schedule) {
        throw new Error(json.message || 'Could not update recurring schedule.');
      }
      setSchedules((prev) => prev.map((s) => (s.id === item.id ? json.schedule! : s)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update schedule.');
    } finally {
      setBusyScheduleId(null);
    }
  };

  const handleDeleteSchedule = async (id: string) => {
    setBusyScheduleId(id);
    setError(null);
    try {
      const res = await fetch(`/api/v1/recurring/${id}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(json.message || 'Could not delete recurring schedule.');
      }
      setSchedules((prev) => prev.filter((s) => s.id !== id));
      setConfirmDeleteId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete schedule.');
    } finally {
      setBusyScheduleId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-[#4A5D52] gap-2.5 text-sm font-medium">
        <Loader2 className="w-4 h-4 animate-spin text-[#112A1F]" aria-hidden="true" />
        <span>Loading Money-in-Flight pipeline...</span>
      </div>
    );
  }

  if (requiresAuth) {
    return (
      <div className="max-w-lg mx-auto bg-white border border-[#D4DFD7] rounded-2xl p-8 text-center shadow-xs mt-6">
        <div className="w-12 h-12 rounded-2xl bg-[#112A1F] text-[#9FE870] flex items-center justify-center mx-auto mb-4">
          <CalendarClock className="w-6 h-6" aria-hidden="true" />
        </div>
        <h1 className="font-display text-2xl font-extrabold tracking-[-0.03em] text-[#0D1912] mb-2">
          Sign in to open Money-in-Flight
        </h1>
        <p className="text-sm text-[#4A5D52] mb-6 leading-relaxed">
          Track live receivables, overdue aging by currency, 6-month cash velocity, and recurring retainers across your workspace.
        </p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Link
            href="/login"
            className="inline-flex items-center justify-center gap-1.5 px-6 min-h-[44px] bg-[#9FE870] hover:bg-[#B1F087] text-[#0B1F16] text-sm font-bold rounded-full transition-colors"
          >
            Sign in
          </Link>
          <Link
            href="/builder"
            className="inline-flex items-center justify-center gap-1.5 px-5 min-h-[44px] border border-[#D4DFD7] bg-white hover:bg-[#EFF5F0] text-[#0D1912] text-sm font-semibold rounded-full transition-colors"
          >
            Back to Invoice Builder
          </Link>
        </div>
      </div>
    );
  }

  const ftu = aging?.ftu;
  const completedCount = FTU_TASK_LIST.filter((task) => isFtuTaskDone(ftu, task.id)).length;
  const showFtu = !ftuDismissed && completedCount < FTU_TASK_LIST.length;

  const draftingStage = activeEntry?.pipeline?.drafting ?? { count: 0, amountMu: 0, amount: 0 };
  const sentStage = activeEntry?.pipeline?.sent ?? { count: 0, amountMu: 0, amount: 0 };
  const viewedStage = activeEntry?.pipeline?.viewed ?? { count: 0, amountMu: 0, amount: 0 };
  const settledStage = activeEntry?.pipeline?.settledLast6m ?? {
    count: 0,
    amountMu: 0,
    amount: activeEntry?.paidLast30Days ?? 0,
  };
  const feeSavings = activeEntry?.feeSavingsLast6m ?? 0;
  const monthlySeries = activeEntry?.monthlySettled ?? [];
  const maxMonthly = Math.max(1, ...monthlySeries.map((m) => m.amount));

  return (
    <div className="space-y-6">
      {/* Header Row with Single-Currency Switcher & Bold Kept Badge */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h1 className="font-display text-3xl font-extrabold tracking-[-0.035em] text-[#0D1912] leading-none">
            Money-in-Flight
          </h1>
          <span className="font-mono text-[11px] text-[#4A5D52]">
            {aging?.asOfDate ? `As of ${aging.asOfDate}` : 'Live AR ledger'} · Currencies never mixed
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {currencyRows.length > 0 && (
            <div className="inline-flex items-center gap-1.5 bg-white border border-[#D4DFD7] rounded-full px-3 h-10">
              <span className="w-2 h-2 rounded-full bg-[#1A6E35]" aria-hidden="true" />
              <label htmlFor="dashboard-currency" className="sr-only">
                Active currency
              </label>
              <select
                id="dashboard-currency"
                value={activeCode}
                onChange={(e) => setSelectedCurrency(e.target.value)}
                className="bg-transparent font-mono text-xs font-semibold text-[#0D1912] focus:outline-none cursor-pointer"
              >
                {currencyRows.map((c) => (
                  <option key={c.currencyCode} value={c.currencyCode}>
                    {c.currencyCode}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Reconciled Fee Savings Pill */}
          <div className="inline-flex items-center gap-2.5 bg-[#112A1F] text-white pl-2.5 pr-4 py-2 rounded-full shadow-[0_6px_16px_rgba(17,42,31,0.14)]">
            <span className="w-6 h-6 rounded-full bg-[#9FE870] text-[#0B1F16] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-3.5 h-3.5 stroke-[2.25]" aria-hidden="true" />
            </span>
            <span className="text-sm font-extrabold text-[#9FE870] tabular-nums">
              +{formatCurrency(feeSavings, activeCode, activeSym)} kept (6M)
            </span>
            <span className="hidden sm:inline w-px h-3.5 bg-[rgba(203,224,210,0.28)]" aria-hidden="true" />
            <span className="hidden sm:inline text-xs text-[#CBE0D2]">vs 3.5% apps</span>
          </div>

          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 h-10 text-xs font-semibold text-[#0D1912] bg-white border border-[#D4DFD7] rounded-full hover:bg-[#EFF5F0] transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#FDECE9] border border-[#F5B7B1] text-[#B91C1C] text-sm"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {actionNotice && (
        <div className="flex items-center gap-2 p-3.5 rounded-xl bg-[#EBF9E1] border border-[#B7E999] text-[#112A1F] text-sm font-medium">
          <CheckCircle2 className="w-4 h-4 text-[#1A6E35] shrink-0" aria-hidden="true" />
          <span>{actionNotice}</span>
        </div>
      )}

      {/* 4-Stage Interactive Horizontal Pipeline */}
      <section
        aria-label="Invoice cash pipeline"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1fr_20px_1fr_20px_1fr_20px_1.08fr] gap-3 lg:gap-0 items-stretch"
      >
        <button
          type="button"
          onClick={() => setStageFilter(stageFilter === 'drafting' ? 'all' : 'drafting')}
          className={`text-left rounded-xl p-4 bg-white border-[1.5px] transition-all cursor-pointer flex flex-col justify-between min-h-[104px] ${
            stageFilter === 'drafting'
              ? 'border-[#0B1F16] shadow-[0_0_0_2px_#9FE870]'
              : 'border-[#D4DFD7] hover:border-[#112A1F]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#4A5D52]">
              01 · Drafting
            </span>
            <span className="font-mono text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#EFF5F0] text-[#0D1912]">
              {draftingStage.count}
            </span>
          </div>
          <p className="text-2xl font-extrabold tracking-[-0.03em] text-[#0D1912] tabular-nums mt-2">
            {formatCurrency(draftingStage.amount, activeCode, activeSym)}
          </p>
        </button>

        <div className="hidden lg:flex items-center justify-center text-[#8EA396]" aria-hidden="true">
          <ArrowRight className="w-4 h-4" />
        </div>

        <button
          type="button"
          onClick={() => setStageFilter(stageFilter === 'sent' ? 'all' : 'sent')}
          className={`text-left rounded-xl p-4 bg-white border-[1.5px] transition-all cursor-pointer flex flex-col justify-between min-h-[104px] ${
            stageFilter === 'sent'
              ? 'border-[#0B1F16] shadow-[0_0_0_2px_#9FE870]'
              : 'border-[#D4DFD7] hover:border-[#112A1F]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#4A5D52]">
              02 · Sent
            </span>
            <span className="font-mono text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#EFF5F0] text-[#0D1912]">
              {sentStage.count}
            </span>
          </div>
          <p className="text-2xl font-extrabold tracking-[-0.03em] text-[#0D1912] tabular-nums mt-2">
            {formatCurrency(sentStage.amount, activeCode, activeSym)}
          </p>
        </button>

        <div className="hidden lg:flex items-center justify-center text-[#8EA396]" aria-hidden="true">
          <ArrowRight className="w-4 h-4" />
        </div>

        <button
          type="button"
          onClick={() => setStageFilter(stageFilter === 'viewed' ? 'all' : 'viewed')}
          className={`text-left rounded-xl p-4 bg-white border-[1.5px] transition-all cursor-pointer flex flex-col justify-between min-h-[104px] ${
            stageFilter === 'viewed'
              ? 'border-[#0B1F16] shadow-[0_0_0_2px_#9FE870]'
              : 'border-[#D4DFD7] hover:border-[#112A1F]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#1A6E35]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#1A6E35]" aria-hidden="true" />
              03 · Viewed Live
            </span>
            <span className="font-mono text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#EBF9E1] text-[#112A1F]">
              {viewedStage.count}
            </span>
          </div>
          <p className="text-2xl font-extrabold tracking-[-0.03em] text-[#0D1912] tabular-nums mt-2">
            {formatCurrency(viewedStage.amount, activeCode, activeSym)}
          </p>
        </button>

        <div className="hidden lg:flex items-center justify-center text-[#8EA396]" aria-hidden="true">
          <ArrowRight className="w-4 h-4" />
        </div>

        <button
          type="button"
          onClick={() => setStageFilter('all')}
          className="text-left rounded-xl p-4 bg-[#112A1F] border-[1.5px] border-[#112A1F] text-white flex flex-col justify-between min-h-[104px] cursor-pointer hover:bg-[#163628] transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#9FE870]">
              04 · Settled (6M)
            </span>
            <span className="font-mono text-[10px] font-semibold px-2 py-0.5 rounded bg-[#9FE870] text-[#0B1F16]">
              $0 FEE
            </span>
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-extrabold tracking-[-0.03em] text-white tabular-nums">
              {formatCurrency(settledStage.amount, activeCode, activeSym)}
            </span>
            <span className="font-mono text-[10px] text-[#CBE0D2]">
              {settledStage.count} paid
            </span>
          </div>
        </button>
      </section>

      {/* Dismissible 3-item First-Time Setup Checklist */}
      {showFtu && (
        <section
          aria-label="Workspace setup checklist"
          className="bg-white border border-[#D4DFD7] rounded-2xl p-5"
        >
          <div className="flex items-start justify-between gap-4 mb-4">
            <div>
              <h2 className="font-display text-base font-bold text-[#0D1912]">
                Get started ({completedCount} of {FTU_TASK_LIST.length} complete)
              </h2>
              <p className="text-xs text-[#4A5D52] mt-0.5">
                Three quick steps to streamline invoicing and automated reminders.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleDismissFtu()}
              disabled={dismissingFtu}
              aria-label="Dismiss setup checklist"
              className="inline-flex items-center gap-1 text-xs font-medium text-[#4A5D52] hover:text-[#0D1912] px-2.5 py-1.5 rounded-lg hover:bg-[#EFF5F0] cursor-pointer disabled:opacity-50"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              Dismiss
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {FTU_TASK_LIST.map((task) => {
              const done = isFtuTaskDone(ftu, task.id);
              return (
                <div
                  key={task.id}
                  className={`border rounded-xl p-4 flex flex-col justify-between gap-3 ${
                    done ? 'border-[#B7E999] bg-[#EBF9E1]/40' : 'border-[#D4DFD7] bg-[#F5F8F5]'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {done ? (
                      <CheckCircle2 className="w-4 h-4 text-[#1A6E35] shrink-0 mt-0.5" aria-hidden="true" />
                    ) : (
                      <Circle className="w-4 h-4 text-[#8EA396] shrink-0 mt-0.5" aria-hidden="true" />
                    )}
                    <div>
                      <p className="text-xs font-bold text-[#0D1912]">{task.title}</p>
                      <p className="text-xs text-[#4A5D52] mt-1 leading-relaxed">{task.description}</p>
                    </div>
                  </div>
                  {!done && (
                    <Link
                      href={task.href}
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#112A1F] hover:text-[#1A6E35] self-start"
                    >
                      {task.cta}
                      <ArrowRight className="w-3 h-3" aria-hidden="true" />
                    </Link>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Split Operational Grid: Live Receivables Left / Aging + Cash Velocity Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Live Receivables & Signed Estimates */}
        <section className="lg:col-span-7 space-y-5">
          {activeEntry?.signedEstimates && activeEntry.signedEstimates.length > 0 && (
            <div className="bg-[#EBF9E1] border border-[#B7E999] rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="font-mono text-[10.5px] font-bold uppercase tracking-[0.08em] text-[#112A1F]">
                  E-Signed Estimates Ready to Invoice
                </h2>
                <span className="font-mono text-[10px] font-semibold text-[#1A6E35]">
                  {activeEntry.signedEstimates.length} pending
                </span>
              </div>
              {activeEntry.signedEstimates.map((est) => (
                <div
                  key={est.id}
                  className="bg-white border border-[#D4DFD7] rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-sm font-bold text-[#0D1912]">
                      {est.invoiceNumber} · {est.clientName}
                    </p>
                    <p className="text-xs text-[#4A5D52]">
                      Approved{est.approvedBy ? ` by ${est.approvedBy}` : ''} ·{' '}
                      <span className="font-mono font-semibold tabular-nums text-[#0D1912]">
                        {formatCurrency(est.grandTotal, activeCode, activeSym)}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={convertingEstimateId === est.id}
                    onClick={() => void handleConvertEstimate(est)}
                    className="inline-flex items-center justify-center gap-1.5 px-4 min-h-[38px] rounded-full bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {convertingEstimateId === est.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    Convert to Invoice
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="bg-white border border-[#D4DFD7] rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E7EEE9] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold tracking-[-0.02em] text-[#0D1912]">
                  Live Receivables &amp; Drafts
                </h2>
                <p className="text-xs text-[#4A5D52] mt-0.5">
                  Sorted by urgency: overdue first, then viewed live, then drafts.
                </p>
              </div>
              <div className="flex flex-wrap gap-1" role="group" aria-label="Filter invoices">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'overdue', label: 'Overdue' },
                    { id: 'viewed', label: 'Viewed' },
                    { id: 'sent', label: 'Sent' },
                    { id: 'drafting', label: 'Draft' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={stageFilter === f.id}
                    onClick={() => setStageFilter(f.id)}
                    className={`px-2.5 h-7 rounded-full font-mono text-[10px] font-semibold transition-colors cursor-pointer ${
                      stageFilter === f.id
                        ? 'bg-[#112A1F] text-[#9FE870]'
                        : 'bg-[#EFF5F0] text-[#4A5D52] hover:text-[#0D1912]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredOpenInvoices.length === 0 ? (
              <div className="p-8 text-center">
                <FileText className="w-6 h-6 text-[#8EA396] mx-auto mb-2" aria-hidden="true" />
                <p className="text-sm font-semibold text-[#0D1912]">No invoices in this stage</p>
                <p className="text-xs text-[#4A5D52] mt-1 mb-4">
                  Create or send an invoice from the builder to see live tracking here.
                </p>
                <Link
                  href="/builder"
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#112A1F] hover:text-[#1A6E35] underline underline-offset-4"
                >
                  Open Invoice Builder
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F5F8F5] border-b border-[#E7EEE9] font-mono text-[10px] uppercase tracking-[0.06em] text-[#4A5D52]">
                    <tr>
                      <th className="py-2.5 px-4 font-semibold">Invoice</th>
                      <th className="py-2.5 px-3 font-semibold">Status</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Balance</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFF5F0]">
                    {filteredOpenInvoices.map((inv) => {
                      const isOverdue = inv.agingBucket !== 'current';
                      return (
                        <tr key={inv.id} className="hover:bg-[#F5F8F5] transition-colors">
                          <td className="py-3 px-4">
                            <p className="font-mono font-semibold text-[#0D1912]">
                              {inv.invoiceNumber}
                            </p>
                            <p className="text-[#4A5D52] truncate max-w-[200px]">
                              {inv.clientName}
                            </p>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-mono text-[10px] font-semibold ${
                                isOverdue
                                  ? 'bg-[#FDECE9] text-[#B91C1C]'
                                  : inv.lastViewedAt
                                    ? 'bg-[#EBF9E1] text-[#1A6E35]'
                                    : inv.status === 'Draft'
                                      ? 'bg-[#EFF5F0] text-[#4A5D52]'
                                      : 'bg-[#FEF4E4] text-[#8E4B05]'
                              }`}
                            >
                              {isOverdue ? `${inv.agingBucket}d` : inv.lastViewedAt ? 'Viewed' : inv.status}
                            </span>
                            <p className="font-mono text-[10px] text-[#4A5D52] mt-0.5">
                              Due {inv.dueDate}
                            </p>
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-bold tabular-nums text-[#0D1912] whitespace-nowrap">
                            {formatCurrency(inv.balanceDue, activeCode, activeSym)}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <Link
                                href={`/builder?edit=${encodeURIComponent(inv.id)}`}
                                className="inline-flex items-center px-2.5 h-7 rounded-full border border-[#D4DFD7] bg-white hover:border-[#112A1F] text-[#0D1912] font-semibold transition-colors"
                              >
                                Edit
                              </Link>
                              {inv.publicToken && inv.status !== 'Draft' && (
                                <Link
                                  href={`/i/${encodeURIComponent(inv.publicToken)}`}
                                  target="_blank"
                                  aria-label={`View hosted invoice ${inv.invoiceNumber}`}
                                  className="inline-flex items-center justify-center w-7 h-7 rounded-full border border-[#D4DFD7] bg-white hover:bg-[#EFF5F0] text-[#4A5D52] hover:text-[#0D1912] transition-colors"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                                </Link>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {(activeEntry?.openInvoicesTotal ?? 0) > (activeEntry?.openInvoices?.length ?? 0) && (
              <div className="px-5 py-2.5 bg-[#F5F8F5] border-t border-[#E7EEE9] flex items-center justify-between gap-2 text-[11px] text-[#4A5D52]">
                <span>
                  Showing top {activeEntry?.openInvoices?.length} of {activeEntry?.openInvoicesTotal} open items (highest urgency first).
                </span>
                <Link
                  href="/builder?tab=saved"
                  className="font-bold text-[#112A1F] hover:text-[#1A6E35] whitespace-nowrap"
                >
                  Open Saved Invoices →
                </Link>
              </div>
            )}
          </div>
        </section>

        {/* Right: Diagonal-Hatched AR Aging + Pure-SVG 6M Cash Velocity */}
        <section className="lg:col-span-5 space-y-5">
          {/* AR Aging Breakdown */}
          <div className="bg-white border border-[#D4DFD7] rounded-2xl p-5 space-y-4">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-display text-lg font-bold tracking-[-0.02em] text-[#0D1912]">
                AR Aging ({activeCode})
              </h2>
              <span className="font-mono text-xs font-bold tabular-nums text-[#0D1912]">
                {formatCurrency(agingBreakdown?.total ?? 0, activeCode, activeSym)} open
              </span>
            </div>

            {agingBreakdown && agingBreakdown.total > 0 ? (
              <>
                <div
                  className="h-6 w-full rounded-md overflow-hidden flex border border-[#D4DFD7] bg-[#EFF5F0]"
                  aria-label="Aging proportion bar"
                >
                  {agingBreakdown.segments.map((seg) =>
                    seg.pct > 0 ? (
                      <div
                        key={seg.key}
                        className={`${seg.className} h-full border-r border-white last:border-r-0`}
                        style={{ width: `${seg.pct}%` }}
                        title={`${seg.label}: ${seg.pct.toFixed(1)}%`}
                      />
                    ) : null
                  )}
                </div>

                <div className="space-y-2.5 text-xs">
                  {agingBreakdown.segments.map((seg) => (
                    <div
                      key={seg.key}
                      className="flex items-center justify-between gap-2 py-1 border-b border-[#EFF5F0] last:border-b-0"
                    >
                      <span className="inline-flex items-center gap-2 text-[#4A5D52] font-medium">
                        <span
                          className={`w-3 h-3 rounded-[2px] border border-[#0D1912]/20 shrink-0 ${seg.className}`}
                          aria-hidden="true"
                        />
                        {seg.label}
                      </span>
                      <span className="inline-flex items-center gap-3 font-mono tabular-nums">
                        <span className="text-[#4A5D52]">{seg.pct.toFixed(1)}%</span>
                        <span className="font-bold text-[#0D1912] min-w-[78px] text-right">
                          {formatCurrency(seg.amount, activeCode, activeSym)}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <p className="text-xs text-[#4A5D52] py-4">
                No unpaid issued invoices in {activeCode} right now.
              </p>
            )}
          </div>

          {/* 6-Month Cash Velocity Pure-SVG Bar Chart */}
          <div className="bg-white border border-[#D4DFD7] rounded-2xl p-5 space-y-4">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-display text-lg font-bold tracking-[-0.02em] text-[#0D1912]">
                Cash Velocity (6M)
              </h2>
              <span className="font-mono text-[10.5px] font-semibold text-[#1A6E35] tabular-nums">
                {formatCurrency(activeEntry?.paidLast30Days ?? 0, activeCode, activeSym)} in 30d
              </span>
            </div>

            {monthlySeries.length > 0 ? (
              <div className="w-full" role="img" aria-label={`Monthly settled cash in ${activeCode} for the last 6 months`}>
                <svg viewBox="0 0 360 150" className="w-full h-auto">
                  <line x1="0" y1="122" x2="360" y2="122" stroke="#D4DFD7" strokeWidth="1" />
                  {monthlySeries.map((pt, idx) => {
                    const barHeight = pt.amount > 0 ? Math.max(8, Math.round((pt.amount / maxMonthly) * 96)) : 3;
                    const x = 14 + idx * 58;
                    const y = 122 - barHeight;
                    const isLatest = idx === monthlySeries.length - 1;
                    const shortLabel =
                      pt.amount >= 1_000_000
                        ? `${(pt.amount / 1_000_000).toFixed(1)}M`
                        : pt.amount >= 10_000
                          ? `${Math.round(pt.amount / 1_000)}K`
                          : Math.round(pt.amount).toLocaleString('en-US');
                    return (
                      <g key={pt.monthKey}>
                        <rect
                          x={x}
                          y={y}
                          width="36"
                          height={barHeight}
                          rx="5"
                          fill={pt.amount > 0 ? (isLatest ? '#9FE870' : '#112A1F') : '#E7EEE9'}
                        />
                        {pt.amount > 0 && (
                          <text
                            x={x + 18}
                            y={y - 6}
                            textAnchor="middle"
                            fontSize="9"
                            fontWeight="600"
                            fill="#0D1912"
                            fontFamily="var(--font-mono), monospace"
                          >
                            {shortLabel}
                          </text>
                        )}
                        <text
                          x={x + 18}
                          y="140"
                          textAnchor="middle"
                          fontSize="10"
                          fill="#4A5D52"
                          fontFamily="var(--font-mono), monospace"
                        >
                          {pt.label}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            ) : (
              <p className="text-xs text-[#4A5D52] py-6 text-center">
                Record a payment to populate your 6-month velocity chart.
              </p>
            )}
            {(activeEntry?.openInvoicesTotal ?? 0) > (activeEntry?.openInvoices?.length ?? 0) && (
              <div className="px-5 py-2.5 bg-[#F5F8F5] border-t border-[#E7EEE9] flex items-center justify-between gap-2 text-[11px] text-[#4A5D52]">
                <span>
                  Showing top {activeEntry?.openInvoices?.length} of {activeEntry?.openInvoicesTotal} open items (highest urgency first).
                </span>
                <Link
                  href="/builder?tab=saved"
                  className="font-bold text-[#112A1F] hover:text-[#1A6E35] whitespace-nowrap"
                >
                  Open Saved Invoices →
                </Link>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Active Recurring Schedules */}
      <section aria-label="Recurring invoice schedules" className="bg-white border border-[#D4DFD7] rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E7EEE9] flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold tracking-[-0.02em] text-[#0D1912]">
              Recurring Schedules
            </h2>
            <p className="text-xs text-[#4A5D52] mt-0.5">
              Generated invoices clone sequentially and advance their next run date automatically.
            </p>
          </div>
          <span className="font-mono text-[11px] font-semibold text-[#112A1F] bg-[#EBF9E1] px-2.5 py-1 rounded-full shrink-0">
            {schedules.filter((s) => s.active).length} active
          </span>
        </div>

        {schedules.length === 0 ? (
          <div className="p-8 text-center">
            <CalendarClock className="w-6 h-6 text-[#8EA396] mx-auto mb-2" aria-hidden="true" />
            <p className="text-sm font-semibold text-[#0D1912]">No recurring schedules yet</p>
            <p className="text-xs text-[#4A5D52] mt-1">
              Set up automatic monthly retainers or quarterly invoices from your saved invoices.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F5F8F5] text-[#4A5D52] uppercase tracking-[0.06em] font-mono text-[10px] border-b border-[#E7EEE9]">
                <tr>
                  <th className="py-3 px-4 font-semibold">Template Invoice</th>
                  <th className="py-3 px-4 font-semibold">Amount</th>
                  <th className="py-3 px-4 font-semibold">Cadence</th>
                  <th className="py-3 px-4 font-semibold">Next Run</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFF5F0]">
                {schedules.map((item) => {
                  const isBusy = busyScheduleId === item.id;
                  const confirmingDelete = confirmDeleteId === item.id;
                  return (
                    <tr key={item.id} className="hover:bg-[#F5F8F5] transition-colors">
                      <td className="py-3 px-4">
                        <p className="font-mono font-semibold text-[#0D1912]">
                          {item.invoiceNumber || 'Invoice'}
                        </p>
                        <p className="text-[#4A5D52]">{item.clientName || 'No client name'}</p>
                      </td>
                      <td className="py-3 px-4 font-mono font-bold text-[#0D1912] tabular-nums whitespace-nowrap">
                        {formatCurrency(item.grandTotal, item.currencyCode, item.currencySymbol)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="font-medium text-[#0D1912]">
                          {FREQUENCY_LABELS[item.frequency]}
                        </span>
                        {item.autoSend && (
                          <span className="ml-2 inline-flex px-1.5 py-0.5 rounded bg-[#EBF9E1] text-[#1A6E35] text-[10px] font-semibold">
                            Auto-send
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-[#0D1912] whitespace-nowrap font-mono tabular-nums">
                        <div>{item.nextRunDate}</div>
                        <div className="text-[10px] text-[#4A5D52]">
                          {item.runCount}
                          {item.maxRuns ? ` / ${item.maxRuns}` : ''} runs
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${
                            item.active
                              ? 'bg-[#EBF9E1] text-[#1A6E35]'
                              : 'bg-[#EFF5F0] text-[#4A5D52]'
                          }`}
                        >
                          {item.active ? 'Active' : 'Paused'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleActive(item)}
                            aria-label={item.active ? `Pause ${item.invoiceNumber}` : `Resume ${item.invoiceNumber}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border border-[#D4DFD7] bg-white hover:bg-[#EFF5F0] text-[#0D1912] font-semibold transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {item.active ? (
                              <>
                                <Pause className="w-3 h-3" aria-hidden="true" />
                                Pause
                              </>
                            ) : (
                              <>
                                <Play className="w-3 h-3" aria-hidden="true" />
                                Resume
                              </>
                            )}
                          </button>

                          {confirmingDelete ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleDeleteSchedule(item.id)}
                                className="px-2.5 py-1.5 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] text-white font-semibold cursor-pointer disabled:opacity-50"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2.5 py-1.5 rounded-full border border-[#D4DFD7] text-[#4A5D52] hover:bg-[#EFF5F0] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmDeleteId(item.id)}
                              aria-label={`Delete schedule for ${item.invoiceNumber}`}
                              className="p-1.5 rounded-full border border-[#D4DFD7] bg-white hover:bg-[#FDECE9] hover:text-[#B91C1C] hover:border-[#F5B7B1] text-[#4A5D52] transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Workspace Tax-Year Summary Card */}
      <section aria-label="Tax-year summary" className="bg-white border border-[#D4DFD7] rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E7EEE9] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Receipt className="w-4 h-4 text-[#112A1F] shrink-0 mt-1" aria-hidden="true" />
            <div>
              <h2 className="font-display text-lg font-bold tracking-[-0.02em] text-[#0D1912]">
                Tax-Year Summary
              </h2>
              <p className="text-xs text-[#4A5D52] mt-0.5">
                {taxSummary?.period?.startDate && taxSummary?.period?.endDate
                  ? `${taxSummary.period.label} (${taxSummary.period.startDate} to ${taxSummary.period.endDate}) · Excludes Drafts, Estimates & Voided`
                  : 'Taxable sales, exempt/reverse-charge totals, and tax collected grouped by currency.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={taxRegime}
              onChange={(e) => setTaxRegime(e.target.value as TaxYearRegime)}
              aria-label="Tax year regime"
              className="rounded-lg border border-[#D4DFD7] bg-white px-2.5 h-9 text-xs font-medium text-[#0D1912]"
            >
              {TAX_YEAR_REGIMES.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
            <select
              value={taxYear}
              onChange={(e) => setTaxYear(Number(e.target.value))}
              aria-label="Tax year"
              className="rounded-lg border border-[#D4DFD7] bg-white px-2.5 h-9 text-xs font-mono font-medium text-[#0D1912]"
            >
              {listTaxYears(currentYear, 5).map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <a
              href={`/api/v1/exports/pack?taxYear=${taxYear}&regime=${encodeURIComponent(taxRegime)}&csvFormat=standard`}
              className="inline-flex items-center gap-1.5 px-4 h-9 rounded-full bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] text-xs font-bold transition-colors whitespace-nowrap"
            >
              <Archive className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Export ZIP Pack</span>
            </a>
          </div>
        </div>

        <div className="p-5">
          {loadingTaxSummary ? (
            <div className="flex items-center justify-center py-6 text-xs text-[#4A5D52] gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              <span>Calculating tax summary...</span>
            </div>
          ) : !taxSummary || Object.keys(taxSummary.byCurrency).length === 0 ? (
            <p className="text-xs text-[#4A5D52] text-center py-4">
              No issued invoices found for this tax period.
            </p>
          ) : (
            <div className="space-y-4">
              {Object.values(taxSummary.byCurrency).map((item) => (
                <div
                  key={item.currencyCode}
                  className="rounded-xl border border-[#D4DFD7] bg-[#F5F8F5] p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[10.5px] font-bold uppercase px-2 py-0.5 rounded bg-[#112A1F] text-[#9FE870]">
                        {item.currencyCode}
                      </span>
                      <span className="text-xs text-[#4A5D52]">
                        {item.invoiceCount} {item.invoiceCount === 1 ? 'invoice' : 'invoices'} ({item.paidCount} paid, {item.unpaidCount} open)
                      </span>
                    </div>
                    <span className="text-sm font-bold font-mono tabular-nums text-[#0D1912]">
                      Gross: {formatCurrency(item.grossSales, item.currencyCode, item.currencyCode)}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
                    <div className="bg-white rounded-lg border border-[#E7EEE9] p-2.5">
                      <p className="font-mono text-[9.5px] font-semibold uppercase text-[#4A5D52]">Taxable Sales</p>
                      <p className="font-mono font-bold tabular-nums text-[#0D1912] mt-0.5">
                        {formatCurrency(item.taxableSales, item.currencyCode, item.currencyCode)}
                      </p>
                    </div>
                    <div className="bg-white rounded-lg border border-[#E7EEE9] p-2.5">
                      <p className="font-mono text-[9.5px] font-semibold uppercase text-[#4A5D52]">Primary Tax</p>
                      <p className="font-mono font-bold tabular-nums text-[#1A6E35] mt-0.5">
                        {formatCurrency(item.primaryTaxCollected, item.currencyCode, item.currencyCode)}
                      </p>
                    </div>
                    <div className="bg-white rounded-lg border border-[#E7EEE9] p-2.5">
                      <p className="font-mono text-[9.5px] font-semibold uppercase text-[#4A5D52]">Secondary Tax</p>
                      <p className="font-mono font-bold tabular-nums text-[#1A6E35] mt-0.5">
                        {formatCurrency(item.secondaryTaxCollected, item.currencyCode, item.currencyCode)}
                      </p>
                    </div>
                    <div className="bg-white rounded-lg border border-[#E7EEE9] p-2.5">
                      <p className="font-mono text-[9.5px] font-semibold uppercase text-[#4A5D52]">Withholding</p>
                      <p className="font-mono font-bold tabular-nums text-[#8E4B05] mt-0.5">
                        {formatCurrency(item.withholdingTaxTotal, item.currencyCode, item.currencyCode)}
                      </p>
                    </div>
                    <div className="bg-white rounded-lg border border-[#E7EEE9] p-2.5">
                      <p className="font-mono text-[9.5px] font-semibold uppercase text-[#4A5D52]">Exempt Sales</p>
                      <p className="font-mono font-bold tabular-nums text-[#0D1912] mt-0.5">
                        {formatCurrency(item.exemptSales, item.currencyCode, item.currencyCode)}
                      </p>
                    </div>
                    <div className="bg-white rounded-lg border border-[#E7EEE9] p-2.5">
                      <p className="font-mono text-[9.5px] font-semibold uppercase text-[#4A5D52]">Reverse Charge</p>
                      <p className="font-mono font-bold tabular-nums text-[#0D1912] mt-0.5">
                        {formatCurrency(item.reverseChargeSales, item.currencyCode, item.currencyCode)}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Automated Payment Reminder Schedule Customization */}
      <section aria-label="Automated payment reminder settings" className="bg-white border border-[#D4DFD7] rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#E7EEE9] pb-3">
          <div className="flex items-start gap-2.5">
            <Bell className="w-4 h-4 text-[#112A1F] shrink-0 mt-1" aria-hidden="true" />
            <div>
              <h2 className="font-display text-lg font-bold tracking-[-0.02em] text-[#0D1912]">
                Automated Payment Reminders
              </h2>
              <p className="text-xs text-[#4A5D52] mt-0.5">
                Customize reminder days relative to due date (negative = before due, positive = overdue). Snoozed invoices are skipped automatically while bank transfers clear.
              </p>
            </div>
          </div>
        </div>

        {reminderNotice && (
          <div className="p-3 rounded-xl bg-[#EBF9E1] border border-[#B7E999] text-[#112A1F] text-xs font-medium flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#1A6E35] shrink-0" aria-hidden="true" />
            <span>{reminderNotice}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div>
            <label htmlFor="reminder-offsets" className="block font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[#4A5D52] mb-1">
              Reminder Day Offsets
            </label>
            <input
              id="reminder-offsets"
              type="text"
              value={reminderOffsetsText}
              onChange={(e) => setReminderOffsetsText(e.target.value)}
              placeholder="-3, 1, 7, 14"
              className="w-full rounded-lg border border-[#D4DFD7] px-3 py-2 text-xs font-mono text-[#0D1912] focus:outline-none focus:border-[#112A1F]"
            />
            <p className="text-[11px] text-[#4A5D52] mt-1">
              Comma-separated days (-60 to 180). Default: -3, 1, 7, 14.
            </p>
          </div>

          <div>
            <label htmlFor="reminder-subject" className="block font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[#4A5D52] mb-1">
              Custom Subject Template (Optional)
            </label>
            <input
              id="reminder-subject"
              type="text"
              maxLength={200}
              value={reminderSubject}
              onChange={(e) => setReminderSubject(e.target.value)}
              placeholder="Reminder: Invoice {{invoiceNumber}} from {{businessName}}"
              className="w-full rounded-lg border border-[#D4DFD7] px-3 py-2 text-xs text-[#0D1912] focus:outline-none focus:border-[#112A1F]"
            />
          </div>

          <div>
            <label htmlFor="reminder-body" className="block font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[#4A5D52] mb-1">
              Custom Intro Copy (Optional)
            </label>
            <input
              id="reminder-body"
              type="text"
              maxLength={1000}
              value={reminderBody}
              onChange={(e) => setReminderBody(e.target.value)}
              placeholder="Balance {{amount}} was due on {{dueDate}}."
              className="w-full rounded-lg border border-[#D4DFD7] px-3 py-2 text-xs text-[#0D1912] focus:outline-none focus:border-[#112A1F]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            disabled={savingReminders}
            onClick={() => void handleSaveReminderConfig(true)}
            className="px-4 h-9 rounded-full text-xs font-semibold text-[#0D1912] bg-[#EFF5F0] hover:bg-[#E0EBE2] transition-colors cursor-pointer disabled:opacity-50"
          >
            Reset Defaults
          </button>
          <button
            type="button"
            disabled={savingReminders}
            onClick={() => void handleSaveReminderConfig(false)}
            className="inline-flex items-center gap-1.5 px-5 h-9 rounded-full text-xs font-bold text-[#0B1F16] bg-[#9FE870] hover:bg-[#B1F087] transition-colors cursor-pointer disabled:opacity-50"
          >
            {savingReminders ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>Save Reminder Schedule</span>
          </button>
        </div>
      </section>
    </div>
  );
}
