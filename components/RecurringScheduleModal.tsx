'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Loader2,
  Lock,
  X,
} from 'lucide-react';
import { getEntitlements } from '../lib/entitlements';
import { localToday } from '../lib/calculations';
import type { WorkspacePlanInfo } from '../lib/repo/types';
import type { Invoice } from '../lib/types';

export type RecurringFrequencyOption =
  | 'weekly'
  | 'biweekly'
  | 'monthly'
  | 'quarterly'
  | 'yearly';

export interface RecurringScheduleModalProps {
  open: boolean;
  onClose: () => void;
  invoice: Invoice;
  planInfo: WorkspacePlanInfo;
  onCreated?: () => void;
}

const FREQUENCY_OPTIONS: { value: RecurringFrequencyOption; label: string }[] = [
  { value: 'weekly', label: 'Weekly' },
  { value: 'biweekly', label: 'Every 2 weeks' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly (every 3 months)' },
  { value: 'yearly', label: 'Yearly' },
];

function computeDefaultNextRunDate(frequency: RecurringFrequencyOption): string {
  const base = localToday();
  const [y, m, d] = base.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (frequency === 'weekly') {
    dt.setUTCDate(dt.getUTCDate() + 7);
  } else if (frequency === 'biweekly') {
    dt.setUTCDate(dt.getUTCDate() + 14);
  } else if (frequency === 'monthly') {
    const targetMonth = dt.getUTCMonth() + 1;
    const year = dt.getUTCFullYear() + Math.floor(targetMonth / 12);
    const month = targetMonth % 12;
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return `${year}-${String(month + 1).padStart(2, '0')}-${String(Math.min(d, lastDay)).padStart(2, '0')}`;
  } else if (frequency === 'quarterly') {
    const targetMonth = dt.getUTCMonth() + 3;
    const year = dt.getUTCFullYear() + Math.floor(targetMonth / 12);
    const month = targetMonth % 12;
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return `${year}-${String(month + 1).padStart(2, '0')}-${String(Math.min(d, lastDay)).padStart(2, '0')}`;
  } else {
    const year = dt.getUTCFullYear() + 1;
    const month = dt.getUTCMonth();
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return `${year}-${String(month + 1).padStart(2, '0')}-${String(Math.min(d, lastDay)).padStart(2, '0')}`;
  }
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function RecurringScheduleModal({
  open,
  onClose,
  invoice,
  planInfo,
  onCreated,
}: RecurringScheduleModalProps) {
  const canSchedulePaid =
    planInfo.effectivePlan === 'pro' || planInfo.effectivePlan === 'business';
  const canAutoSend = canSchedulePaid && getEntitlements(planInfo.effectivePlan).email;

  const [frequency, setFrequency] = useState<RecurringFrequencyOption>('monthly');
  const [nextRunDate, setNextRunDate] = useState<string>(() =>
    computeDefaultNextRunDate('monthly')
  );
  const [endDate, setEndDate] = useState<string>('');
  const [maxRuns, setMaxRuns] = useState<string>('');
  const [autoSend, setAutoSend] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [prevKey, setPrevKey] = useState<string>(`${open}:${invoice.id}`);

  const currentKey = `${open}:${invoice.id}`;
  if (currentKey !== prevKey) {
    setPrevKey(currentKey);
    if (open) {
      setFrequency('monthly');
      setNextRunDate(computeDefaultNextRunDate('monthly'));
      setEndDate('');
      setMaxRuns('');
      setAutoSend(false);
      setError(null);
      setSuccess(null);
    }
  }

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSchedulePaid) {
      setError('Recurring invoice schedules require Pro or Business.');
      return;
    }
    setSubmitting(true);
    setError(null);
    setSuccess(null);

    try {
      const parsedMaxRuns = maxRuns.trim() ? Number.parseInt(maxRuns.trim(), 10) : null;
      const res = await fetch('/api/v1/recurring', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          sourceInvoiceId: invoice.id,
          frequency,
          nextRunDate,
          ...(endDate.trim() ? { endDate: endDate.trim() } : {}),
          ...(parsedMaxRuns && Number.isFinite(parsedMaxRuns) && parsedMaxRuns > 0
            ? { maxRuns: parsedMaxRuns }
            : {}),
          autoSend: canAutoSend ? autoSend : false,
          active: true,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
        schedule?: { nextRunDate?: string; frequency?: string };
      };
      if (!res.ok) {
        throw new Error(data.message || 'Could not create recurring schedule.');
      }

      setSuccess(
        `Recurring schedule active (${frequency}). Next invoice will generate on ${data.schedule?.nextRunDate || nextRunDate}.`
      );
      onCreated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create recurring schedule.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="recurring-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xl max-w-md w-full overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 inline-flex items-center justify-center shrink-0">
              <CalendarClock className="w-4 h-4" aria-hidden="true" />
            </span>
            <div>
              <h2 id="recurring-modal-title" className="text-sm font-bold text-slate-900">
                Make Recurring
              </h2>
              <p className="text-xs text-slate-500">
                Clone <span className="font-mono font-semibold">#{invoice.invoiceNumber}</span> on a schedule
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close recurring schedule modal"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4 text-xs">
          {!canSchedulePaid && (
            <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 text-amber-950 space-y-2">
              <p className="font-semibold flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" aria-hidden="true" />
                <span>Pro or Business Plan Required</span>
              </p>
              <p className="text-[11px] text-amber-900 leading-relaxed">
                Automated recurring invoice schedules are included in Pro and Business plans.
              </p>
              <Link
                href="/pricing?plan=pro"
                onClick={onClose}
                className="inline-flex items-center px-3 py-1.5 rounded-lg bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold transition-colors"
              >
                Upgrade to Pro
              </Link>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div
              role="status"
              className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 space-y-2"
            >
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" aria-hidden="true" />
                <span>{success}</span>
              </div>
              <Link
                href="/dashboard"
                onClick={onClose}
                className="inline-flex items-center font-semibold text-emerald-800 hover:underline"
              >
                Manage schedules in Dashboard →
              </Link>
            </div>
          )}

          <div>
            <label htmlFor="recurring-frequency" className="block text-[11px] font-semibold text-slate-600 mb-1.5">
              Billing Frequency
            </label>
            <select
              id="recurring-frequency"
              name="frequency"
              value={frequency}
              onChange={(e) => {
                const nextFreq = e.target.value as RecurringFrequencyOption;
                setFrequency(nextFreq);
                setNextRunDate(computeDefaultNextRunDate(nextFreq));
              }}
              className="w-full rounded-lg border border-slate-200 bg-white text-slate-900 px-3 py-2 text-xs focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
            >
              {FREQUENCY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="recurring-next-run-date" className="block text-[11px] font-semibold text-slate-600 mb-1.5">
              First / Next Run Date
            </label>
            <input
              id="recurring-next-run-date"
              name="nextRunDate"
              type="date"
              required
              value={nextRunDate}
              onChange={(e) => setNextRunDate(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white text-slate-900 px-3 py-2 text-xs tabular-nums focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="recurring-end-date" className="block text-[11px] font-semibold text-slate-600 mb-1.5">
                End Date (Optional)
              </label>
              <input
                id="recurring-end-date"
                name="endDate"
                type="date"
                value={endDate}
                min={nextRunDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white text-slate-900 px-3 py-2 text-xs tabular-nums focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
              />
            </div>

            <div>
              <label htmlFor="recurring-max-runs" className="block text-[11px] font-semibold text-slate-600 mb-1.5">
                Max Invoices (Optional)
              </label>
              <input
                id="recurring-max-runs"
                name="maxRuns"
                type="number"
                min={1}
                max={1000}
                placeholder="Unlimited"
                value={maxRuns}
                onChange={(e) => setMaxRuns(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white text-slate-900 px-3 py-2 text-xs tabular-nums focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
              />
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-1">
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={canAutoSend ? autoSend : false}
                disabled={!canAutoSend}
                onChange={(e) => setAutoSend(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600 disabled:opacity-50"
              />
              <span className="text-xs text-slate-800 font-medium">
                Auto-send generated invoices by email
              </span>
            </label>
            <p className="text-[11px] text-slate-500 pl-6">
              {canAutoSend
                ? 'Requires a client email address and verified workspace Reply-To email.'
                : 'Recurring schedules and auto-emailing require Pro or Business.'}
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 cursor-pointer"
            >
              {success ? 'Close' : 'Cancel'}
            </button>
            {!success && (
              <button
                type="submit"
                disabled={submitting || !canSchedulePaid}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                <span>Create Schedule</span>
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
