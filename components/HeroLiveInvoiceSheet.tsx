'use client';

import { useState, useMemo } from 'react';
import Link from 'next/link';
import { ArrowRight, Plus, Trash2 } from 'lucide-react';
import { BrandMark } from './BrandMark';

type MiniTemplate = 'classic' | 'minimal' | 'compact' | 'modern' | 'bold';

interface MiniCurrency {
  code: string;
  symbol: string;
  label: string;
}

const MINI_CURRENCIES: readonly MiniCurrency[] = [
  { code: 'USD', symbol: '$', label: 'USD $' },
  { code: 'CAD', symbol: 'CA$', label: 'CAD $' },
  { code: 'GBP', symbol: '£', label: 'GBP £' },
  { code: 'AUD', symbol: 'A$', label: 'AUD $' },
  { code: 'EUR', symbol: '€', label: 'EUR €' },
] as const;

const TEMPLATE_OPTIONS: { id: MiniTemplate; label: string; pro: boolean }[] = [
  { id: 'classic', label: 'Classic', pro: false },
  { id: 'minimal', label: 'Minimal', pro: false },
  { id: 'compact', label: 'Compact', pro: false },
  { id: 'modern', label: 'Modern', pro: true },
  { id: 'bold', label: 'Bold', pro: true },
];

interface MiniLineItem {
  id: string;
  description: string;
  qty: number;
  rate: number;
}

function fmtMoney(amount: number, symbol: string): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `${symbol}${safe.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function HeroLiveInvoiceSheet() {
  const [template, setTemplate] = useState<MiniTemplate>('minimal');
  const [currencyCode, setCurrencyCode] = useState('USD');
  const [fromName, setFromName] = useState('Northwind Design Studio');
  const [clientName, setClientName] = useState('Alder & Birch Builders');
  const [taxRate, setTaxRate] = useState(0);
  const [items, setItems] = useState<MiniLineItem[]>([
    { id: 'm1', description: 'Brand & Website Architecture', qty: 1, rate: 3200 },
    { id: 'm2', description: 'Print Collateral & Spec Sheet', qty: 10, rate: 105 },
  ]);

  const currency = useMemo(
    () => MINI_CURRENCIES.find((c) => c.code === currencyCode) ?? MINI_CURRENCIES[0],
    [currencyCode]
  );

  const safeTaxRate = useMemo(() => {
    const num = Number(taxRate);
    if (!Number.isFinite(num)) return 0;
    return Math.min(100, Math.max(0, num));
  }, [taxRate]);

  const subtotal = useMemo(
    () =>
      items.reduce(
        (sum, item) =>
          sum + Math.max(0, Number(item.qty) || 0) * Math.max(0, Number(item.rate) || 0),
        0
      ),
    [items]
  );
  const taxTotal = useMemo(() => subtotal * (safeTaxRate / 100), [subtotal, safeTaxRate]);
  const total = subtotal + taxTotal;

  const updateItem = (id: string, patch: Partial<MiniLineItem>) => {
    setItems((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const addItem = () => {
    setItems((prev) => [
      ...prev,
      { id: `m-${Date.now()}`, description: 'Consulting Session', qty: 1, rate: 250 },
    ]);
  };

  const removeItem = (id: string) => {
    setItems((prev) => (prev.length > 1 ? prev.filter((row) => row.id !== id) : prev));
  };

  const headerBarClass =
    template === 'bold'
      ? 'bg-[#112A1F] text-white'
      : template === 'modern'
        ? 'bg-[#EFF5F0] text-[#0D1912] border-t-4 border-[#112A1F]'
        : 'bg-white text-[#0D1912] border-b border-[#D4DFD7]';

  const isClassic = template === 'classic';
  const isCompact = template === 'compact';

  const builderHref = useMemo(() => {
    const params = new URLSearchParams();
    params.set('sp_currency', currencyCode);
    if (fromName.trim()) params.set('sp_from', fromName.trim());
    if (clientName.trim()) params.set('sp_client', clientName.trim());
    params.set('sp_template', template);
    if (safeTaxRate > 0) params.set('sp_tax', String(safeTaxRate));
    if (items[0]) {
      const firstQty = Math.max(0, Number(items[0].qty) || 0);
      const firstRate = Math.max(0, Number(items[0].rate) || 0);
      if (items[0].description.trim()) params.set('sp_desc', items[0].description.trim());
      if (firstQty > 0) params.set('sp_qty', String(firstQty));
      if (firstRate >= 0) params.set('sp_rate', String(firstRate));
    }
    const validItems = items
      .filter((row) => row.description.trim() || Math.max(0, Number(row.rate) || 0) > 0)
      .slice(0, 25)
      .map((row) => {
        const clampedQty = Math.max(0, Number(row.qty) || 0);
        const clampedRate = Math.max(0, Number(row.rate) || 0);
        return {
          description: row.description.trim() || 'Services rendered',
          quantity: clampedQty > 0 ? clampedQty : 1,
          unitType: 'item',
          unitPrice: clampedRate,
        };
      });
    if (validItems.length > 0) {
      params.set('sp_items', JSON.stringify(validItems));
    }
    params.set('sp_source', 'home_sheet');
    return `/builder?${params.toString()}`;
  }, [currencyCode, fromName, clientName, template, safeTaxRate, items]);

  return (
    <section
      aria-label="Interactive live invoice sheet preview"
      className="bg-[#EFF5F0] border-b border-[#D4DFD7] py-16 sm:py-20"
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-8">
          <div>
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#1A6E35] mb-2">
              Try it right on the sheet
            </p>
            <h2 className="font-display text-3xl sm:text-4xl font-extrabold tracking-[-0.035em] text-[#0D1912]">
              Click any field. Watch the total update.
            </h2>
            <p className="text-sm sm:text-base text-[#4A5D52] mt-2 max-w-xl">
              Test our direct-on-paper editor right here—no signup, no popup, no hidden forms. Switch templates or currencies, then open the full builder to export a crisp PDF.
            </p>
          </div>
          <Link
            href={builderHref}
            className="inline-flex items-center justify-center gap-2 self-start lg:self-auto px-5 h-11 rounded-full bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] text-sm font-bold transition-colors whitespace-nowrap"
          >
            <span>Open in Full Builder</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </div>

        {/* Control strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Invoice templates">
            {TEMPLATE_OPTIONS.map((opt) => {
              const active = template === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTemplate(opt.id)}
                  className={`inline-flex items-center gap-1.5 px-3 min-h-[44px] sm:min-h-[34px] rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#112A1F] text-[#9FE870] border-[#112A1F]'
                      : 'bg-white text-[#0D1912] border-[#D4DFD7] hover:border-[#112A1F]'
                  }`}
                >
                  <span>{opt.label}</span>
                  {opt.pro && (
                    <span
                      className={`font-mono text-[9px] font-bold px-1.5 py-0.5 rounded uppercase ${
                        active ? 'bg-[#9FE870] text-[#0B1F16]' : 'bg-[#EBF9E1] text-[#112A1F]'
                      }`}
                    >
                      Pro
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="hero-sheet-currency" className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#4A5D52]">
              Currency
            </label>
            <select
              id="hero-sheet-currency"
              value={currencyCode}
              onChange={(e) => setCurrencyCode(e.target.value)}
              className="min-h-[44px] sm:min-h-[34px] px-3 rounded-lg border border-[#D4DFD7] bg-white text-xs font-mono font-semibold text-[#0D1912]"
            >
              {MINI_CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Crisp white US-Letter live sheet on subtle dot mat */}
        <div className="bg-studio-mat border border-[#CDD9D0] rounded-2xl p-4 sm:p-8">
          <div className="max-w-3xl mx-auto bg-white rounded-md shadow-[0_18px_42px_rgba(11,31,22,0.12)] border border-[#D4DFD7] overflow-hidden">
            {/* Paper header */}
            <div className={`${headerBarClass} ${isCompact ? 'px-5 py-4' : 'px-6 sm:px-8 py-6'} flex flex-col sm:flex-row sm:items-start justify-between gap-4`}>
              <div className="flex items-center gap-3 min-w-0">
                <BrandMark variant={template === 'bold' ? 'dark' : 'light'} size={28} />
                <div className="min-w-0">
                  <label htmlFor="hero-from-name" className="sr-only">
                    Your business name
                  </label>
                  <input
                    id="hero-from-name"
                    type="text"
                    value={fromName}
                    onChange={(e) => setFromName(e.target.value)}
                    className={`w-full max-w-[280px] bg-transparent font-bold text-lg sm:text-xl tracking-[-0.02em] rounded px-1.5 -ml-1.5 focus:outline-2 focus:outline-[#9FE870] ${
                      isClassic ? 'font-serif text-2xl font-normal' : 'font-display'
                    } ${template === 'bold' ? 'text-white hover:bg-white/10' : 'text-[#0D1912] hover:bg-[#9FE870]/20'}`}
                  />
                  <p className={`font-mono text-[10px] mt-0.5 ${template === 'bold' ? 'text-[#CBE0D2]' : 'text-[#4A5D52]'}`}>
                    Direct Bank / ACH · $0.00 Platform Fee
                  </p>
                </div>
              </div>

              <div className="sm:text-right shrink-0">
                <p className={`font-mono text-[10px] uppercase tracking-[0.12em] ${template === 'bold' ? 'text-[#9FE870]' : 'text-[#4A5D52]'}`}>
                  Invoice
                </p>
                <p className={`font-mono text-base font-semibold tabular-nums mt-0.5 ${template === 'bold' ? 'text-white' : 'text-[#0D1912]'}`}>
                  #INV-2051
                </p>
              </div>
            </div>

            {/* Paper body */}
            <div className={isCompact ? 'p-5 space-y-4' : 'p-6 sm:p-8 space-y-6'}>
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E7EEE9] pb-4">
                <div className="flex-1 min-w-0">
                  <label htmlFor="hero-client-name" className="block font-mono text-[10px] uppercase tracking-[0.08em] text-[#4A5D52] mb-1">
                    Bill To
                  </label>
                  <input
                    id="hero-client-name"
                    type="text"
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    className="w-full max-w-sm bg-transparent font-semibold text-base text-[#0D1912] rounded px-1.5 -ml-1.5 py-0.5 hover:bg-[#9FE870]/20 focus:bg-[#F4FBEF] focus:outline-2 focus:outline-[#112A1F]"
                  />
                </div>
                <div className="flex items-center gap-4 font-mono text-[11px] text-[#4A5D52]">
                  <div>
                    <span className="block text-[9px] uppercase tracking-[0.08em]">Terms</span>
                    <span className="font-semibold text-[#0D1912]">Net 15</span>
                  </div>
                  <div>
                    <span className="block text-[9px] uppercase tracking-[0.08em]">Fee</span>
                    <span className="font-semibold text-[#1A6E35]">$0.00</span>
                  </div>
                </div>
              </div>

              {/* Editable line items */}
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[460px]">
                  <thead>
                    <tr className="border-b border-[#D4DFD7] font-mono text-[10px] uppercase tracking-[0.08em] text-[#4A5D52]">
                      <th className="py-2 pr-3 font-semibold">Description</th>
                      <th className="py-2 px-2 font-semibold w-20 text-right">Qty</th>
                      <th className="py-2 px-2 font-semibold w-28 text-right">Rate</th>
                      <th className="py-2 pl-2 font-semibold w-28 text-right">Amount</th>
                      <th className="py-2 w-8" aria-label="Remove row" />
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item) => {
                      const safeQty = Math.max(0, Number(item.qty) || 0);
                      const safeRate = Math.max(0, Number(item.rate) || 0);
                      const rowTotal = safeQty * safeRate;
                      return (
                        <tr key={item.id} className="border-b border-[#EFF5F0]">
                          <td className="py-2.5 pr-3">
                            <input
                              type="text"
                              aria-label="Line item description"
                              value={item.description}
                              onChange={(e) => updateItem(item.id, { description: e.target.value })}
                              className="w-full bg-transparent text-sm text-[#0D1912] rounded px-1.5 -ml-1.5 py-1 hover:bg-[#9FE870]/20 focus:bg-[#F4FBEF] focus:outline-2 focus:outline-[#112A1F]"
                            />
                          </td>
                          <td className="py-2.5 px-2">
                            <input
                              type="number"
                              min={0}
                              step="any"
                              aria-label="Quantity"
                              value={item.qty}
                              onChange={(e) => {
                                const parsed = e.target.value === '' ? 0 : Number(e.target.value);
                                updateItem(item.id, {
                                  qty: Number.isFinite(parsed) ? Math.max(0, parsed) : 0,
                                });
                              }}
                              className="w-full min-w-[64px] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none bg-transparent text-sm font-mono tabular-nums text-right text-[#0D1912] rounded px-1 py-1 hover:bg-[#9FE870]/20 focus:bg-[#F4FBEF] focus:outline-2 focus:outline-[#112A1F]"
                            />
                          </td>
                          <td className="py-2.5 px-2">
                            <input
                              type="number"
                              min={0}
                              step="any"
                              aria-label="Unit rate"
                              value={item.rate}
                              onChange={(e) => {
                                const parsed = e.target.value === '' ? 0 : Number(e.target.value);
                                updateItem(item.id, {
                                  rate: Number.isFinite(parsed) ? Math.max(0, parsed) : 0,
                                });
                              }}
                              className="w-full [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none bg-transparent text-sm font-mono tabular-nums text-right text-[#0D1912] rounded px-1 py-1 hover:bg-[#9FE870]/20 focus:bg-[#F4FBEF] focus:outline-2 focus:outline-[#112A1F]"
                            />
                          </td>
                          <td className="py-2.5 pl-2 font-mono text-sm font-semibold tabular-nums text-right text-[#0D1912]">
                            {fmtMoney(rowTotal, currency.symbol)}
                          </td>
                          <td className="py-2.5 pl-1 text-right">
                            <button
                              type="button"
                              onClick={() => removeItem(item.id)}
                              disabled={items.length <= 1}
                              aria-label="Remove line item"
                              className="inline-flex items-center justify-center w-7 h-7 rounded text-[#4A5D52] hover:text-[#B91C1C] hover:bg-[#FDECE9] disabled:opacity-30 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-5 pt-1">
                <button
                  type="button"
                  onClick={addItem}
                  className="inline-flex items-center gap-1.5 self-start px-3 min-h-[44px] sm:min-h-[34px] rounded-full border border-dashed border-[#8EA396] hover:border-[#112A1F] text-xs font-semibold text-[#0D1912] hover:bg-[#EFF5F0] transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Add line item
                </button>

                <div className="w-full sm:w-72 space-y-2 text-sm">
                  <div className="flex items-center justify-between text-[#4A5D52]">
                    <span>Subtotal</span>
                    <span className="font-mono tabular-nums font-medium text-[#0D1912]">
                      {fmtMoney(subtotal, currency.symbol)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[#4A5D52]">
                    <label htmlFor="hero-sheet-tax" className="inline-flex items-center gap-1.5">
                      <span>Tax (%)</span>
                      <input
                        id="hero-sheet-tax"
                        type="number"
                        min={0}
                        max={100}
                        step="0.5"
                        value={taxRate}
                        onChange={(e) => {
                          const parsed = e.target.value === '' ? 0 : Number(e.target.value);
                          setTaxRate(
                            Number.isFinite(parsed) ? Math.min(100, Math.max(0, parsed)) : 0
                          );
                        }}
                        className="w-16 min-w-[64px] min-h-[28px] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none px-1.5 py-1 border border-[#D4DFD7] rounded text-xs font-mono tabular-nums text-right text-[#0D1912] bg-white"
                      />
                    </label>
                    <span className="font-mono tabular-nums font-medium text-[#0D1912]">
                      {fmtMoney(taxTotal, currency.symbol)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-2.5 border-t-2 border-[#112A1F]">
                    <span className="font-mono text-xs uppercase tracking-[0.08em] font-bold text-[#0D1912]">
                      Total Due
                    </span>
                    <span className="font-mono text-lg font-bold tabular-nums text-[#112A1F] bg-[#9FE870]/45 px-2.5 py-0.5 rounded">
                      {fmtMoney(total, currency.symbol)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-5 flex flex-col sm:flex-row items-center justify-center gap-3 text-xs text-[#4A5D52]">
            <span>
              Interactive sample only. Changes are not stored until you open the full builder.
            </span>
            <Link
              href={builderHref}
              className="inline-flex items-center gap-1.5 min-h-[28px] font-bold text-[#112A1F] hover:text-[#1A6E35] underline underline-offset-4"
            >
              Continue Editing &amp; Download PDF
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
