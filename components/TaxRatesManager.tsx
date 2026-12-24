'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Archive, Check, Loader2, Percent, Plus, Star, AlertCircle } from 'lucide-react';
import {
  TAX_RATE_PRESETS,
  TAX_RATE_TYPES,
  TAX_TYPE_LABELS,
  formatTaxRatePercent,
  type TaxRatePreset,
  type TaxRateType,
} from '../lib/taxRatePresets';

export interface TaxRateItem {
  id: string;
  name: string;
  regionCode: string;
  rateBps: number;
  ratePpm: number;
  ratePercent: number;
  taxType: TaxRateType;
  statutoryNote: string;
  isDefault: boolean;
  archivedAt: string | null;
}

export interface TaxRatesManagerProps {
  mode?: 'guest' | 'cloud';
  role?: string;
  canEdit?: boolean;
}

const INPUT_CLS =
  'w-full rounded-lg border border-slate-200 bg-white text-slate-900 px-3 py-2 text-xs focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10';
const LABEL_CLS = 'block text-[11px] font-semibold text-slate-600 mb-1';

export function TaxRatesManager({
  mode = 'cloud',
  role = 'viewer',
  canEdit,
}: TaxRatesManagerProps) {
  const editable =
    mode === 'cloud' &&
    (canEdit ?? (role === 'owner' || role === 'admin' || role === 'accountant'));

  const [rates, setRates] = useState<TaxRateItem[]>([]);
  const [loading, setLoading] = useState(mode === 'cloud');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [regionCode, setRegionCode] = useState('');
  const [ratePercent, setRatePercent] = useState('');
  const [taxType, setTaxType] = useState<TaxRateType>('standard');
  const [statutoryNote, setStatutoryNote] = useState('');
  const [isDefault, setIsDefault] = useState(false);

  const fetchRates = useCallback(async () => {
    if (mode !== 'cloud') return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/tax-rates', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.message || 'Failed to load tax rates.');
      }
      setRates(Array.isArray(data.taxRates) ? data.taxRates : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load tax rates.');
    } finally {
      setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    if (mode !== 'cloud') return;
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/v1/tax-rates', { cache: 'no-store' });
        const data = await res.json();
        if (!active) return;
        if (!res.ok) {
          throw new Error(data?.message || 'Failed to load tax rates.');
        }
        setRates(Array.isArray(data.taxRates) ? data.taxRates : []);
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load tax rates.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [mode]);

  const handleAddPreset = async (preset: TaxRatePreset) => {
    if (!editable) return;
    setBusyId(`preset:${preset.id}`);
    setError(null);
    try {
      const res = await fetch('/api/v1/tax-rates', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: preset.name,
          regionCode: preset.regionCode,
          rateBps: preset.rateBps,
          ratePpm: preset.ratePpm,
          taxType: preset.taxType,
          statutoryNote: preset.statutoryNote,
          isDefault: rates.length === 0,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.message || 'Could not add tax rate preset.');
      }
      await fetchRates();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add tax rate preset.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editable) return;

    const parsedPct = Number(ratePercent);
    if (!name.trim() || !Number.isFinite(parsedPct) || parsedPct < 0 || parsedPct > 100) {
      setError('Enter a name and a valid tax rate percentage between 0 and 100.');
      return;
    }

    setBusyId('create');
    setError(null);
    try {
      const res = await fetch('/api/v1/tax-rates', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          regionCode: regionCode.trim().toUpperCase(),
          ratePercent: parsedPct,
          taxType,
          statutoryNote: statutoryNote.trim(),
          isDefault,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.message || 'Could not create tax rate.');
      }
      setName('');
      setRegionCode('');
      setRatePercent('');
      setTaxType('standard');
      setStatutoryNote('');
      setIsDefault(false);
      await fetchRates();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create tax rate.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSetDefault = async (id: string) => {
    if (!editable) return;
    setBusyId(`default:${id}`);
    setError(null);
    try {
      const res = await fetch(`/api/v1/tax-rates/${id}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ isDefault: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.message || 'Could not update default tax rate.');
      }
      await fetchRates();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update default tax rate.');
    } finally {
      setBusyId(null);
    }
  };

  const handleArchive = async (id: string) => {
    if (!editable) return;
    setBusyId(`archive:${id}`);
    setError(null);
    try {
      const res = await fetch(`/api/v1/tax-rates/${id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.message || 'Could not archive tax rate.');
      }
      await fetchRates();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not archive tax rate.');
    } finally {
      setBusyId(null);
    }
  };

  const hasPreset = (preset: TaxRatePreset) =>
    rates.some(
      (r) =>
        r.name.toLowerCase() === preset.name.toLowerCase() &&
        r.regionCode.toUpperCase() === preset.regionCode.toUpperCase()
    );

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Percent className="w-4 h-4 text-slate-700" />
            <h3 className="text-sm font-semibold text-slate-900">Tax Rate Library</h3>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Reusable regional tax rates and statutory notes. Archiving preserves issued invoice snapshots.
          </p>
        </div>
        {!editable && mode === 'cloud' && (
          <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
            Read-only
          </span>
        )}
      </div>

      {mode === 'guest' && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
          Sign in to save reusable workspace tax rates across invoices. Common presets are shown below for reference.
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <div className="space-y-2">
        <div className="text-[11px] font-semibold text-slate-600">Quick-add regional presets</div>
        <div className="flex flex-wrap gap-2">
          {TAX_RATE_PRESETS.map((preset) => {
            const added = hasPreset(preset);
            const busy = busyId === `preset:${preset.id}`;
            return (
              <button
                key={preset.id}
                type="button"
                disabled={!editable || added || busyId !== null}
                onClick={() => void handleAddPreset(preset)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 hover:border-slate-300 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                title={preset.statutoryNote}
              >
                {busy ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : added ? (
                  <Check className="w-3 h-3 text-emerald-600" />
                ) : (
                  <Plus className="w-3 h-3" />
                )}
                <span>{preset.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {mode === 'cloud' && (
        <div className="space-y-2">
          <div className="text-[11px] font-semibold text-slate-600">Saved rates</div>
          {loading ? (
            <div className="flex items-center gap-2 text-xs text-slate-500 py-4">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading tax rates…
            </div>
          ) : rates.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500">
              No saved tax rates yet. Use a preset above or add a custom rate below.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {rates.map((rate) => (
                <div
                  key={rate.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-3.5 py-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-slate-900">{rate.name}</span>
                      <span className="text-xs font-mono text-slate-700">
                        {formatTaxRatePercent(rate.rateBps, rate.ratePpm)}
                      </span>
                      {rate.regionCode && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                          {rate.regionCode}
                        </span>
                      )}
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                        {TAX_TYPE_LABELS[rate.taxType] ?? rate.taxType}
                      </span>
                      {rate.isDefault && (
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                          <Star className="w-2.5 h-2.5 fill-emerald-600" />
                          Default
                        </span>
                      )}
                    </div>
                    {rate.statutoryNote && (
                      <p className="text-[11px] text-slate-500 truncate">{rate.statutoryNote}</p>
                    )}
                  </div>

                  {editable && (
                    <div className="flex items-center gap-2 shrink-0">
                      {!rate.isDefault && (
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => void handleSetDefault(rate.id)}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          {busyId === `default:${rate.id}` ? 'Saving…' : 'Set default'}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => void handleArchive(rate.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:text-rose-700 hover:border-rose-200 hover:bg-rose-50 disabled:opacity-50"
                        aria-label={`Archive ${rate.name}`}
                      >
                        <Archive className="w-3 h-3" />
                        <span>Archive</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {editable && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3"
        >
          <div className="text-[11px] font-semibold text-slate-700">Add custom tax rate</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label htmlFor="tax-rate-name" className={LABEL_CLS}>
                Name
              </label>
              <input
                id="tax-rate-name"
                type="text"
                required
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. BC PST"
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label htmlFor="tax-rate-region" className={LABEL_CLS}>
                Region code
              </label>
              <input
                id="tax-rate-region"
                type="text"
                maxLength={16}
                value={regionCode}
                onChange={(e) => setRegionCode(e.target.value)}
                placeholder="e.g. CA-BC"
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label htmlFor="tax-rate-percent" className={LABEL_CLS}>
                Rate (%)
              </label>
              <input
                id="tax-rate-percent"
                type="number"
                required
                min={0}
                max={100}
                step="0.0001"
                value={ratePercent}
                onChange={(e) => setRatePercent(e.target.value)}
                placeholder="e.g. 9.975"
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label htmlFor="tax-rate-type" className={LABEL_CLS}>
                Tax type
              </label>
              <select
                id="tax-rate-type"
                value={taxType}
                onChange={(e) => setTaxType(e.target.value as TaxRateType)}
                className={INPUT_CLS}
              >
                {TAX_RATE_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {TAX_TYPE_LABELS[type]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="tax-rate-note" className={LABEL_CLS}>
              Statutory note (optional, plain text)
            </label>
            <input
              id="tax-rate-note"
              type="text"
              maxLength={500}
              value={statutoryNote}
              onChange={(e) => setStatutoryNote(e.target.value)}
              placeholder="Shown as tax exemption or statutory reference on invoices"
              className={INPUT_CLS}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
                className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
              />
              Set as default workspace tax rate
            </label>

            <button
              type="submit"
              disabled={busyId !== null}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {busyId === 'create' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Plus className="w-3.5 h-3.5" />
              )}
              <span>Add tax rate</span>
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
