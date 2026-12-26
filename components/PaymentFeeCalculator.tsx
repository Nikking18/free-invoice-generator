'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Calculator, CheckCircle2, ShieldCheck } from 'lucide-react';
import {
  CALCULATOR_CURRENCIES,
  FEE_PRESETS,
  calculateFeeSavings,
  formatCalcCurrency,
  type CalculatorCurrency,
  type FeePreset,
} from '../lib/feeCalculator';

export function PaymentFeeCalculator() {
  const [currencyCode, setCurrencyCode] = useState<CalculatorCurrency['code']>('USD');
  const [activePresetId, setActivePresetId] = useState<FeePreset['id'] | 'custom'>('high_fee');
  const [annualRevenue, setAnnualRevenue] = useState<number>(60000);
  const [avgInvoiceAmount, setAvgInvoiceAmount] = useState<number>(1500);
  const [percentRate, setPercentRate] = useState<number>(3.5);
  const [flatFee, setFlatFee] = useState<number>(0);

  const currency = useMemo(
    () => CALCULATOR_CURRENCIES.find((c) => c.code === currencyCode) ?? CALCULATOR_CURRENCIES[0],
    [currencyCode]
  );

  const result = useMemo(
    () =>
      calculateFeeSavings({
        annualRevenue,
        avgInvoiceAmount,
        percentRate,
        flatFee,
      }),
    [annualRevenue, avgInvoiceAmount, percentRate, flatFee]
  );

  function selectPreset(preset: FeePreset) {
    setActivePresetId(preset.id);
    setPercentRate(preset.percentRate);
    setFlatFee(preset.flatFee);
  }

  return (
    <section
      aria-label="Invoice payment fee savings calculator"
      className="bg-white border border-[#D4DFD7] rounded-2xl shadow-sm overflow-hidden"
    >
      <div className="grid grid-cols-1 lg:grid-cols-12">
        {/* Controls Column */}
        <div className="lg:col-span-7 p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-wider text-[#1A6E35]">
              <Calculator className="w-4 h-4" aria-hidden="true" />
              <span>Your Annual Billing Numbers</span>
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="fee-calc-currency" className="font-mono text-[10.5px] font-semibold text-[#4A5D52]">
                Currency
              </label>
              <select
                id="fee-calc-currency"
                value={currencyCode}
                onChange={(e) => setCurrencyCode(e.target.value as CalculatorCurrency['code'])}
                className="rounded-lg border border-[#D4DFD7] bg-white px-2.5 py-1.5 text-xs font-mono font-semibold text-[#0D1912] focus:outline-none focus:border-[#112A1F] focus:ring-2 focus:ring-[#9FE870]/45"
              >
                {CALCULATOR_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Annual Revenue */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="fee-calc-revenue" className="text-xs sm:text-sm font-bold text-slate-900">
                Annual Invoiced Revenue
              </label>
              <div className="relative w-36">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-500">
                  {currency.symbol}
                </span>
                <input
                  id="fee-calc-revenue"
                  type="number"
                  min={0}
                  max={10000000}
                  step={1000}
                  value={annualRevenue}
                  onChange={(e) => setAnnualRevenue(Number(e.target.value) || 0)}
                  className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-right text-sm font-mono font-bold tabular-nums text-slate-900 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
                />
              </div>
            </div>
            <label htmlFor="fee-calc-revenue-slider" className="sr-only">
              Adjust annual invoiced revenue slider
            </label>
            <input
              id="fee-calc-revenue-slider"
              type="range"
              min={5000}
              max={500000}
              step={5000}
              value={Math.min(500000, Math.max(5000, annualRevenue))}
              onChange={(e) => setAnnualRevenue(Number(e.target.value))}
              className="w-full accent-[#112A1F] cursor-pointer"
            />
            <div className="flex justify-between text-[11px] font-mono text-slate-500">
              <span>{currency.symbol}5,000</span>
              <span>{currency.symbol}100,000</span>
              <span>{currency.symbol}250,000</span>
              <span>{currency.symbol}500,000+</span>
            </div>
          </div>

          {/* Preset Fee Rates */}
          <div className="space-y-2">
            <p className="text-xs sm:text-sm font-bold text-slate-900">
              Typical Percentage Fee Preset
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {FEE_PRESETS.map((preset) => {
                const active = activePresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => selectPreset(preset)}
                    className={`rounded-xl border px-3 py-2.5 text-left text-xs transition-colors cursor-pointer ${
                      active
                        ? 'border-[#112A1F] bg-[#EBF9E1] text-[#0D1912] font-semibold'
                        : 'border-[#D4DFD7] bg-white text-[#4A5D52] hover:border-[#112A1F]/60'
                    }`}
                  >
                    <span className="block font-bold">{preset.shortLabel}</span>
                    <span className="block text-[11px] text-slate-500 mt-0.5">
                      {preset.label.split(' (')[0]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Fine-Tune Inputs */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="fee-calc-avg-invoice" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Avg. Invoice ({currency.code})
              </label>
              <input
                id="fee-calc-avg-invoice"
                type="number"
                min={1}
                max={10000000}
                step={50}
                value={avgInvoiceAmount}
                onChange={(e) => setAvgInvoiceAmount(Number(e.target.value) || 1)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
              />
            </div>

            <div>
              <label htmlFor="fee-calc-percent" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Fee Rate (%)
              </label>
              <input
                id="fee-calc-percent"
                type="number"
                min={0}
                max={25}
                step={0.05}
                value={percentRate}
                onChange={(e) => {
                  setActivePresetId('custom');
                  setPercentRate(Number(e.target.value) || 0);
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
              />
            </div>

            <div>
              <label htmlFor="fee-calc-flat" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Fixed Fee / Invoice
              </label>
              <input
                id="fee-calc-flat"
                type="number"
                min={0}
                max={100}
                step={0.05}
                value={flatFee}
                onChange={(e) => {
                  setActivePresetId('custom');
                  setFlatFee(Number(e.target.value) || 0);
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
              />
            </div>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed bg-slate-50 border border-slate-200 rounded-xl p-3.5">
            <strong>How Free Invoice keeps it at 0%:</strong> Put your own bank transfer details
            (ACH, Interac e-Transfer, Faster Payments, PayID, or wire) as the primary option, and
            paste your preferred checkout URL into the <strong>Payment Link</strong> field. Free
            Invoice charges <strong>0% platform fees</strong> and never holds your payouts. Any
            fee charged by your own bank or external processor still applies directly.
          </p>
        </div>

        {/* Live Result Column — Deep Forest Volt Ledger */}
        <div
          aria-live="polite"
          className="lg:col-span-5 bg-[#112A1F] text-white p-6 sm:p-8 flex flex-col justify-between gap-6"
        >
          <div className="space-y-5">
            <div className="inline-flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#FF7B6B]">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              <span>Estimated Annual Fee Leak</span>
            </div>

            <div>
              <p className="text-4xl sm:text-5xl font-extrabold font-mono tabular-nums text-[#FF7B6B] tracking-tight">
                {formatCalcCurrency(result.annualFeeLeak, currency)}
              </p>
              <p className="text-xs text-[#CBE0D2] mt-2">
                lost every year across ~{result.invoicesPerYear.toLocaleString('en-US')} invoices
                ({formatCalcCurrency(result.feePerInvoice, currency)} avg. fee per invoice).
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[rgba(203,224,210,0.14)]">
              <div className="rounded-xl bg-[#0B1F16] border border-[rgba(203,224,210,0.14)] p-3.5">
                <p className="font-mono text-[9.5px] uppercase tracking-wider font-semibold text-[#8EB29C]">
                  5-Year Total Loss
                </p>
                <p className="text-lg font-bold font-mono tabular-nums text-white mt-1">
                  {formatCalcCurrency(result.fiveYearFeeLeak, currency)}
                </p>
              </div>
              <div className="rounded-xl bg-[rgba(159,232,112,0.12)] border border-[rgba(159,232,112,0.3)] p-3.5">
                <p className="font-mono text-[9.5px] uppercase tracking-wider font-semibold text-[#9FE870]">
                  Free Invoice Fee
                </p>
                <p className="text-lg font-bold font-mono tabular-nums text-[#9FE870] mt-1">
                  {currency.symbol}0 (0%)
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-[#0B1F16] border border-[rgba(203,224,210,0.14)] p-4 text-xs leading-relaxed text-[#CBE0D2] space-y-1.5">
              <p className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#9FE870] shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Those annual fees alone would pay for{' '}
                  <strong className="text-white">
                    {result.proYearsCovered.toLocaleString('en-US')} years
                  </strong>{' '}
                  of Free Invoice Pro ($96/yr, USD reference) with unlimited clean PDFs, e-signed
                  estimates, reminders &amp; recurring invoices.
                </span>
              </p>
              {currency.code !== 'USD' && (
                <p className="text-[11px] text-[#8EB29C] pl-6">
                  Note: Free Invoice Pro ($96/yr) is billed in USD; this ratio compares the numeric
                  fee amount directly for a quick ballpark.
                </p>
              )}
            </div>
          </div>

          <div className="space-y-2.5">
            <Link
              href="/builder?utm_source=fee_calculator&utm_medium=free_tool"
              className="w-full py-3 px-4 rounded-full bg-[#9FE870] hover:bg-[#B1F087] text-[#0B1F16] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
            >
              <span>Create a 0%-Fee Invoice Free</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
            <Link
              href="/pricing"
              className="w-full py-2.5 px-4 rounded-full border border-[rgba(203,224,210,0.3)] hover:bg-white/10 text-white text-xs font-semibold inline-flex items-center justify-center transition-colors"
            >
              See Pricing ($0 / $10 / $19.99)
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
