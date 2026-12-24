'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  Banknote,
  CheckCircle2,
  Loader2,
  ReceiptText,
  X,
} from 'lucide-react';
import { formatCurrency } from '../lib/calculations';

export interface DrawerInvoiceSummary {
  id: string;
  invoiceNumber: string;
  status: string;
  currencyCode: string;
  currencySymbol: string;
  grandTotal: number;
  amountPaid: number;
  balanceDue: number;
  clientEmail?: string;
  documentType?: 'invoice' | 'quote' | 'estimate' | 'receipt';
  voidedAt?: string | null;
  depositRequired?: number | null;
  estimateApprovedAt?: string | null;
  estimateApprovedBy?: string | null;
}

export interface PaymentLedgerEntry {
  id: string;
  amount: number;
  refunded?: number;
  currencyCode: string;
  method: string;
  reference: string;
  status: string;
  evidenceType: string;
  receiptSentAt: string | null;
  notes?: string;
  paidAt: string;
}

export interface CreditNoteEntry {
  id: string;
  invoiceId?: string | null;
  creditNoteNumber: string;
  reason: string;
  amount: number;
  currencyCode: string;
  status: string;
  createdAt: string;
}

export interface PaymentsAndCreditsDrawerProps {
  open: boolean;
  onClose: () => void;
  invoice: DrawerInvoiceSummary;
  canManagePayments?: boolean;
  canConvert?: boolean;
  onUpdated?: () => void;
}

const PAYMENT_METHODS = [
  { value: 'bank_transfer', label: 'Bank Transfer' },
  { value: 'card', label: 'Card' },
  { value: 'ach', label: 'ACH' },
  { value: 'sepa', label: 'SEPA' },
  { value: 'upi', label: 'UPI' },
  { value: 'paypal', label: 'PayPal' },
  { value: 'cash', label: 'Cash' },
  { value: 'check', label: 'Check' },
  { value: 'other', label: 'Other' },
] as const;

function makeIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `pay_${crypto.randomUUID()}`;
  }
  return `pay_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function PaymentsAndCreditsDrawer({
  open,
  onClose,
  invoice,
  canManagePayments = true,
  canConvert = true,
  onUpdated,
}: PaymentsAndCreditsDrawerProps) {
  const [payments, setPayments] = useState<PaymentLedgerEntry[]>([]);
  const [credits, setCredits] = useState<CreditNoteEntry[]>([]);
  const [loadingLedger, setLoadingLedger] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [paymentAmount, setPaymentAmount] = useState<string>(
    invoice.balanceDue > 0 ? String(invoice.balanceDue) : ''
  );
  const [method, setMethod] = useState<string>('bank_transfer');
  const [reference, setReference] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [sendReceipt, setSendReceipt] = useState<boolean>(Boolean(invoice.clientEmail));
  const [idempotencyKey, setIdempotencyKey] = useState<string>(makeIdempotencyKey);

  const [creditAmount, setCreditAmount] = useState<string>('');
  const [creditReason, setCreditReason] = useState<string>('');
  const [prevSessionKey, setPrevSessionKey] = useState<string>('');
  const [prevFormKey, setPrevFormKey] = useState<string>('');

  const sessionKey = open ? invoice.id : '';
  if (sessionKey !== prevSessionKey) {
    setPrevSessionKey(sessionKey);
    if (open) {
      setError(null);
      setSuccess(null);
      setLoadingLedger(true);
    }
  }

  const formKey = open ? `${invoice.id}:${invoice.balanceDue}:${invoice.clientEmail ?? ''}` : '';
  if (formKey !== prevFormKey) {
    setPrevFormKey(formKey);
    if (open) {
      setPaymentAmount(invoice.balanceDue > 0 ? String(invoice.balanceDue) : '');
      setSendReceipt(Boolean(invoice.clientEmail));
      setIdempotencyKey(makeIdempotencyKey());
    }
  }

  const loadLedger = useCallback(async () => {
    setLoadingLedger(true);
    setError(null);
    try {
      const [payRes, creditsRes] = await Promise.all([
        fetch(`/api/v1/invoices/${invoice.id}/payments`, { cache: 'no-store' }),
        fetch('/api/v1/credits', { cache: 'no-store' }),
      ]);
      if (!payRes.ok) {
        const body = (await payRes.json().catch(() => ({}))) as { message?: string };
        throw new Error(body.message || 'Could not load payment history.');
      }
      const payData = (await payRes.json()) as { payments?: PaymentLedgerEntry[] };
      setPayments(Array.isArray(payData.payments) ? payData.payments : []);

      if (creditsRes.ok) {
        const creditsData = (await creditsRes.json()) as { credits?: CreditNoteEntry[] };
        const allCredits = Array.isArray(creditsData.credits) ? creditsData.credits : [];
        setCredits(allCredits.filter((cn) => cn.invoiceId === invoice.id));
      } else {
        setCredits([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load payment history.');
    } finally {
      setLoadingLedger(false);
    }
  }, [invoice.id]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    (async () => {
      try {
        const [payRes, creditsRes] = await Promise.all([
          fetch(`/api/v1/invoices/${invoice.id}/payments`, { cache: 'no-store' }),
          fetch('/api/v1/credits', { cache: 'no-store' }),
        ]);
        if (!active) return;
        if (!payRes.ok) {
          const body = (await payRes.json().catch(() => ({}))) as { message?: string };
          throw new Error(body.message || 'Could not load payment history.');
        }
        const payData = (await payRes.json()) as { payments?: PaymentLedgerEntry[] };
        if (!active) return;
        setPayments(Array.isArray(payData.payments) ? payData.payments : []);

        if (creditsRes.ok) {
          const creditsData = (await creditsRes.json()) as { credits?: CreditNoteEntry[] };
          if (!active) return;
          const allCredits = Array.isArray(creditsData.credits) ? creditsData.credits : [];
          setCredits(allCredits.filter((cn) => cn.invoiceId === invoice.id));
        } else {
          setCredits([]);
        }
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load payment history.');
      } finally {
        if (active) setLoadingLedger(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [open, invoice.id]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const isVoided = Boolean(invoice.voidedAt || invoice.status === 'Cancelled');
  const isEstimateLike =
    invoice.documentType === 'quote' || invoice.documentType === 'estimate';
  const money = (val: number) =>
    formatCurrency(val, invoice.currencyCode || 'USD', invoice.currencySymbol || '$');

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number(paymentAmount);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      setError('Enter a valid payment amount greater than zero.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/v1/invoices/${invoice.id}/payments`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          amount: numeric,
          method,
          reference: reference.trim(),
          notes: notes.trim(),
          sendReceipt,
          idempotencyKey,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        message?: string;
        receiptSent?: boolean;
      };
      if (!res.ok) {
        throw new Error(body.message || 'Could not record payment.');
      }

      setSuccess(
        body.receiptSent
          ? 'Payment recorded and receipt email sent.'
          : 'Payment recorded successfully.'
      );
      setReference('');
      setNotes('');
      setPaymentAmount('');
      setIdempotencyKey(makeIdempotencyKey());
      await loadLedger();
      onUpdated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record payment.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleIssueCredit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number(creditAmount);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      setError('Enter a valid credit note amount greater than zero.');
      return;
    }
    if (creditReason.trim().length < 3) {
      setError('Enter a short reason for issuing this credit note.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/v1/invoices/${invoice.id}/credits`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          amount: numeric,
          reason: creditReason.trim(),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        creditNote?: { creditNoteNumber?: string };
        message?: string;
      };
      if (!res.ok) {
        throw new Error(body.message || 'Could not issue credit note.');
      }

      setSuccess(
        body.creditNote?.creditNoteNumber
          ? `Credit note ${body.creditNote.creditNoteNumber} issued and applied.`
          : 'Credit note issued and applied.'
      );
      setCreditAmount('');
      setCreditReason('');
      await loadLedger();
      onUpdated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to issue credit note.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConvertEstimate = async () => {
    setSubmitting(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/v1/invoices/${invoice.id}/convert`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      });
      const body = (await res.json().catch(() => ({}))) as {
        invoice?: { invoiceNumber?: string };
        message?: string;
      };
      if (!res.ok) {
        throw new Error(body.message || 'Could not convert estimate to invoice.');
      }
      setSuccess(
        body.invoice?.invoiceNumber
          ? `Converted to invoice ${body.invoice.invoiceNumber}.`
          : 'Converted estimate to invoice.'
      );
      onUpdated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Conversion failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="payments-drawer-title"
    >
      <div
        className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-md bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <h2 id="payments-drawer-title" className="text-base font-bold text-slate-900">
              Payments &amp; Credits
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {invoice.invoiceNumber} · {invoice.status}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close payments drawer"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* Settlement Summary */}
          <div className="grid grid-cols-3 gap-2 text-center bg-slate-50 border border-slate-200 rounded-xl p-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Total</p>
              <p className="text-sm font-bold text-slate-900 tabular-nums mt-0.5">
                {money(invoice.grandTotal)}
              </p>
            </div>
            <div className="border-x border-slate-200">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Paid</p>
              <p className="text-sm font-bold text-emerald-800 tabular-nums mt-0.5">
                {money(invoice.amountPaid)}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Balance</p>
              <p className="text-sm font-bold text-slate-900 tabular-nums mt-0.5">
                {money(invoice.balanceDue)}
              </p>
            </div>
          </div>

          {typeof invoice.depositRequired === 'number' && invoice.depositRequired > 0 && (
            <p className="text-xs text-slate-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              Required deposit: <strong>{money(invoice.depositRequired)}</strong>
            </p>
          )}

          {invoice.estimateApprovedAt && (
            <div className="flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                Approved{invoice.estimateApprovedBy ? ` by ${invoice.estimateApprovedBy}` : ''}.
              </span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div
              role="status"
              className="flex items-start gap-2 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{success}</span>
            </div>
          )}

          {/* 1-Tap Convert Estimate to Invoice */}
          {isEstimateLike && !isVoided && canConvert && (
            <section className="border border-slate-200 rounded-xl p-4 bg-slate-50/70 space-y-2">
              <h3 className="text-xs font-bold text-slate-900">Ready to bill?</h3>
              <p className="text-xs text-slate-600">
                Convert this {invoice.documentType} into a numbered invoice and carry over any recorded deposit.
              </p>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleConvertEstimate()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" aria-hidden="true" />
                Convert Estimate to Invoice
              </button>
            </section>
          )}

          {/* Record Manual Payment */}
          {canManagePayments && !isVoided && invoice.balanceDue > 0 && (
            <form onSubmit={(e) => void handleRecordPayment(e)} className="space-y-3 border border-slate-200 rounded-xl p-4">
              <div className="flex items-center gap-2">
                <Banknote className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                <h3 className="text-sm font-bold text-slate-900">Record Payment</h3>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs font-medium text-slate-700">
                  Amount ({invoice.currencyCode})
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={paymentAmount}
                    onChange={(e) => {
                      setPaymentAmount(e.target.value);
                      setIdempotencyKey(makeIdempotencyKey());
                    }}
                    placeholder={String(invoice.balanceDue)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/30"
                    required
                  />
                </label>

                <label className="block text-xs font-medium text-slate-700">
                  Method
                  <select
                    value={method}
                    onChange={(e) => setMethod(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600/30"
                  >
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block text-xs font-medium text-slate-700">
                Reference (optional)
                <input
                  type="text"
                  maxLength={120}
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="Wire ID, check #, or transaction ref"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/30"
                />
              </label>

              <label className="block text-xs font-medium text-slate-700">
                Notes (optional)
                <input
                  type="text"
                  maxLength={300}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Internal payment note"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/30"
                />
              </label>

              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={sendReceipt}
                  onChange={(e) => setSendReceipt(e.target.checked)}
                  disabled={!invoice.clientEmail}
                  className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                />
                <span>
                  Auto-send payment receipt email
                  {!invoice.clientEmail ? ' (add client email first)' : ''}
                </span>
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                Save Payment
              </button>
            </form>
          )}

          {/* Issue Native Credit Note */}
          {canManagePayments && !isVoided && invoice.balanceDue > 0 && (
            <form onSubmit={(e) => void handleIssueCredit(e)} className="space-y-3 border border-slate-200 rounded-xl p-4">
              <div className="flex items-center gap-2">
                <ReceiptText className="w-4 h-4 text-slate-700" aria-hidden="true" />
                <h3 className="text-sm font-bold text-slate-900">Issue Credit Note</h3>
              </div>

              <label className="block text-xs font-medium text-slate-700">
                Credit Amount ({invoice.currencyCode})
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={invoice.balanceDue}
                  value={creditAmount}
                  onChange={(e) => setCreditAmount(e.target.value)}
                  placeholder="0.00"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-500/30"
                  required
                />
              </label>

              <label className="block text-xs font-medium text-slate-700">
                Reason
                <input
                  type="text"
                  maxLength={300}
                  value={creditReason}
                  onChange={(e) => setCreditReason(e.target.value)}
                  placeholder="Scope adjustment, goodwill credit, or refund"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-500/30"
                  required
                />
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                Apply Credit Note
              </button>
            </form>
          )}

          {/* Ledger History */}
          <section className="space-y-3">
            <h3 className="text-sm font-bold text-slate-900">Payment &amp; Credit History</h3>

            {loadingLedger ? (
              <div className="flex items-center gap-2 text-xs text-slate-500 py-3">
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                Loading history...
              </div>
            ) : payments.length === 0 && credits.length === 0 ? (
              <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-3">
                No payments or credit notes recorded yet.
              </p>
            ) : (
              <ul className="space-y-2">
                {payments.map((p) => (
                  <li
                    key={p.id}
                    className="border border-slate-200 rounded-lg p-3 text-xs flex items-start justify-between gap-3"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-slate-900">
                          {formatCurrency(p.amount, p.currencyCode || invoice.currencyCode, invoice.currencySymbol)}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold uppercase">
                          {p.method.replace('_', ' ')}
                        </span>
                        {p.evidenceType === 'webhook_verified' && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 text-[10px] font-semibold">
                            Verified
                          </span>
                        )}
                      </div>
                      <p className="text-slate-500 truncate">
                        {p.reference || 'Manual payment'} · {new Date(p.paidAt).toLocaleDateString()}
                      </p>
                      {p.receiptSentAt && (
                        <p className="text-[11px] text-emerald-700">Receipt emailed</p>
                      )}
                    </div>
                    <span className="text-[11px] font-semibold capitalize text-slate-600 shrink-0">
                      {p.status}
                    </span>
                  </li>
                ))}

                {credits.map((cn) => (
                  <li
                    key={cn.id}
                    className="border border-amber-200 bg-amber-50/50 rounded-lg p-3 text-xs flex items-start justify-between gap-3"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-slate-900">
                          -{formatCurrency(cn.amount, cn.currencyCode || invoice.currencyCode, invoice.currencySymbol)}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-semibold">
                          {cn.creditNoteNumber}
                        </span>
                      </div>
                      <p className="text-slate-600 truncate">{cn.reason}</p>
                    </div>
                    <span className="text-[11px] font-semibold capitalize text-amber-900 shrink-0">
                      {cn.status}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
