'use client';

import { useEffect, useMemo, useState } from 'react';
import { Check, ClipboardPaste, ShieldCheck, Sparkles, X } from 'lucide-react';
import { parseSmartPasteText, type SmartPasteResult } from '../lib/smartPasteParser';

interface SmartPasteModalProps {
  open: boolean;
  onClose: () => void;
  onApply: (result: SmartPasteResult) => void;
}

const SAMPLE_CONTRACTOR_EMAIL = `From: Mike Carter <mike@harborviewplumbing.example>
Phone: (416) 555-0194
Address: 214 Queen St W, Suite 300
Toronto, ON M5V 1Z4
PO #4821
Currency: CAD
HST 13%
Net 15

- 5 hrs @ $120/hr - Kitchen sink rough-in & valve replacement
- Emergency service call-out - $185.00`;

const SAMPLE_FREELANCE_SCOPE = `Client: Sarah Chen <sarah@northstarstudio.example>
Phone: +44 20 7946 0958
VAT 20%
Terms: Net 30

Website audit: £450
Landing page copy & wireframes (3 x £160)`;

type ToggleKey =
  | 'clientName'
  | 'clientEmail'
  | 'clientPhone'
  | 'clientAddress'
  | 'poNumber'
  | 'currencyCode'
  | 'taxRate'
  | 'paymentTerms'
  | 'lineItems';

const DEFAULT_ENABLED: Record<ToggleKey, boolean> = {
  clientName: true,
  clientEmail: true,
  clientPhone: true,
  clientAddress: true,
  poNumber: true,
  currencyCode: true,
  taxRate: true,
  paymentTerms: true,
  lineItems: true,
};

export function SmartPasteModal({ open, onClose, onApply }: SmartPasteModalProps) {
  const [rawText, setRawText] = useState('');
  const [enabled, setEnabled] = useState<Record<ToggleKey, boolean>>(DEFAULT_ENABLED);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const parsed = useMemo(() => parseSmartPasteText(rawText), [rawText]);

  if (!open) return null;

  const detectedEntries: Array<{ key: ToggleKey; label: string; preview: string }> = [];
  if (parsed.clientName) {
    detectedEntries.push({ key: 'clientName', label: 'Client Name', preview: parsed.clientName });
  }
  if (parsed.clientEmail) {
    detectedEntries.push({ key: 'clientEmail', label: 'Client Email', preview: parsed.clientEmail });
  }
  if (parsed.clientPhone) {
    detectedEntries.push({ key: 'clientPhone', label: 'Phone', preview: parsed.clientPhone });
  }
  if (parsed.clientAddress) {
    detectedEntries.push({
      key: 'clientAddress',
      label: 'Address',
      preview: parsed.clientAddress.replace(/\n/g, ', '),
    });
  }
  if (parsed.poNumber) {
    detectedEntries.push({ key: 'poNumber', label: 'PO Number', preview: parsed.poNumber });
  }
  if (parsed.currencyCode) {
    detectedEntries.push({ key: 'currencyCode', label: 'Currency', preview: parsed.currencyCode });
  }
  if (parsed.taxRate !== undefined) {
    detectedEntries.push({ key: 'taxRate', label: 'Tax Rate', preview: `${parsed.taxRate}%` });
  }
  if (parsed.paymentTerms) {
    detectedEntries.push({ key: 'paymentTerms', label: 'Payment Terms', preview: parsed.paymentTerms });
  }
  if (parsed.lineItems.length > 0) {
    const summary = parsed.lineItems
      .map((item) => `${item.description} (${item.quantity} × ${item.unitPrice})`)
      .join(' · ');
    detectedEntries.push({
      key: 'lineItems',
      label: `Line Items (${parsed.lineItems.length})`,
      preview: summary,
    });
  }

  const selectedCount = detectedEntries.filter((e) => enabled[e.key]).length;

  function toggleField(key: ToggleKey) {
    setEnabled((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function handleApply() {
    const filtered: SmartPasteResult = {
      ...(enabled.clientName && parsed.clientName ? { clientName: parsed.clientName } : {}),
      ...(enabled.clientEmail && parsed.clientEmail ? { clientEmail: parsed.clientEmail } : {}),
      ...(enabled.clientPhone && parsed.clientPhone ? { clientPhone: parsed.clientPhone } : {}),
      ...(enabled.clientAddress && parsed.clientAddress ? { clientAddress: parsed.clientAddress } : {}),
      ...(enabled.poNumber && parsed.poNumber ? { poNumber: parsed.poNumber } : {}),
      ...(enabled.currencyCode && parsed.currencyCode ? { currencyCode: parsed.currencyCode } : {}),
      ...(enabled.taxRate && parsed.taxRate !== undefined ? { taxRate: parsed.taxRate } : {}),
      ...(enabled.paymentTerms && parsed.paymentTerms ? { paymentTerms: parsed.paymentTerms } : {}),
      lineItems: enabled.lineItems ? parsed.lineItems : [],
      matchedFieldCount: selectedCount,
    };
    onApply(filtered);
    setRawText('');
    setEnabled(DEFAULT_ENABLED);
    onClose();
  }

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="smart-paste-title"
        className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-800 inline-flex items-center justify-center shrink-0">
              <ClipboardPaste className="w-4 h-4" aria-hidden="true" />
            </span>
            <div>
              <h2 id="smart-paste-title" className="text-sm font-bold text-slate-950">
                Smart Paste to Invoice
              </h2>
              <p className="text-[11px] text-slate-600">
                Auto-fill client details, tax, PO #, and line items from any copied message.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Smart Paste modal"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          <div className="flex items-start gap-2 rounded-xl bg-emerald-50/80 border border-emerald-200 px-3.5 py-2.5 text-[11px] text-emerald-950">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Paste an email, WhatsApp message, Upwork scope, or client signature.{' '}
              <strong>Everything parses locally in your browser</strong> — nothing is sent to
              external AI.
            </span>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="smart-paste-input" className="text-xs font-semibold text-slate-800">
                Paste message text
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setRawText(SAMPLE_CONTRACTOR_EMAIL);
                    setEnabled(DEFAULT_ENABLED);
                  }}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer"
                >
                  Try Contractor Email
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRawText(SAMPLE_FREELANCE_SCOPE);
                    setEnabled(DEFAULT_ENABLED);
                  }}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer"
                >
                  Try Freelance Scope
                </button>
              </div>
            </div>
            <textarea
              id="smart-paste-input"
              rows={6}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={`Example:\nFrom: Sarah Chen <sarah@northstar.co>\nPO #4821 · HST 13%\n5 hrs @ $120/hr - Kitchen rewiring`}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-mono leading-relaxed text-slate-900 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 resize-y"
            />
          </div>

          {detectedEntries.length > 0 ? (
            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-900 inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                <span>Detected fields (uncheck anything to skip)</span>
              </p>
              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {detectedEntries.map((entry) => (
                  <li key={entry.key}>
                    <label className="flex items-start gap-3 px-3.5 py-2.5 hover:bg-slate-50 cursor-pointer text-xs">
                      <input
                        type="checkbox"
                        checked={enabled[entry.key]}
                        onChange={() => toggleField(entry.key)}
                        className="mt-0.5 rounded border-slate-300 text-emerald-700 focus:ring-emerald-700"
                      />
                      <div className="min-w-0 flex-1">
                        <span className="font-semibold text-slate-900">{entry.label}: </span>
                        <span className="text-slate-600 break-words">{entry.preview}</span>
                      </div>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          ) : rawText.trim().length > 0 ? (
            <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
              No structured fields detected yet. Try adding a line like{' '}
              <code className="font-mono text-[11px] bg-white px-1 rounded border border-slate-200">
                5 hrs @ $120/hr - Design
              </code>{' '}
              or click one of the sample buttons above.
            </p>
          ) : null}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/70 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={selectedCount === 0}
            onClick={handleApply}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#047857] hover:bg-[#065F46] disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold transition-colors cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Apply to Invoice ({selectedCount})</span>
          </button>
        </div>
      </div>
    </div>
  );
}
