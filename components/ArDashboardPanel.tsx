'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Archive,
  ArrowRight,
  Bell,
  CalendarClock,
  CheckCircle2,
  Circle,
  CreditCard,
  FileText,
  Loader2,
  Pause,
  Play,
  Receipt,
  RefreshCw,
  Save,
  Trash2,
  Users,
  X,
} from 'lucide-react';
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
  rateBreakdown?: Array<{
    key: string;
    label: string;
    invoiceCount: number;
    taxable: number;
    tax: number;
  }>;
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
    href: '/builder',
    cta: 'Open Builder',
  },
  {
    id: 'hasInvoice',
    title: 'Save your first invoice',
    description: 'Create an invoice in the builder and save it to your cloud workspace.',
    href: '/builder',
    cta: 'Create Invoice',
  },
  {
    id: 'hasSentOrPaid',
    title: 'Send an invoice or record a payment',
    description: 'Share a hosted invoice link, send by email, or log a manual payment to track AR.',
    href: '/builder',
    cta: 'Manage Invoices',
  },
] as const;

type FtuTaskId = (typeof FTU_TASK_LIST)[number]['id'];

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
  const [busyScheduleId, setBusyScheduleId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [ftuDismissed, setFtuDismissed] = useState(false);
  const [dismissingFtu, setDismissingFtu] = useState(false);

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
      setError(err instanceof Error ? err.message : 'Unable to load AR dashboard.');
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
        setError(err instanceof Error ? err.message : 'Unable to load AR dashboard.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadReminderConfig]);

  useEffect(() => {
    if (requiresAuth) return;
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
  }, [requiresAuth, taxRegime, taxYear]);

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
      <div className="flex items-center justify-center py-20 text-slate-600 gap-2 text-sm">
        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
        <span>Loading AR dashboard...</span>
      </div>
    );
  }

  if (requiresAuth) {
    return (
      <div className="max-w-lg mx-auto bg-white border border-slate-200 rounded-xl p-8 text-center shadow-xs">
        <CalendarClock className="w-8 h-8 text-slate-700 mx-auto mb-3" aria-hidden="true" />
        <h1 className="text-xl font-bold text-slate-900 mb-2">Sign in to view your AR Dashboard</h1>
        <p className="text-sm text-slate-600 mb-6">
          Track overdue aging by currency, manage recurring invoices, and monitor incoming payments across your workspace.
        </p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Link
            href="/login"
            className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 bg-[#047857] hover:bg-[#065F46] text-white text-sm font-semibold rounded-lg transition-colors"
          >
            Sign in
          </Link>
          <Link
            href="/builder"
            className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold rounded-lg transition-colors"
          >
            Back to Invoice Builder
          </Link>
        </div>
      </div>
    );
  }

  const currencyRows = normalizeCurrencyBuckets(aging);
  const ftu = aging?.ftu;
  const completedCount = FTU_TASK_LIST.filter((task) => isFtuTaskDone(ftu, task.id)).length;
  const showFtu = !ftuDismissed && completedCount < FTU_TASK_LIST.length;

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">AR Dashboard</h1>
          <p className="text-sm text-slate-600 mt-1">
            Accounts receivable aging grouped by currency and scheduled recurring invoices.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Refresh
          </button>
          <Link
            href="/settings/team"
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
          >
            <Users className="w-3.5 h-3.5" aria-hidden="true" />
            Team
          </Link>
          <Link
            href="/settings/billing"
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
          >
            <CreditCard className="w-3.5 h-3.5" aria-hidden="true" />
            Billing
          </Link>
          <Link
            href="/builder"
            className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[38px] text-xs font-semibold text-white bg-[#047857] hover:bg-[#065F46] rounded-lg transition-colors"
          >
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            New Invoice
          </Link>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* Dismissible 3-item First-Time Setup Checklist */}
      {showFtu && (
        <section
          aria-label="Workspace setup checklist"
          className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs"
        >
          <div className="flex items-start justify-between gap-4 mb-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Get started ({completedCount} of {FTU_TASK_LIST.length} complete)
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Three quick steps to streamline invoicing and automated reminders.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleDismissFtu()}
              disabled={dismissingFtu}
              aria-label="Dismiss setup checklist"
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 px-2 py-1 rounded-md hover:bg-slate-100 cursor-pointer disabled:opacity-50"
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
                  className={`border rounded-lg p-3.5 flex flex-col justify-between gap-3 ${
                    done ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-200 bg-slate-50/60'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {done ? (
                      <CheckCircle2
                        className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                    ) : (
                      <Circle className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
                    )}
                    <div>
                      <p className="text-xs font-semibold text-slate-900">{task.title}</p>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                        {task.description}
                      </p>
                    </div>
                  </div>
                  {!done && (
                    <Link
                      href={task.href}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 hover:text-emerald-900 self-start"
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

      {/* Multi-Currency AR Aging Buckets */}
      <section aria-label="Accounts receivable aging" className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">AR Aging by Currency</h2>
          <span className="text-xs text-slate-500">Currencies are never mixed</span>
        </div>

        {currencyRows.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
            <p className="text-sm font-medium text-slate-800">No open receivables yet</p>
            <p className="text-xs text-slate-500 mt-1 mb-4">
              Send an invoice from the builder to see aging buckets grouped by currency here.
            </p>
            <Link
              href="/builder"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 hover:underline"
            >
              Go to Invoice Builder
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {currencyRows.map((entry) => {
              const code = entry.currencyCode || 'USD';
              const sym = entry.currencySymbol || code;
              const totalOpen = entry.totalOutstanding ?? 0;
              const denom = totalOpen > 0 ? totalOpen : 1;
              const buckets = [
                { key: 'current', label: 'Current', value: entry.buckets?.current?.amount ?? 0, count: entry.buckets?.current?.count ?? 0, color: 'bg-emerald-600' },
                { key: '1-30', label: '1–30 days', value: entry.buckets?.['1-30']?.amount ?? 0, count: entry.buckets?.['1-30']?.count ?? 0, color: 'bg-amber-400' },
                { key: '31-60', label: '31–60 days', value: entry.buckets?.['31-60']?.amount ?? 0, count: entry.buckets?.['31-60']?.count ?? 0, color: 'bg-amber-600' },
                { key: '61-90', label: '61–90 days', value: entry.buckets?.['61-90']?.amount ?? 0, count: entry.buckets?.['61-90']?.count ?? 0, color: 'bg-orange-600' },
                { key: '90+', label: '90+ days', value: entry.buckets?.['90+']?.amount ?? 0, count: entry.buckets?.['90+']?.count ?? 0, color: 'bg-red-600' },
              ];

              return (
                <div
                  key={code}
                  className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-slate-100">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-100 text-slate-800">
                          {code}
                        </span>
                        <span className="text-lg font-bold text-slate-900">
                          {formatCurrency(totalOpen, code, sym)}
                        </span>
                        <span className="text-xs text-slate-500">open balance</span>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
                      {typeof entry.openInvoicesCount === 'number' && (
                        <span>{entry.openInvoicesCount} open</span>
                      )}
                      {typeof entry.overdueCount === 'number' && (
                        <span className={entry.overdueCount > 0 ? 'text-red-700 font-semibold' : ''}>
                          {entry.overdueCount} overdue
                        </span>
                      )}
                      {typeof entry.paidLast30Days === 'number' && (
                        <span className="text-emerald-800 font-medium">
                          {formatCurrency(entry.paidLast30Days, code, sym)} paid (30d)
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Proportional stacked bar */}
                  <div
                    className="h-2.5 w-full rounded-full overflow-hidden flex bg-slate-100"
                    aria-hidden="true"
                  >
                    {buckets.map((bucket) => {
                      const pct = (Math.max(0, bucket.value) / denom) * 100;
                      if (pct <= 0) return null;
                      return (
                        <div
                          key={bucket.key}
                          className={bucket.color}
                          style={{ width: `${pct}%` }}
                        />
                      );
                    })}
                  </div>

                  {/* 5 Aging Bucket Tiles */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                    {buckets.map((bucket) => (
                      <div
                        key={bucket.key}
                        className="rounded-lg border border-slate-100 bg-slate-50/70 p-3"
                      >
                        <div className="flex items-center gap-1.5 mb-1">
                          <span className={`w-2 h-2 rounded-full ${bucket.color}`} aria-hidden="true" />
                          <span className="text-[11px] font-semibold text-slate-600">
                            {bucket.label}
                          </span>
                        </div>
                        <p className="text-sm font-bold text-slate-900 tabular-nums">
                          {formatCurrency(bucket.value, code, sym)}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Active Recurring Schedules */}
      <section aria-label="Recurring invoice schedules" className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">Recurring Schedules</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Generated invoices clone sequentially and advance their next run date automatically.
            </p>
          </div>
          <span className="text-xs font-semibold text-slate-600 bg-slate-100 px-2.5 py-1 rounded-full shrink-0">
            {schedules.filter((s) => s.active).length} active
          </span>
        </div>

        {schedules.length === 0 ? (
          <div className="p-8 text-center">
            <CalendarClock className="w-6 h-6 text-slate-400 mx-auto mb-2" aria-hidden="true" />
            <p className="text-sm font-medium text-slate-800">No recurring schedules yet</p>
            <p className="text-xs text-slate-500 mt-1">
              Set up automatic monthly retainers or quarterly invoices from your saved invoices.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 uppercase tracking-wider text-[11px] border-b border-slate-100">
                <tr>
                  <th className="py-3 px-4 font-semibold">Template Invoice</th>
                  <th className="py-3 px-4 font-semibold">Amount</th>
                  <th className="py-3 px-4 font-semibold">Cadence</th>
                  <th className="py-3 px-4 font-semibold">Next Run</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {schedules.map((item) => {
                  const isBusy = busyScheduleId === item.id;
                  const confirmingDelete = confirmDeleteId === item.id;
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900">{item.invoiceNumber || 'Invoice'}</p>
                        <p className="text-slate-500">{item.clientName || 'No client name'}</p>
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatCurrency(item.grandTotal, item.currencyCode, item.currencySymbol)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="font-medium text-slate-800">
                          {FREQUENCY_LABELS[item.frequency]}
                        </span>
                        {item.autoSend && (
                          <span className="ml-2 inline-flex px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 text-[10px] font-semibold">
                            Auto-send
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap tabular-nums">
                        <div>{item.nextRunDate}</div>
                        <div className="text-[11px] text-slate-400">
                          {item.runCount}
                          {item.maxRuns ? ` / ${item.maxRuns}` : ''}{' '}
                          {item.runCount === 1 && !item.maxRuns ? 'run' : 'runs'}
                          {item.endDate ? ` · Ends ${item.endDate}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            item.active
                              ? 'bg-emerald-50 text-emerald-800'
                              : 'bg-slate-100 text-slate-600'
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
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold transition-colors cursor-pointer disabled:opacity-50"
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
                                className="px-2 py-1.5 rounded-md bg-red-600 hover:bg-red-700 text-white font-semibold cursor-pointer disabled:opacity-50"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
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
                              className="p-1.5 rounded-md border border-slate-200 bg-white hover:bg-red-50 hover:text-red-700 hover:border-red-200 text-slate-500 transition-colors cursor-pointer disabled:opacity-50"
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
      <section aria-label="Tax-year summary" className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Receipt className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="text-base font-bold text-slate-900">Tax-Year Summary</h2>
              <p className="text-xs text-slate-500 mt-0.5">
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
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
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
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
            >
              {listTaxYears(currentYear, 5).map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <a
              href={`/api/v1/exports/pack?taxYear=${taxYear}&regime=${encodeURIComponent(taxRegime)}&csvFormat=standard`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold transition-colors"
            >
              <Archive className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Export ZIP Pack</span>
            </a>
          </div>
        </div>

        <div className="p-5">
          {loadingTaxSummary ? (
            <div className="flex items-center justify-center py-6 text-xs text-slate-500 gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              <span>Calculating tax summary...</span>
            </div>
          ) : !taxSummary || Object.keys(taxSummary.byCurrency).length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-4">
              No issued invoices found for this tax period.
            </p>
          ) : (
            <div className="space-y-4">
              {Object.values(taxSummary.byCurrency).map((item) => (
                <div
                  key={item.currencyCode}
                  className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold uppercase px-2 py-0.5 rounded bg-slate-900 text-white">
                        {item.currencyCode}
                      </span>
                      <span className="text-xs text-slate-600">
                        {item.invoiceCount} {item.invoiceCount === 1 ? 'invoice' : 'invoices'} ({item.paidCount} paid, {item.unpaidCount} open)
                      </span>
                    </div>
                    <span className="text-sm font-bold font-mono tabular-nums text-slate-900">
                      Gross: {formatCurrency(item.grossSales, item.currencyCode, item.currencyCode)}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
                    <div className="bg-white rounded-lg border border-slate-100 p-2.5">
                      <p className="text-[10px] font-semibold uppercase text-slate-500">Taxable Sales</p>
                      <p className="font-mono font-bold tabular-nums text-slate-900 mt-0.5">
                        {formatCurrency(item.taxableSales, item.currencyCode, item.currencyCode)}
                      </p>
                    </div>
                    <div className="bg-white rounded-lg border border-slate-100 p-2.5">
                      <p className="text-[10px] font-semibold uppercase text-slate-500">Primary Tax</p>
                      <p className="font-mono font-bold tabular-nums text-emerald-800 mt-0.5">
                        {formatCurrency(item.primaryTaxCollected, item.currencyCode, item.currencyCode)}
                      </p>
                    </div>
                    <div className="bg-white rounded-lg border border-slate-100 p-2.5">
                      <p className="text-[10px] font-semibold uppercase text-slate-500">Secondary Tax</p>
                      <p className="font-mono font-bold tabular-nums text-emerald-800 mt-0.5">
                        {formatCurrency(item.secondaryTaxCollected, item.currencyCode, item.currencyCode)}
                      </p>
                    </div>
                    <div className="bg-white rounded-lg border border-slate-100 p-2.5">
                      <p className="text-[10px] font-semibold uppercase text-slate-500">Withholding</p>
                      <p className="font-mono font-bold tabular-nums text-amber-800 mt-0.5">
                        {formatCurrency(item.withholdingTaxTotal, item.currencyCode, item.currencyCode)}
                      </p>
                    </div>
                    <div className="bg-white rounded-lg border border-slate-100 p-2.5">
                      <p className="text-[10px] font-semibold uppercase text-slate-500">Exempt Sales</p>
                      <p className="font-mono font-bold tabular-nums text-slate-800 mt-0.5">
                        {formatCurrency(item.exemptSales, item.currencyCode, item.currencyCode)}
                      </p>
                    </div>
                    <div className="bg-white rounded-lg border border-slate-100 p-2.5">
                      <p className="text-[10px] font-semibold uppercase text-slate-500">Reverse Charge</p>
                      <p className="font-mono font-bold tabular-nums text-slate-800 mt-0.5">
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
      <section aria-label="Automated payment reminder settings" className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-start gap-2.5">
            <Bell className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="text-base font-bold text-slate-900">Automated Payment Reminders</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Customize reminder days relative to due date (negative = before due, positive = overdue). Snoozed invoices are skipped automatically while bank transfers clear.
              </p>
            </div>
          </div>
        </div>

        {reminderNotice && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
            <span>{reminderNotice}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div>
            <label htmlFor="reminder-offsets" className="block text-[11px] font-semibold text-slate-700 mb-1">
              Reminder Day Offsets
            </label>
            <input
              id="reminder-offsets"
              type="text"
              value={reminderOffsetsText}
              onChange={(e) => setReminderOffsetsText(e.target.value)}
              placeholder="-3, 1, 7, 14"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-slate-900"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              Comma-separated days (-60 to 180). Default: -3, 1, 7, 14.
            </p>
          </div>

          <div>
            <label htmlFor="reminder-subject" className="block text-[11px] font-semibold text-slate-700 mb-1">
              Custom Subject Template (Optional)
            </label>
            <input
              id="reminder-subject"
              type="text"
              maxLength={200}
              value={reminderSubject}
              onChange={(e) => setReminderSubject(e.target.value)}
              placeholder="Reminder: Invoice {{invoiceNumber}} from {{businessName}}"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-slate-900"
            />
          </div>

          <div>
            <label htmlFor="reminder-body" className="block text-[11px] font-semibold text-slate-700 mb-1">
              Custom Intro Copy (Optional)
            </label>
            <input
              id="reminder-body"
              type="text"
              maxLength={1000}
              value={reminderBody}
              onChange={(e) => setReminderBody(e.target.value)}
              placeholder="Balance {{amount}} was due on {{dueDate}}."
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-slate-900"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            disabled={savingReminders}
            onClick={() => void handleSaveReminderConfig(true)}
            className="px-3 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 transition-colors cursor-pointer disabled:opacity-50"
          >
            Reset Defaults
          </button>
          <button
            type="button"
            disabled={savingReminders}
            onClick={() => void handleSaveReminderConfig(false)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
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
