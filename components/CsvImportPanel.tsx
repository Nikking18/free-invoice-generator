'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Package,
  UploadCloud,
  Users,
} from 'lucide-react';
import {
  autoMapCsvHeaders,
  buildCsvImport,
  buildSampleCsv,
  CSV_IMPORT_MAX_BYTES,
  CsvImportError,
  getCsvImportFields,
  parseCsvFile,
  type CsvColumnMapping,
  type CsvImportKind,
  type CsvParsedFile,
} from '../lib/csvImport';
import type { ImportBackupInput } from '../lib/repo/types';
import type { Client, Invoice, ReusableItem } from '../lib/types';

interface CsvImportPanelProps {
  clients: Client[];
  items: ReusableItem[];
  invoices: Invoice[];
  defaultCurrency: string;
  /** Resolves true when the merge import succeeded (the panel then resets). */
  onImport: (data: ImportBackupInput) => Promise<boolean>;
}

const KIND_OPTIONS: ReadonlyArray<{
  kind: CsvImportKind;
  label: string;
  noun: [string, string];
  hint: string;
  icon: typeof Users;
}> = [
  { kind: 'clients', label: 'Clients', noun: ['client', 'clients'], hint: 'Names, emails, phones & addresses', icon: Users },
  { kind: 'items', label: 'Saved Items', noun: ['item', 'items'], hint: 'Products & services with prices', icon: Package },
  { kind: 'invoices', label: 'Past Invoices', noun: ['invoice', 'invoices'], hint: 'One row per line item', icon: FileText },
];

const READ_ERROR = 'We couldn’t read this file. Save it from your spreadsheet app as CSV (UTF-8) and try again.';

export function CsvImportPanel({ clients, items, invoices, defaultCurrency, onImport }: CsvImportPanelProps) {
  const [kind, setKind] = useState<CsvImportKind>('clients');
  const [file, setFile] = useState<{ name: string; parsed: CsvParsedFile } | null>(null);
  const [mapping, setMapping] = useState<CsvColumnMapping>({});
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [showMapping, setShowMapping] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const activeOption = KIND_OPTIONS.find((o) => o.kind === kind) ?? KIND_OPTIONS[0];
  const fields = getCsvImportFields(kind);

  const result = useMemo(
    () =>
      file
        ? buildCsvImport(kind, file.parsed, mapping, {
            defaultCurrency,
            existingClients: clients,
            existingItems: items,
            existingInvoiceNumbers: invoices.map((inv) => inv.invoiceNumber),
          })
        : null,
    [clients, defaultCurrency, file, invoices, items, kind, mapping]
  );

  const resetFile = () => {
    setFile(null);
    setMapping({});
    setError(null);
  };

  const handleKindChange = (next: CsvImportKind) => {
    setKind(next);
    if (file) setMapping(autoMapCsvHeaders(next, file.parsed.headers));
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    e.target.value = '';
    if (!selected) return;
    setError(null);
    if (selected.size > CSV_IMPORT_MAX_BYTES) {
      resetFile();
      setError('This file is larger than 2 MB. Split it into smaller files and import them one at a time.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = parseCsvFile(String(reader.result ?? ''));
        setFile({ name: selected.name, parsed });
        setMapping(autoMapCsvHeaders(kind, parsed.headers));
        setShowMapping(false);
      } catch (err) {
        setFile(null);
        setMapping({});
        setError(err instanceof CsvImportError ? err.message : READ_ERROR);
      }
    };
    reader.onerror = () => {
      setFile(null);
      setError(READ_ERROR);
    };
    reader.readAsText(selected);
  };

  const handleDownloadSample = () => {
    const blob = new Blob([buildSampleCsv(kind)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `egretbill-${kind}-sample.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImport = async () => {
    if (!result || result.readyCount === 0 || importing) return;
    setImporting(true);
    try {
      const ok = await onImport(result.data);
      if (ok) resetFile();
    } finally {
      setImporting(false);
    }
  };

  const readyNoun = result?.readyCount === 1 ? activeOption.noun[0] : activeOption.noun[1];
  const matchedCount = fields.filter((f) => (mapping[f.key] ?? -1) >= 0).length;
  const mappingOpen = showMapping || (result?.missingRequired.length ?? 0) > 0;

  return (
    <section
      aria-labelledby="csv-import-title"
      className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
    >
      <div className="flex items-start gap-3 border-b border-slate-100 pb-4">
        <div className="w-9 h-9 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
          <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h2 id="csv-import-title" className="text-sm font-bold text-slate-900">
            Import from Spreadsheet (CSV)
          </h2>
          <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
            Switching from QuickBooks, FreshBooks, Wave, Xero, Harvest, or Excel? Bring over your clients, saved items, or
            past invoices in about a minute. Everything is checked right here in your browser — nothing is saved until you
            click Import.
          </p>
        </div>
      </div>

      {/* Step 1 — What are you importing? */}
      <fieldset className="space-y-2.5 min-w-0">
        <legend className="text-xs font-bold text-slate-900 mb-2.5">1. What are you importing?</legend>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {KIND_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = kind === opt.kind;
            return (
              <label
                key={opt.kind}
                className={`relative block cursor-pointer rounded-lg border px-3 py-2.5 transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-slate-900 ${
                  active ? 'border-slate-900 bg-slate-50 ring-1 ring-slate-900' : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <input
                  type="radio"
                  name="csv-import-kind"
                  value={opt.kind}
                  checked={active}
                  onChange={() => handleKindChange(opt.kind)}
                  className="sr-only"
                />
                <span className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                  <Icon className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
                  {opt.label}
                </span>
                <span className="block text-[11px] text-slate-500 mt-0.5">{opt.hint}</span>
              </label>
            );
          })}
        </div>
        <button
          type="button"
          onClick={handleDownloadSample}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Download Sample CSV ({activeOption.label})</span>
        </button>
      </fieldset>

      {/* Step 2 — Upload */}
      <div className="space-y-2.5">
        <h3 className="text-xs font-bold text-slate-900">2. Upload your CSV file</h3>
        <input
          ref={inputRef}
          id="csv-import-file"
          type="file"
          accept=".csv,text/csv"
          onChange={handleFileSelect}
          className="hidden"
          aria-describedby="csv-import-file-hint"
        />
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors cursor-pointer"
          >
            <UploadCloud className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{file ? 'Choose a Different File' : 'Choose CSV File'}</span>
          </button>
          {file && (
            <span className="text-[11px] text-slate-600 truncate min-w-0">
              {file.name} · {file.parsed.rows.length} {file.parsed.rows.length === 1 ? 'row' : 'rows'}
            </span>
          )}
        </div>
        <p id="csv-import-file-hint" className="text-[11px] text-slate-500 leading-relaxed">
          Up to 500 rows and 2 MB per file. In Excel or Google Sheets, choose Save As / Download → CSV (UTF-8).
        </p>
        {error && (
          <p role="alert" className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-900">
            {error}
          </p>
        )}
      </div>

      {file && result && (
        <div className="space-y-4">
          <fieldset className="space-y-2 min-w-0">
            <legend className="text-xs font-bold text-slate-900">Match your columns</legend>
            <button
              type="button"
              onClick={() => setShowMapping((open) => !open)}
              aria-expanded={mappingOpen}
              aria-controls="csv-column-mapping"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[44px] sm:min-h-0 text-[11px] font-semibold text-slate-800 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#112A1F]"
            >
              {matchedCount} matched · {fields.length - matchedCount} optional (edit mapping)
            </button>
            {mappingOpen && (
            <div id="csv-column-mapping" className="space-y-2">
            <p className="text-[11px] text-slate-500">
              We matched what we could. Change any dropdown if a column landed in the wrong place.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
              {fields.map((field) => (
                <div key={field.key} className="min-w-0">
                  <label htmlFor={`csv-map-${field.key}`} className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {field.label}
                    {field.required && (
                      <span className="text-rose-600" aria-hidden="true">
                        {' '}
                        *
                      </span>
                    )}
                  </label>
                  <select
                    id={`csv-map-${field.key}`}
                    value={mapping[field.key] ?? -1}
                    onChange={(e) => setMapping((prev) => ({ ...prev, [field.key]: Number(e.target.value) }))}
                    aria-required={field.required ? true : undefined}
                    className="w-full min-w-0 text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-2 text-slate-800 focus:border-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#112A1F] focus-visible:ring-offset-2"
                  >
                    <option value={-1}>— Not imported —</option>
                    {file.parsed.headers.map((header, idx) => (
                      <option key={idx} value={idx}>
                        {header || `Column ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
            </div>
            )}
          </fieldset>

          <div className="space-y-2.5">
            <p className="text-xs text-slate-700" aria-live="polite">
              <strong className="text-slate-900">{result.readyCount}</strong> {readyNoun} ready to import ·{' '}
              {result.totalRows} {result.totalRows === 1 ? 'row' : 'rows'} found
              {result.skippedRows > 0 ? ` · ${result.skippedRows} skipped` : ''}
            </p>

            {result.preview.rows.length > 0 && (
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left text-[11px]">
                  <caption className="sr-only">Preview of the first {result.preview.rows.length} records</caption>
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      {result.preview.columns.map((col) => (
                        <th key={col} scope="col" className="px-2.5 py-2 font-semibold text-slate-700 whitespace-nowrap">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {result.preview.rows.map((row, rowIdx) => (
                      <tr key={rowIdx}>
                        {row.map((cell, cellIdx) => (
                          <td key={cellIdx} className="px-2.5 py-1.5 text-slate-800 max-w-[220px] truncate">
                            {cell || '—'}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {result.warnings.length > 0 && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 text-xs space-y-1 leading-relaxed">
                <p className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" aria-hidden="true" />
                  <span>Notes before you import</span>
                </p>
                <ul className="list-disc list-inside space-y-0.5 text-[11px] text-amber-900 break-words">
                  {result.warnings.slice(0, 8).map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
                {result.warnings.length > 8 && (
                  <p className="text-[11px] text-amber-900">…plus {result.warnings.length - 8} more notes.</p>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Step 3 — Import */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-100">
        <div className="min-w-0">
          <h3 className="text-xs font-bold text-slate-900">3. Import into your workspace</h3>
          <p className="text-[11px] text-slate-500 leading-relaxed mt-0.5">
            Imported records are added next to what you already have — nothing is overwritten, and imported invoices never
            send reminder emails on their own.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleImport()}
          disabled={!result || result.readyCount === 0 || importing}
          className="shrink-0 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg shadow-xs transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          {importing ? (
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          ) : (
            <UploadCloud className="w-4 h-4" aria-hidden="true" />
          )}
          <span>{importing ? 'Importing...' : 'Import into Workspace'}</span>
        </button>
      </div>
    </section>
  );
}
