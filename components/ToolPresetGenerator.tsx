'use client';

import { useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Plus, Printer, RotateCcw, Trash2 } from 'lucide-react';
import type { ToolPreset, ToolPresetLineItem } from '../lib/toolPresets';
import { CURRENCIES } from '../lib/types';
import { formatCurrency } from '../lib/calculations';
import { currencyFactor } from '../lib/server/money';

interface ToolPresetGeneratorProps {
  preset: ToolPreset;
}

function addDaysIso(isoDate: string, days: number): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
    return isoDate;
  }
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + days));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function roundForCurrency(amount: number, currencyCode: string): number {
  const factor = currencyFactor(currencyCode);
  const rounded = Math.round((amount + Number.EPSILON * Math.max(1, Math.abs(amount))) * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function parseNonNegative(raw: string): number {
  const num = Number.parseFloat(raw);
  if (!Number.isFinite(num) || num < 0) return 0;
  return num;
}

export function ToolPresetGenerator({ preset }: ToolPresetGeneratorProps) {
  const uid = useId();
  const defaultIssueDate = preset.lastUpdatedIso;
  const defaultSecondaryDate = addDaysIso(
    preset.lastUpdatedIso,
    preset.defaultSecondaryDateOffsetDays,
  );
  const defaultDocNumber = `${preset.numberPrefix}1001`;

  const [documentNumber, setDocumentNumber] = useState(defaultDocNumber);
  const [issueDate, setIssueDate] = useState<string>(defaultIssueDate);
  const [secondaryDate, setSecondaryDate] = useState(defaultSecondaryDate);
  const [currencyCode, setCurrencyCode] = useState(preset.defaultCurrency);
  const [taxRate, setTaxRate] = useState(String(preset.defaultTaxRate));
  const [businessName, setBusinessName] = useState(preset.defaultBusinessName);
  const [businessAddress, setBusinessAddress] = useState(preset.defaultBusinessAddress);
  const [recipientName, setRecipientName] = useState(preset.defaultRecipientName);
  const [recipientAddress, setRecipientAddress] = useState(preset.defaultRecipientAddress);
  const [notes, setNotes] = useState(preset.defaultNotes);
  const [terms, setTerms] = useState(preset.defaultTerms);
  const [lines, setLines] = useState<ToolPresetLineItem[]>(() =>
    preset.sampleLines.map((line) => ({ ...line })),
  );
  const [nextLineSeq, setNextLineSeq] = useState(preset.sampleLines.length + 1);

  const selectedCurrency = useMemo(
    () => CURRENCIES.find((c) => c.code === currencyCode) ?? CURRENCIES[0],
    [currencyCode],
  );

  const totals = useMemo(() => {
    const lineTotals = lines.map((line) =>
      roundForCurrency(Math.max(0, line.quantity) * Math.max(0, line.rate), currencyCode),
    );
    const subtotal = roundForCurrency(
      lineTotals.reduce((acc, value) => acc + value, 0),
      currencyCode,
    );
    const clampedTaxRate = Math.min(100, parseNonNegative(taxRate));
    const taxAmount = roundForCurrency((subtotal * clampedTaxRate) / 100, currencyCode);
    const grandTotal = roundForCurrency(subtotal + taxAmount, currencyCode);
    return { lineTotals, subtotal, clampedTaxRate, taxAmount, grandTotal };
  }, [lines, taxRate, currencyCode]);

  const formatMoney = (amount: number) =>
    formatCurrency(amount, selectedCurrency.code, selectedCurrency.symbol);

  function updateLine(id: string, field: keyof Omit<ToolPresetLineItem, 'id'>, value: string) {
    setLines((prev) =>
      prev.map((line) => {
        if (line.id !== id) return line;
        if (field === 'description') {
          return { ...line, description: value };
        }
        return { ...line, [field]: parseNonNegative(value) };
      }),
    );
  }

  function addLine() {
    const newId = `${preset.slug}-line-${nextLineSeq}`;
    setNextLineSeq((n) => n + 1);
    setLines((prev) => [...prev, { id: newId, description: '', quantity: 1, rate: 0 }]);
  }

  function removeLine(id: string) {
    setLines((prev) => (prev.length <= 1 ? prev : prev.filter((line) => line.id !== id)));
  }

  function resetToSample() {
    setDocumentNumber(defaultDocNumber);
    setIssueDate(defaultIssueDate);
    setSecondaryDate(defaultSecondaryDate);
    setCurrencyCode(preset.defaultCurrency);
    setTaxRate(String(preset.defaultTaxRate));
    setBusinessName(preset.defaultBusinessName);
    setBusinessAddress(preset.defaultBusinessAddress);
    setRecipientName(preset.defaultRecipientName);
    setRecipientAddress(preset.defaultRecipientAddress);
    setNotes(preset.defaultNotes);
    setTerms(preset.defaultTerms);
    setLines(preset.sampleLines.map((line) => ({ ...line })));
    setNextLineSeq(preset.sampleLines.length + 1);
  }

  return (
    <div className="space-y-6">
      {/* Action Toolbar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white border border-slate-200 p-4 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 rounded-lg bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] text-sm font-semibold transition-colors cursor-pointer"
          >
            <Printer className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Print / Save as PDF</span>
          </button>

          <button
            type="button"
            onClick={resetToSample}
            className="inline-flex items-center justify-center gap-2 min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Reset Sample</span>
          </button>
        </div>

        <Link
          href="/builder"
          className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 rounded-lg bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] text-xs sm:text-sm font-semibold transition-colors"
        >
          <span>Open Full Invoice Builder (Save, Email &amp; WhatsApp)</span>
          <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
        </Link>
      </div>

      {/* Main Split Builder + Printable Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Interactive Form Editor (hidden on print) */}
        <section
          aria-label="Document editor"
          className="no-print lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-6 shadow-2xs"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <h2 className="text-base font-bold text-slate-950">Edit Details</h2>
            <span className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full">
              Zero signup · Browser-only
            </span>
          </div>

          {/* Document Metadata */}
          <fieldset className="space-y-3">
            <legend className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-2">
              Document Info
            </legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor={`${uid}-doc-number`}
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  {preset.numberLabel}
                </label>
                <input
                  id={`${uid}-doc-number`}
                  type="text"
                  value={documentNumber}
                  onChange={(e) => setDocumentNumber(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 font-mono"
                />
              </div>

              <div>
                <label
                  htmlFor={`${uid}-currency`}
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Currency
                </label>
                <select
                  id={`${uid}-currency`}
                  value={currencyCode}
                  onChange={(e) => setCurrencyCode(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  {CURRENCIES.map((curr) => (
                    <option key={curr.code} value={curr.code}>
                      {curr.code} — {curr.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor={`${uid}-issue-date`}
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  {preset.dateLabel}
                </label>
                <input
                  id={`${uid}-issue-date`}
                  type="date"
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                />
              </div>

              <div>
                <label
                  htmlFor={`${uid}-secondary-date`}
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  {preset.secondaryDateLabel}
                </label>
                <input
                  id={`${uid}-secondary-date`}
                  type="date"
                  value={secondaryDate}
                  onChange={(e) => setSecondaryDate(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                />
              </div>
            </div>
          </fieldset>

          {/* Sender & Recipient */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <fieldset className="space-y-2.5">
              <legend className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                {preset.fromHeading}
              </legend>
              <div>
                <label
                  htmlFor={`${uid}-business-name`}
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Business Name
                </label>
                <input
                  id={`${uid}-business-name`}
                  type="text"
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                />
              </div>
              <div>
                <label
                  htmlFor={`${uid}-business-address`}
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Address &amp; Contact
                </label>
                <textarea
                  id={`${uid}-business-address`}
                  rows={3}
                  value={businessAddress}
                  onChange={(e) => setBusinessAddress(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 leading-snug"
                />
              </div>
            </fieldset>

            <fieldset className="space-y-2.5">
              <legend className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                {preset.toHeading}
              </legend>
              <div>
                <label
                  htmlFor={`${uid}-recipient-name`}
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Name
                </label>
                <input
                  id={`${uid}-recipient-name`}
                  type="text"
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                />
              </div>
              <div>
                <label
                  htmlFor={`${uid}-recipient-address`}
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Address &amp; Reference
                </label>
                <textarea
                  id={`${uid}-recipient-address`}
                  rows={3}
                  value={recipientAddress}
                  onChange={(e) => setRecipientAddress(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 leading-snug"
                />
              </div>
            </fieldset>
          </div>

          {/* Line Items */}
          <fieldset className="space-y-3">
            <legend className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Line Items
            </legend>

            <div className="space-y-3">
              {lines.map((line, index) => (
                <div
                  key={line.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5"
                >
                  <div className="flex items-start gap-2">
                    <div className="flex-1">
                      <label
                        htmlFor={`${uid}-line-desc-${line.id}`}
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Item {index + 1} Description
                      </label>
                      <input
                        id={`${uid}-line-desc-${line.id}`}
                        type="text"
                        value={line.description}
                        placeholder="Describe service, labor, or item"
                        onChange={(e) => updateLine(line.id, 'description', e.target.value)}
                        className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => removeLine(line.id)}
                      disabled={lines.length <= 1}
                      aria-label={`Remove line item ${index + 1}`}
                      className="mt-6 inline-flex items-center justify-center w-10 h-10 rounded-lg border border-slate-300 bg-white text-slate-600 hover:text-red-700 hover:border-red-300 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2.5 items-end">
                    <div>
                      <label
                        htmlFor={`${uid}-line-qty-${line.id}`}
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Qty
                      </label>
                      <input
                        id={`${uid}-line-qty-${line.id}`}
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        value={line.quantity}
                        onChange={(e) => updateLine(line.id, 'quantity', e.target.value)}
                        className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 font-mono tabular-nums"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor={`${uid}-line-rate-${line.id}`}
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Rate ({selectedCurrency.symbol})
                      </label>
                      <input
                        id={`${uid}-line-rate-${line.id}`}
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        value={line.rate}
                        onChange={(e) => updateLine(line.id, 'rate', e.target.value)}
                        className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 font-mono tabular-nums"
                      />
                    </div>

                    <div className="text-right pb-2">
                      <span className="block text-[11px] font-medium text-slate-500">Amount</span>
                      <span className="text-sm font-bold text-slate-950 font-mono tabular-nums">
                        {formatMoney(totals.lineTotals[index] ?? 0)}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={addLine}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg border border-dashed border-slate-400 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-slate-800 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4 text-emerald-700" aria-hidden="true" />
              <span>Add Line Item</span>
            </button>
          </fieldset>

          {/* Tax, Notes & Terms */}
          <fieldset className="space-y-3 pt-2 border-t border-slate-100">
            <legend className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
              Tax &amp; Notes
            </legend>
            <div className="max-w-[180px]">
              <label
                htmlFor={`${uid}-tax-rate`}
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Tax Rate (%)
              </label>
              <input
                id={`${uid}-tax-rate`}
                type="number"
                inputMode="decimal"
                min="0"
                max="100"
                step="any"
                value={taxRate}
                onChange={(e) => setTaxRate(e.target.value)}
                className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 font-mono tabular-nums"
              />
            </div>

            <div>
              <label
                htmlFor={`${uid}-notes`}
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Notes / Payment Instructions
              </label>
              <textarea
                id={`${uid}-notes`}
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 leading-snug"
              />
            </div>

            <div>
              <label
                htmlFor={`${uid}-terms`}
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Terms &amp; Warranty
              </label>
              <textarea
                id={`${uid}-terms`}
                rows={2}
                value={terms}
                onChange={(e) => setTerms(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 leading-snug"
              />
            </div>
          </fieldset>
        </section>

        {/* Live Printable Document Sheet */}
        <section
          aria-label="Live document preview"
          className="lg:col-span-6 lg:sticky lg:top-20"
        >
          <article
            id="printable-invoice"
            className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm space-y-6 text-slate-900"
          >
            {/* Header Row */}
            <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b-2 border-slate-900">
              <div className="space-y-1 min-w-0">
                <p className="text-lg font-extrabold text-slate-950 tracking-tight break-words">
                  {businessName.trim() || 'Your Business Name'}
                </p>
                <p className="text-xs text-slate-600 whitespace-pre-line leading-relaxed break-words">
                  {businessAddress.trim() || 'Business address'}
                </p>
              </div>
              <div className="text-left sm:text-right shrink-0 space-y-1">
                <p className="text-xl font-extrabold tracking-tight text-slate-950">
                  {preset.documentLabel}
                </p>
                <p className="text-xs font-mono font-semibold text-slate-700">
                  {preset.numberLabel} {documentNumber || '—'}
                </p>
              </div>
            </div>

            {/* Parties & Dates */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 text-xs">
              <div className="space-y-1">
                <p className="font-bold uppercase tracking-wider text-slate-500">
                  {preset.toHeading}
                </p>
                <p className="text-sm font-bold text-slate-950 break-words">
                  {recipientName.trim() || 'Client Name'}
                </p>
                <p className="text-slate-600 whitespace-pre-line leading-relaxed break-words">
                  {recipientAddress.trim() || 'Client address'}
                </p>
              </div>

              <dl className="space-y-1.5 sm:text-right">
                <div className="flex sm:justify-end gap-2">
                  <dt className="text-slate-500 font-medium">{preset.dateLabel}:</dt>
                  <dd className="font-mono font-semibold text-slate-900">{issueDate || '—'}</dd>
                </div>
                <div className="flex sm:justify-end gap-2">
                  <dt className="text-slate-500 font-medium">{preset.secondaryDateLabel}:</dt>
                  <dd className="font-mono font-semibold text-slate-900">{secondaryDate || '—'}</dd>
                </div>
                <div className="flex sm:justify-end gap-2">
                  <dt className="text-slate-500 font-medium">Currency:</dt>
                  <dd className="font-mono font-semibold text-slate-900">{selectedCurrency.code}</dd>
                </div>
              </dl>
            </div>

            {/* Line Items Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="border-y border-slate-300 text-slate-600 uppercase text-[11px] tracking-wider">
                    <th className="py-2.5 pr-3 font-bold">Description</th>
                    <th className="py-2.5 px-2 text-right font-bold">Qty</th>
                    <th className="py-2.5 px-2 text-right font-bold">Rate</th>
                    <th className="py-2.5 pl-2 text-right font-bold">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {lines.map((line, index) => (
                    <tr key={line.id} className="break-inside-avoid">
                      <td className="py-2.5 pr-3 text-slate-900 align-top break-words">
                        {line.description.trim() || `Item ${index + 1}`}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-700 align-top whitespace-nowrap">
                        {line.quantity}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-700 align-top whitespace-nowrap">
                        {formatMoney(line.rate)}
                      </td>
                      <td className="py-2.5 pl-2 text-right font-mono tabular-nums font-semibold text-slate-950 align-top whitespace-nowrap">
                        {formatMoney(totals.lineTotals[index] ?? 0)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Totals Summary (aria-live for WCAG 2.2 AA screen readers) */}
            <div className="flex justify-end">
              <div
                aria-live="polite"
                aria-atomic="true"
                className="w-full sm:w-72 space-y-1.5 text-xs sm:text-sm"
              >
                <div className="flex items-center justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">
                    {formatMoney(totals.subtotal)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-600">
                  <span>Tax ({totals.clampedTaxRate}%)</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">
                    {formatMoney(totals.taxAmount)}
                  </span>
                </div>
                <div className="flex items-center justify-between pt-2.5 mt-2 border-t-2 border-slate-900 text-base font-extrabold text-slate-950">
                  <span>{preset.totalLabel}</span>
                  <span className="font-mono tabular-nums">{formatMoney(totals.grandTotal)}</span>
                </div>
              </div>
            </div>

            {/* Notes & Terms */}
            {(notes.trim() || terms.trim()) && (
              <div className="grid grid-cols-1 gap-4 pt-4 border-t border-slate-200 text-xs text-slate-600">
                {notes.trim() && (
                  <div className="space-y-1">
                    <p className="font-bold uppercase tracking-wider text-slate-500">Notes</p>
                    <p className="whitespace-pre-line leading-relaxed break-words">{notes}</p>
                  </div>
                )}
                {terms.trim() && (
                  <div className="space-y-1">
                    <p className="font-bold uppercase tracking-wider text-slate-500">Terms</p>
                    <p className="whitespace-pre-line leading-relaxed break-words">{terms}</p>
                  </div>
                )}
              </div>
            )}
          </article>

          {/* Calm post-preview helper note */}
          <p className="no-print mt-3 text-xs text-slate-600 text-center">
            Tip: Inside your browser print dialog, pick <strong>Save as PDF</strong> and turn off
            headers &amp; footers for a crisp full-page document.
          </p>
        </section>
      </div>
    </div>
  );
}
