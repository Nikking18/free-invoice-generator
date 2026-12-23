'use client';

import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, FileCheck2, Loader2 } from 'lucide-react';
import { formatSafeDateTime } from '../lib/invoiceDefaults';

export interface PublicEstimateApproveCardProps {
  token: string;
  documentType: 'quote' | 'estimate';
  estimateApprovedAt?: string | null;
  estimateApprovedBy?: string | null;
  isVoided?: boolean;
}

export function PublicEstimateApproveCard({
  token,
  documentType,
  estimateApprovedAt,
  estimateApprovedBy,
  isVoided = false,
}: PublicEstimateApproveCardProps) {
  const [approvedAt, setApprovedAt] = useState<string | null>(estimateApprovedAt ?? null);
  const [approvedBy, setApprovedBy] = useState<string | null>(estimateApprovedBy ?? null);
  const [approverName, setApproverName] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const label = documentType === 'quote' ? 'Quote' : 'Estimate';

  if (approvedAt) {
    return (
      <section
        aria-label={`${label} approval status`}
        className="no-print p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-2xs"
      >
        <div className="flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
          <div>
            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-100 border border-emerald-300 text-emerald-900 font-bold text-[10px] uppercase tracking-wider mr-2">
              Approved
            </span>
            <span className="font-semibold">
              {label} approved{approvedBy ? ` by ${approvedBy}` : ''}
            </span>
            <span className="text-emerald-800 ml-1">
              · {formatSafeDateTime(approvedAt, 'recorded')}
            </span>
          </div>
        </div>
      </section>
    );
  }

  if (isVoided) {
    return null;
  }

  const handleApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = approverName.trim();
    if (!trimmed) {
      setError('Please enter your name to approve.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/i/${encodeURIComponent(token)}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approverName: trimmed }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        approvedAt?: string;
        approvedBy?: string;
        message?: string;
      };
      if (!res.ok) {
        throw new Error(data.message || `Could not approve ${label.toLowerCase()}.`);
      }

      setApprovedAt(data.approvedAt || new Date().toISOString());
      setApprovedBy(data.approvedBy || trimmed);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : `Unable to approve ${label.toLowerCase()} right now.`
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-label={`Approve ${label.toLowerCase()}`}
      className="no-print bg-white border border-slate-200 rounded-xl p-4 sm:p-5 shadow-2xs space-y-3"
    >
      <div className="flex items-start gap-2.5">
        <FileCheck2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <h2 className="text-xs sm:text-sm font-bold text-slate-900">
            Ready to proceed with this {label.toLowerCase()}?
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Enter your name below to record your online approval.
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <form
        onSubmit={(e) => void handleApprove(e)}
        className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
      >
        <label htmlFor="public-approver-name" className="sr-only">
          Your full name
        </label>
        <input
          id="public-approver-name"
          name="approverName"
          type="text"
          required
          maxLength={120}
          value={approverName}
          onChange={(e) => setApproverName(e.target.value)}
          placeholder="Your full name (e.g. Jordan Rivera)"
          className="flex-1 rounded-lg border border-slate-300 bg-white text-slate-900 px-3 py-2 text-xs focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
        />
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[38px] bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold rounded-lg transition-colors shadow-xs disabled:opacity-50 cursor-pointer whitespace-nowrap"
        >
          {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
          <span>Approve Estimate</span>
        </button>
      </form>
    </section>
  );
}
