'use client';

import { useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BellRing,
  Bot,
  Check,
  CheckCircle2,
  Compass,
  CreditCard,
  Eye,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Lock,
  Paperclip,
  Play,
  Receipt,
  ShieldCheck,
  Smartphone,
  Users,
  Wrench,
} from 'lucide-react';
import { BrandMark } from './BrandMark';
import { HeroLiveInvoiceSheet } from './HeroLiveInvoiceSheet';
import { HOME_FAQS } from './HomeSeoOverview';
import { MarketingHeader } from './MarketingHeader';
import { SampleOutputPreviewModal } from './SampleOutputPreviewModal';
import { SiteFooter } from './SiteFooter';
import {
  getActivePromoCodeSnapshot,
  getActivePromoServerSnapshot,
  normalizePromoCode,
  subscribePromoChange,
} from '../lib/billing/promo';

const TRUST_METRICS = [
  { label: '0% EgretBill Fee', detail: 'Keep 100% of every client payment' },
  { label: '18 ISO Currencies', detail: 'USD, CAD, GBP, AUD, NZD, EUR & more' },
  { label: '5 Print-Ready Templates', detail: 'Classic, Minimal, Compact, Modern, Bold' },
  { label: '6 Team & Accountant Roles', detail: 'Up to 5 free Accountant & Approver seats' },
  { label: 'Free Exports Forever', detail: '20-column CSV ledger & JSON backup' },
] as const;

const HERO_PROMISES = [
  '0% platform fee on bank transfers & Payment Links',
  'AI stays off until you turn it on',
  '60-second spreadsheet import',
] as const;

const CORE_CAPABILITIES = [
  {
    icon: FileText,
    title: 'Fast Invoices & 5 Templates',
    description:
      'Pick Classic, Minimal, Compact, Modern, or Bold layouts. Add your logo, brand accent color, line-item discounts, and dual, inclusive, or withholding taxes in seconds.',
  },
  {
    icon: CreditCard,
    title: 'Add Your Payment Link (0% Fee)',
    description:
      'Paste your PayPal, Wise, Square, bank transfer, or checkout link right on the invoice. EgretBill charges 0% fees on client payments and never holds your funds.',
  },
  {
    icon: FileCheck2,
    title: 'Estimates, Deposits & E-Signatures',
    description:
      'Send estimates online, capture client e-signatures with timestamps, request upfront deposits, and convert approved estimates into invoices in one click.',
  },
  {
    icon: Receipt,
    title: 'Payable Client Statements & Auto-Receipts',
    description:
      'Share one clean statement link or PDF summarizing every open and partial invoice for a client, and automatically email PDF payment receipts when funds clear.',
  },
  {
    icon: BellRing,
    title: 'Automated Reminders, Recurring & Credits',
    description:
      'Put follow-ups on autopilot with pre-due and overdue reminders (-3d, +1d, +7d, +14d), recurring retainer schedules, and native credit notes.',
  },
  {
    icon: Paperclip,
    title: 'Attachments & Accountant Exports',
    description:
      'Attach scope PDFs or job-site photos directly to any invoice for client download, and export a 1-click 20-column CSV spreadsheet for Excel, QuickBooks, or Xero alongside full JSON backups.',
  },
] as const;

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Build in 60 seconds (no signup)',
    description:
      'Open the free builder straight in your browser. Add your business info, client, line items, and tax rules—and download a crisp PDF right away.',
  },
  {
    step: '02',
    title: 'Send via Email, WhatsApp, or Client Link',
    description:
      'Deliver invoices from your verified Reply-To address with the PDF attached, send a pre-filled WhatsApp link, or share a hosted portal with live Viewed tracking.',
  },
  {
    step: '03',
    title: 'Get paid with 0% EgretBill fee',
    description:
      'Clients pay through your Payment Link or bank transfer instructions directly from the invoice or payable client statement, while automatic PDF receipts and currency-safe AR aging keep your books accurate.',
  },
] as const;

const INDUSTRY_TOOLS = [
  {
    slug: 'invoice-generator-construction',
    category: 'Trades & Contracting',
    title: 'Construction & Contractor Invoice',
    description: 'Itemize labor, materials, permits, and progress draws with instant tax math.',
  },
  {
    slug: 'invoice-generator-freelancer',
    category: 'Independent Work',
    title: 'Freelance Invoice Generator',
    description: 'Bill hourly rates, fixed milestones, or retainers cleanly with zero signup.',
  },
  {
    slug: 'invoice-generator-consultant',
    category: 'Advisory & Services',
    title: 'Consulting Invoice Generator',
    description: 'Structured advisory invoices with PO references and corporate Net terms.',
  },
  {
    slug: 'invoice-generator-auto-repair',
    category: 'Automotive & Repair',
    title: 'Auto Repair Invoice Generator',
    description: 'Separate diagnostics, parts, shop labor hours, and warranty notes clearly.',
  },
  {
    slug: 'receipt-generator',
    category: 'Payment Proof',
    title: 'Free Payment Receipt Generator',
    description: 'Issue clean, printable payment receipts confirming funds received in full.',
  },
  {
    slug: 'purchase-order-generator',
    category: 'Procurement & Orders',
    title: 'Free Purchase Order Generator',
    description: 'Draft supplier POs with SKU quantities, delivery dates, and shipping bays.',
  },
] as const;

const VOLUME_PRESETS = [
  { val: 24000, label: '$24K' },
  { val: 60000, label: '$60K' },
  { val: 120000, label: '$120K' },
  { val: 250000, label: '$250K' },
  { val: 500000, label: '$500K' },
] as const;

function formatUsdWhole(val: number): string {
  return `$${Math.round(val).toLocaleString('en-US')}`;
}

export function LandingPage() {
  const [annualVolume, setAnnualVolume] = useState(60000);
  const [showSamplePreview, setShowSamplePreview] = useState(false);

  const storedPromoCode = useSyncExternalStore(
    subscribePromoChange,
    getActivePromoCodeSnapshot,
    getActivePromoServerSnapshot
  );
  const activePromo = normalizePromoCode(storedPromoCode);

  const feeMath = useMemo(() => {
    const vol = Math.max(12000, Math.min(500000, annualVolume));
    const platformFee = Math.round(vol * 0.029);
    const payoutSpread = Math.round(vol * 0.006);
    const totalFee = platformFee + payoutSpread;
    const competitorNet = vol - totalFee;
    const sliderPct = ((vol - 12000) / (500000 - 12000)) * 100;
    return { vol, platformFee, payoutSpread, totalFee, competitorNet, sliderPct };
  }, [annualVolume]);

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F8F5] text-[#0D1912] font-sans">
      <MarketingHeader active="home" />

      <main id="main-content" className="flex-1">
        {/* COMMITTED DEEP FOREST HERO — VOLT LEDGER */}
        <section className="relative bg-[#112A1F] bg-forest-grid text-white overflow-hidden">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 pt-10 sm:pt-14 pb-10 sm:pb-12">
            {/* Monumental Hero Copy — Zero pills or sparkles above H1 */}
            <div className="text-center max-w-4xl mx-auto">
              <h1 className="font-display text-5xl sm:text-6xl lg:text-[74px] font-extrabold leading-[0.98] tracking-[-0.045em] text-white">
                0% FEES.{' '}
                <span className="text-[#9FE870]">100% YOURS.</span>
              </h1>
              <p className="mt-4 sm:mt-5 text-base sm:text-lg text-[#CBE0D2] max-w-2xl mx-auto leading-relaxed">
                Simple invoicing for freelancers, trades &amp; contractors, small service businesses, and their bookkeepers across US, Canada, UK, Australia, New Zealand, and EU English-speaking teams in 18 ISO currencies. Clients pay your bank or Payment Link directly with 0% Platform Fee.
              </p>
              <ul
                aria-label="Why small businesses switch"
                className="mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs sm:text-sm font-semibold text-white"
              >
                {HERO_PROMISES.map((promise) => (
                  <li key={promise} className="inline-flex items-center gap-1.5">
                    <Check className="w-4 h-4 text-[#9FE870] shrink-0 stroke-[2.5]" aria-hidden="true" />
                    <span>{promise}</span>
                  </li>
                ))}
              </ul>

              <div className="mt-6 sm:mt-7 flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-4">
                <Link
                  href="/builder"
                  className="inline-flex items-center justify-center gap-2.5 w-full sm:w-auto px-7 h-12 rounded-full bg-[#9FE870] hover:bg-[#B1F087] text-[#0B1F16] text-[15px] font-bold tracking-[-0.01em] transition-colors focus-visible:outline-[#9FE870]"
                >
                  <span>Create an Invoice Free (No Signup)</span>
                  <ArrowRight className="w-4 h-4 stroke-[2.25]" aria-hidden="true" />
                </Link>
                <Link
                  href="/builder?tour=1"
                  className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-5 h-12 rounded-full bg-transparent hover:bg-white/5 text-white border border-[rgba(203,224,210,0.3)] hover:border-[#CBE0D2] text-sm font-semibold transition-colors focus-visible:outline-[#9FE870]"
                >
                  <Play className="w-3.5 h-3.5 text-[#9FE870] fill-[#9FE870]" aria-hidden="true" />
                  <span>Take 30s Tour</span>
                </Link>
                <button
                  type="button"
                  onClick={() => setShowSamplePreview(true)}
                  className="inline-flex items-center justify-center gap-1.5 w-full sm:w-auto px-4 h-12 rounded-full bg-transparent hover:bg-white/5 text-[#CBE0D2] hover:text-white text-sm font-semibold transition-colors cursor-pointer focus-visible:outline-[#9FE870]"
                >
                  <Eye className="w-4 h-4 text-[#9FE870]" aria-hidden="true" />
                  <span>Preview Sample Output</span>
                </button>
              </div>
              {activePromo && (
                <p className="mt-3 font-mono text-[11px] text-[#9FE870]">
                  Promo code {activePromo.code} detected — applied automatically at checkout.
                </p>
              )}
            </div>

            {/* Interactive Split-Join Zero-Cut Fee Machine */}
            <div className="mt-9 sm:mt-11 rounded-2xl overflow-hidden border border-[rgba(203,224,210,0.22)] shadow-[0_26px_54px_rgba(5,16,11,0.5)] bg-[#0B1F16]">
              <div className="relative grid grid-cols-1 lg:grid-cols-[5fr_8fr]">
                {/* Vertical Volt-Lime seam beam on desktop */}
                <div
                  aria-hidden="true"
                  className="hidden lg:block absolute top-0 bottom-0 left-[38.46%] -translate-x-1/2 w-[4px] bg-[#9FE870] z-10 shadow-[0_0_18px_rgba(159,232,112,0.45)]"
                />
                <div
                  aria-hidden="true"
                  className="hidden lg:flex items-center justify-center absolute top-1/2 left-[38.46%] -translate-x-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-[#9FE870] text-[#0B1F16] border-[3px] border-[#0B1F16] z-20"
                >
                  <ArrowRight className="w-4 h-4 stroke-[2.5]" />
                </div>

                {/* Left Plane: 3.5% Invoicing Apps */}
                <div className="bg-[#0B1F16] p-6 sm:p-8 lg:pr-10 flex flex-col justify-between gap-6 border-b lg:border-b-0 border-[#9FE870]/40">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10.5px] font-medium uppercase tracking-[0.08em] text-[#8EB29C]">
                        3.5% Invoicing Apps
                      </span>
                      <span className="font-mono text-[10px] font-semibold px-2 py-1 rounded bg-[rgba(255,123,107,0.14)] text-[#FF7B6B] border border-[rgba(255,123,107,0.3)]">
                        3.5% FEE CUT
                      </span>
                    </div>
                    <div className="mt-3 flex items-baseline gap-2.5 flex-wrap">
                      <span className="text-4xl sm:text-[54px] font-extrabold leading-none tracking-[-0.04em] text-[#FF7B6B] tabular-nums">
                        -{formatUsdWhole(feeMath.totalFee)}
                      </span>
                      <span className="text-base font-semibold text-[#CBE0D2]">/yr lost</span>
                    </div>
                    <div className="mt-4">
                      <div className="h-3 w-full rounded-sm bg-[rgba(203,224,210,0.12)] flex overflow-hidden">
                        <div className="w-[96.5%] bg-[rgba(203,224,210,0.34)]" />
                        <div className="w-[3.5%] min-w-[14px] aging-hatch-loss" />
                      </div>
                      <div className="flex justify-between mt-1.5 font-mono text-[10px] text-[#8EB29C]">
                        <span>96.5% reaches your bank</span>
                        <span className="text-[#FF7B6B]">3.5% skimmed</span>
                      </div>
                    </div>
                  </div>

                  <div className="border-t border-[rgba(203,224,210,0.14)] text-sm">
                    <div className="flex items-center justify-between py-2.5 border-b border-[rgba(203,224,210,0.08)] text-[#CBE0D2]">
                      <span>Platform invoice fee (2.9%)</span>
                      <span className="font-semibold tabular-nums text-[#FF7B6B]">
                        -{formatUsdWhole(feeMath.platformFee)}/yr
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-2.5 border-b border-[rgba(203,224,210,0.08)] text-[#CBE0D2]">
                      <span>Payout &amp; clearing spread (0.6%)</span>
                      <span className="font-semibold tabular-nums text-[#FF7B6B]">
                        -{formatUsdWhole(feeMath.payoutSpread)}/yr
                      </span>
                    </div>
                    <div className="flex items-center justify-between pt-2.5 text-white font-semibold">
                      <span>Net received by your business</span>
                      <span className="tabular-nums">{formatUsdWhole(feeMath.competitorNet)}/yr</span>
                    </div>
                  </div>
                </div>

                {/* Right Plane: EgretBill $0 Fee + Settled Proof Slip */}
                <div className="bg-white text-[#0D1912] p-6 sm:p-8 lg:pl-12 grid grid-cols-1 xl:grid-cols-[1fr_290px] gap-6 items-stretch">
                  <div className="flex flex-col justify-between gap-6">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10.5px] font-medium uppercase tracking-[0.07em] text-[#4A5D52]">
                          EgretBill · Bank ACH / Wire
                        </span>
                        <span className="font-mono text-[10px] font-semibold px-2.5 py-1 rounded bg-[#9FE870] text-[#0B1F16]">
                          $0.00 FEE
                        </span>
                      </div>
                      <div className="mt-3 flex items-baseline gap-2.5 flex-wrap">
                        <span className="text-4xl sm:text-[54px] font-extrabold leading-none tracking-[-0.04em] text-[#0B1F16] tabular-nums">
                          +{formatUsdWhole(feeMath.totalFee)}
                        </span>
                        <span className="text-sm font-bold text-[#1A5C2E] bg-[#EBF9E1] px-2.5 py-1 rounded">
                          kept / yr
                        </span>
                      </div>
                      <div className="mt-4">
                        <div className="h-3 w-full rounded-sm bg-[#9FE870]" />
                        <div className="flex justify-between mt-1.5 font-mono text-[10px] font-semibold text-[#215732]">
                          <span>100.0% reaches your bank</span>
                          <span>$0.00 cut</span>
                        </div>
                      </div>
                    </div>

                    <div className="border-t border-[#CDD9D0] text-sm">
                      <div className="flex items-center justify-between py-2.5 border-b border-[#E6EEE8] text-[#4A5D52]">
                        <span>Platform invoice fee (0.0%)</span>
                        <span className="font-bold tabular-nums text-[#1A5C2E]">$0.00</span>
                      </div>
                      <div className="flex items-center justify-between py-2.5 border-b border-[#E6EEE8] text-[#4A5D52]">
                        <span>Hidden payout spread (0.0%)</span>
                        <span className="font-bold tabular-nums text-[#1A5C2E]">$0.00</span>
                      </div>
                      <div className="flex items-center justify-between pt-2.5 text-[#0D1912] font-bold">
                        <span>Net received by your business</span>
                        <span className="tabular-nums bg-[#9FE870] text-[#0B1F16] px-2 py-0.5 rounded">
                          {formatUsdWhole(feeMath.vol)}/yr
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Settled Proof Slip INV-2048 */}
                  <aside
                    aria-label="Sample settled invoice proof slip"
                    className="relative bg-[#EFF5F0] border border-[#CDD9D0] rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-3 overflow-hidden"
                  >
                    <div
                      aria-hidden="true"
                      className="absolute top-0 left-4 right-4 h-[3px] bg-[#112A1F] rounded-b-sm"
                    />
                    <div className="flex items-center justify-between pt-1">
                      <span className="inline-flex items-center gap-2 font-mono text-[11px] font-semibold text-[#0D1912]">
                        <BrandMark variant="light" size={16} />
                        INV-2048
                      </span>
                      <span className="font-mono text-[9.5px] font-semibold px-2.5 py-0.5 rounded-full bg-[#112A1F] text-[#9FE870] tracking-[0.05em]">
                        SETTLED
                      </span>
                    </div>

                    <div className="py-2.5 border-b border-dashed border-[#B9CABE]">
                      <p className="font-mono text-[9.5px] uppercase tracking-[0.07em] text-[#4A5D52]">
                        Paid by client
                      </p>
                      <p className="font-display text-lg font-bold tracking-[-0.02em] text-[#0D1912] mt-0.5">
                        Alder &amp; Birch Builders
                      </p>
                      <p className="text-xs text-[#4A5D52]">Schematic Design · Phase 2</p>
                    </div>

                    <div className="py-2 border-b border-[#D3DFD6] flex items-baseline justify-between">
                      <span className="text-2xl sm:text-[28px] font-extrabold tracking-[-0.03em] text-[#0D1912] tabular-nums">
                        $4,250.00
                      </span>
                      <span className="font-mono text-[10.5px] font-semibold text-[#4A5D52]">USD</span>
                    </div>

                    <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                      <div>
                        <p className="font-mono text-[9px] uppercase tracking-[0.06em] text-[#4A5D52]">
                          Method
                        </p>
                        <p className="font-bold text-[#0D1912]">Bank ACH</p>
                      </div>
                      <div>
                        <p className="font-mono text-[9px] uppercase tracking-[0.06em] text-[#4A5D52]">
                          Platform Fee
                        </p>
                        <p className="font-bold text-[#1A5C2E]">$0.00 Fee</p>
                      </div>
                      <div>
                        <p className="font-mono text-[9px] uppercase tracking-[0.06em] text-[#4A5D52]">
                          Net Settled
                        </p>
                        <p className="font-bold text-[#0D1912] tabular-nums">$4,250.00</p>
                      </div>
                      <div>
                        <p className="font-mono text-[9px] uppercase tracking-[0.06em] text-[#4A5D52]">
                          Cleared In
                        </p>
                        <p className="font-bold text-[#0D1912]">18 hrs</p>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-[#D3DFD6] flex items-center gap-1.5 text-[11px] font-semibold text-[#1A5C2E]">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Direct to bank · Zero intermediary</span>
                    </div>
                  </aside>
                </div>
              </div>

              {/* Integrated Live Volume Slider Dock */}
              <div className="bg-[#143024] border-t border-[rgba(203,224,210,0.16)] px-5 sm:px-8 py-4 sm:py-5 flex flex-col lg:flex-row lg:items-center gap-4 lg:gap-7">
                <div className="lg:min-w-[210px] shrink-0">
                  <p className="font-mono text-[9.5px] uppercase tracking-[0.08em] text-[#8EB29C]">
                    Annual Invoiced Volume
                  </p>
                  <p className="text-2xl font-extrabold tracking-[-0.02em] text-white tabular-nums leading-tight mt-0.5">
                    {formatUsdWhole(feeMath.vol)}{' '}
                    <span className="text-sm font-medium text-[#8EB29C]">/ yr</span>
                  </p>
                </div>

                <div className="flex-1 flex flex-col gap-1.5">
                  <input
                    type="range"
                    min={12000}
                    max={500000}
                    step={6000}
                    value={feeMath.vol}
                    onChange={(e) => setAnnualVolume(Number(e.target.value))}
                    aria-label="Annual invoiced volume in USD"
                    className="volt-range w-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#9FE870]"
                    style={{
                      background: `linear-gradient(to right, #9FE870 0%, #9FE870 ${feeMath.sliderPct}%, rgba(203,224,210,0.2) ${feeMath.sliderPct}%, rgba(203,224,210,0.2) 100%)`,
                    }}
                  />
                  <div className="flex justify-between font-mono text-[9.5px] text-[#8EB29C]">
                    <span>$12k</span>
                    <span>$120k</span>
                    <span>$250k</span>
                    <span>$375k</span>
                    <span>$500k</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0" role="group" aria-label="Volume presets">
                  {VOLUME_PRESETS.map((preset) => {
                    const active = feeMath.vol === preset.val;
                    return (
                      <button
                        key={preset.val}
                        type="button"
                        onClick={() => setAnnualVolume(preset.val)}
                        className={`h-8 min-h-[44px] sm:min-h-[32px] px-3 rounded-md font-mono text-[10.5px] border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#9FE870] border-[#9FE870] text-[#0B1F16] font-bold'
                            : 'bg-white/5 border-[rgba(203,224,210,0.18)] text-[#CBE0D2] hover:border-[#9FE870] hover:text-white'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <p className="mt-3 text-center text-[11.5px] text-[#8EB29C] max-w-3xl mx-auto">
              Worked math: illustrative 3.5% total cut (2.9% fee + 0.6% payout spread) vs direct bank/ACH/Wise links with 0% EgretBill platform fee. Optional third-party card processors charge their own standard fees.{' '}
              <Link href="/tools/payment-fee-calculator" className="text-[#9FE870] underline underline-offset-4 hover:text-white">
                Open full fee calculator →
              </Link>
            </p>
          </div>

          {/* Quiet Bottom Pricing Strip */}
          <div className="bg-[#0E2319] border-t border-[rgba(203,224,210,0.14)]">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#CBE0D2]">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <span>
                  <strong className="text-white tabular-nums">$0</strong> Guest
                </span>
                <span className="text-[rgba(203,224,210,0.3)]" aria-hidden="true">·</span>
                <span>
                  <strong className="text-white tabular-nums">$0</strong> Free Cloud
                </span>
                <span className="text-[rgba(203,224,210,0.3)]" aria-hidden="true">·</span>
                <span>
                  <strong className="text-[#9FE870] tabular-nums">$15/mo</strong> ($12/mo yr) Pro
                </span>
                <span className="text-[rgba(203,224,210,0.3)]" aria-hidden="true">·</span>
                <span>
                  <strong className="text-white tabular-nums">$35/mo</strong> ($28/mo yr) Business
                </span>
                <span className="text-[rgba(203,224,210,0.3)] hidden md:inline" aria-hidden="true">·</span>
                <span className="hidden md:inline">18 ISO Currencies · 20-Col CSV Export</span>
              </div>
              <p className="font-mono text-[10.5px] text-[#8EB29C]">
                Billing via <strong className="text-[#CBE0D2]">Dodo Payments</strong> · Cancel anytime
              </p>
            </div>
          </div>
        </section>

        {/* W3 LIVE SHEET STEAL: Try editing directly on the invoice paper */}
        <HeroLiveInvoiceSheet />

        {/* Trust Metrics Strip */}
        <section aria-label="Platform highlights" className="bg-white border-b border-[#D4DFD7]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-6">
            {TRUST_METRICS.map((item) => (
              <div key={item.label} className="space-y-1">
                <p className="font-display text-base font-bold text-[#0D1912] tracking-[-0.02em]">
                  {item.label}
                </p>
                <p className="text-xs text-[#4A5D52] leading-relaxed">{item.detail}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Core Capabilities */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-16 sm:py-20">
          <div className="max-w-2xl mb-10">
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#1A6E35] mb-2">
              Everything small teams need
            </p>
            <h2 className="font-display text-3xl sm:text-4xl font-extrabold tracking-[-0.035em] text-[#0D1912]">
              Clean invoicing, minus bloated accounting overhead.
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {CORE_CAPABILITIES.map((cap) => {
              const Icon = cap.icon;
              return (
                <article
                  key={cap.title}
                  className="bg-white border border-[#D4DFD7] rounded-2xl p-6 flex flex-col gap-3 hover:border-[#112A1F] transition-colors"
                >
                  <div className="w-10 h-10 rounded-xl bg-[#EFF5F0] border border-[#D4DFD7] flex items-center justify-center text-[#112A1F]">
                    <Icon className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <h3 className="font-display text-lg font-bold tracking-[-0.02em] text-[#0D1912]">
                    {cap.title}
                  </h3>
                  <p className="text-sm text-[#4A5D52] leading-relaxed">{cap.description}</p>
                </article>
              );
            })}
          </div>
        </section>

        {/* Autopilot & 2026 Tax Readiness Spotlight */}
        <section
          aria-label="Autopilot and 2026 Tax Readiness"
          className="bg-[#EFF5F0] border-y border-[#D4DFD7] py-16 sm:py-20"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
              <div className="max-w-2xl">
                <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#1A6E35] mb-2">
                  Autopilot &amp; Tax Readiness
                </p>
                <h2 className="font-display text-3xl sm:text-4xl font-extrabold tracking-[-0.035em] text-[#0D1912]">
                  Less admin busywork, zero loss of control.
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-sm font-bold">
                <Link
                  href="/autopilot"
                  className="inline-flex items-center gap-1.5 min-h-[28px] text-[#112A1F] hover:text-[#1A6E35] underline underline-offset-4"
                >
                  <span>Explore Autopilot</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
                <Link
                  href="/tax-prep"
                  className="inline-flex items-center gap-1.5 min-h-[28px] text-[#4A5D52] hover:text-[#0D1912] underline underline-offset-4"
                >
                  <span>Tax Prep Center</span>
                </Link>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <article className="bg-white border border-[#D4DFD7] rounded-2xl p-6 flex flex-col gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#112A1F] text-[#9FE870] flex items-center justify-center">
                  <Bot className="w-5 h-5" aria-hidden="true" />
                </div>
                <h3 className="font-display text-lg font-bold tracking-[-0.02em] text-[#0D1912]">
                  Optional Autopilot (Drafts Only)
                </h3>
                <p className="text-sm text-[#4A5D52] leading-relaxed">
                  Forward client emails or paste rough job notes into instant invoice drafts with a
                  10-minute Cancel-Before-Send safety leash and automatic reminder pause whenever a
                  client replies (Zero Data Retention AI — never trains on your invoices).
                </p>
              </article>

              <article className="bg-white border border-[#D4DFD7] rounded-2xl p-6 flex flex-col gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#112A1F] text-[#9FE870] flex items-center justify-center">
                  <Receipt className="w-5 h-5" aria-hidden="true" />
                </div>
                <h3 className="font-display text-lg font-bold tracking-[-0.02em] text-[#0D1912]">
                  2026 IRS &amp; CRA Tax Cliff Prep
                </h3>
                <p className="text-sm text-[#4A5D52] leading-relaxed">
                  Built-in Tax Prep Center tracking the 2026 US IRS $2,000 1099-NEC vendor threshold
                  and Canada CRA $30,000 CAD single-quarter &amp; rolling 4-quarter GST/HST
                  small-supplier cliff, plus 1-click CPA ZIP &amp; CSV packs.
                </p>
              </article>

              <article className="bg-white border border-[#D4DFD7] rounded-2xl p-6 flex flex-col gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#112A1F] text-[#9FE870] flex items-center justify-center">
                  <Smartphone className="w-5 h-5" aria-hidden="true" />
                </div>
                <h3 className="font-display text-lg font-bold tracking-[-0.02em] text-[#0D1912]">
                  1-Tap Interac, Zelle &amp; Check + Installable App
                </h3>
                <p className="text-sm text-[#4A5D52] leading-relaxed">
                  Log zero-fee Interac e-Transfer, Zelle, Check, or bank ACH payments in one tap
                  with 0% EgretBill fee, and install EgretBill as a fast, installable phone and desktop app.
                </p>
              </article>
            </div>

            <aside
              aria-labelledby="ai-off-by-default-title"
              className="mt-5 bg-white border border-[#D4DFD7] rounded-2xl p-6 flex flex-col sm:flex-row gap-4 sm:items-start"
            >
              <div className="w-10 h-10 rounded-xl bg-[#EFF5F0] border border-[#D4DFD7] text-[#112A1F] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-2">
                <h3
                  id="ai-off-by-default-title"
                  className="font-display text-lg font-bold tracking-[-0.02em] text-[#0D1912]"
                >
                  AI Stays Off Until You Turn It On
                </h3>
                <p className="text-sm text-[#4A5D52] leading-relaxed">
                  EgretBill&apos;s AI helpers only run when you ask them to — when you click Smart Paste or forward an
                  email to your own drafting address. Autopilot&apos;s automatic sending ships switched off, so nothing the
                  AI drafts goes to a client without your approval, and your invoices are never used to train AI models.
                </p>
                <p className="text-sm text-[#4A5D52] leading-relaxed">
                  Switching tools? Import your clients, saved items, and past invoices from a spreadsheet in about 60
                  seconds under Backup &amp; Restore.
                </p>
              </div>
            </aside>
          </div>
        </section>

        {/* How It Works */}
        <section id="how-it-works" className="bg-white border-y border-[#D4DFD7] py-16 sm:py-20">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
              <div>
                <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#1A6E35] mb-2">
                  How It Works
                </p>
                <h2 className="font-display text-3xl sm:text-4xl font-extrabold tracking-[-0.035em] text-[#0D1912]">
                  From blank draft to paid invoice in three steps.
                </h2>
              </div>
              <Link
                href="/builder?tour=1"
                className="inline-flex items-center gap-1.5 min-h-[28px] text-sm font-bold text-[#112A1F] hover:text-[#1A6E35] underline underline-offset-4 self-start md:self-auto"
              >
                <Compass className="w-4 h-4" aria-hidden="true" />
                <span>Launch interactive 30s tour</span>
              </Link>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {WORKFLOW_STEPS.map((item) => (
                <div
                  key={item.step}
                  className="bg-[#F5F8F5] border border-[#D4DFD7] rounded-2xl p-6 space-y-3"
                >
                  <span className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-[#112A1F] text-[#9FE870] font-mono text-xs font-semibold">
                    {item.step}
                  </span>
                  <h3 className="font-display text-xl font-bold tracking-[-0.02em] text-[#0D1912]">
                    {item.title}
                  </h3>
                  <p className="text-sm text-[#4A5D52] leading-relaxed">{item.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Industry Templates & Free Tools */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-16 sm:py-20">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
            <div>
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#1A6E35] mb-2">
                Free Tools &amp; Templates
              </p>
              <h2 className="font-display text-3xl sm:text-4xl font-extrabold tracking-[-0.035em] text-[#0D1912]">
                Purpose-built starters for your trade.
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-sm font-bold">
              <Link
                href="/tools"
                className="inline-flex items-center gap-1.5 min-h-[28px] text-[#112A1F] hover:text-[#1A6E35] underline underline-offset-4"
              >
                <Wrench className="w-4 h-4" aria-hidden="true" />
                <span>Browse all free tools</span>
              </Link>
              <Link
                href="/alternatives"
                className="inline-flex items-center gap-1.5 min-h-[28px] text-[#4A5D52] hover:text-[#0D1912] underline underline-offset-4"
              >
                <span>Compare alternatives</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {INDUSTRY_TOOLS.map((tool) => (
              <Link
                key={tool.slug}
                href={`/tools/${tool.slug}`}
                className="group bg-white border border-[#D4DFD7] hover:border-[#112A1F] rounded-2xl p-6 flex flex-col justify-between gap-4 transition-colors"
              >
                <div className="space-y-2">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#1A6E35]">
                    {tool.category}
                  </span>
                  <h3 className="font-display text-lg font-bold tracking-[-0.02em] text-[#0D1912] group-hover:text-[#1A6E35] transition-colors">
                    {tool.title}
                  </h3>
                  <p className="text-sm text-[#4A5D52] leading-relaxed">{tool.description}</p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#112A1F]">
                  <span>Open template</span>
                  <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </span>
              </Link>
            ))}
          </div>
        </section>

        {/* Honest Privacy & Billing Summary */}
        <section className="bg-[#EFF5F0] border-y border-[#D4DFD7] py-12">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 grid grid-cols-1 md:grid-cols-3 gap-6 text-sm">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-[#112A1F] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <h3 className="font-bold text-[#0D1912]">Privacy-first by default</h3>
                <p className="text-xs text-[#4A5D52] leading-relaxed">
                  Guest Mode stores drafts locally in your browser. Analytics are opt-in in EEA, UK, and Switzerland, with TLS encryption on every request.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Users className="w-5 h-5 text-[#112A1F] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <h3 className="font-bold text-[#0D1912]">Built for solo pros &amp; small teams</h3>
                <p className="text-xs text-[#4A5D52] leading-relaxed">
                  Business ($35/mo or $336/yr) includes 3 paid seats plus up to 5 free Accountant &amp; Approver seats across 6 roles with audit logs.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <FileSpreadsheet className="w-5 h-5 text-[#112A1F] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <h3 className="font-bold text-[#0D1912]">Your data stays portable</h3>
                <p className="text-xs text-[#4A5D52] leading-relaxed">
                  Export a 20-column CSV ledger or JSON backup for free anytime. Paid plans are billed transparently via Dodo Payments—cancel whenever you like.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Frequently Asked Questions */}
        <section className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-20">
          <div className="text-center mb-10">
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#1A6E35] mb-2">
              Buyer Answers
            </p>
            <h2 className="font-display text-3xl sm:text-4xl font-extrabold tracking-[-0.035em] text-[#0D1912]">
              Frequently Asked Questions
            </h2>
          </div>

          <div className="space-y-3">
            {HOME_FAQS.map((faq) => (
              <details
                key={faq.q}
                className="group bg-white border border-[#D4DFD7] rounded-xl px-5 py-4 open:border-[#112A1F] transition-colors"
              >
                <summary className="cursor-pointer font-semibold text-sm sm:text-base text-[#0D1912] list-none flex items-center justify-between gap-4">
                  <span>{faq.q}</span>
                  <span className="font-mono text-xs text-[#4A5D52] group-open:rotate-45 transition-transform shrink-0">
                    +
                  </span>
                </summary>
                <p className="mt-3 text-sm text-[#4A5D52] leading-relaxed border-t border-[#EFF5F0] pt-3">
                  {faq.a}
                </p>
              </details>
            ))}
          </div>
        </section>

        {/* Closing Deep Forest CTA */}
        <section className="bg-[#112A1F] bg-forest-grid text-white py-16 sm:py-20">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 text-center space-y-6">
            <h2 className="font-display text-3xl sm:text-5xl font-extrabold tracking-[-0.035em]">
              Start Invoicing Free Today
            </h2>
            <p className="text-base text-[#CBE0D2] max-w-xl mx-auto">
              Zero signup required to create and download your first PDF invoice. Keep 100% of every client payment with 0% Platform Fee.
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
              <Link
                href="/builder"
                className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-7 h-12 rounded-full bg-[#9FE870] hover:bg-[#B1F087] text-[#0B1F16] text-[15px] font-bold transition-colors focus-visible:outline-[#9FE870]"
              >
                <span>Open Free Builder</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
              <Link
                href="/pricing"
                className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-6 h-12 rounded-full border border-[rgba(203,224,210,0.32)] hover:border-white text-white text-sm font-semibold transition-colors focus-visible:outline-[#9FE870]"
              >
                <span>View Pricing Plans</span>
              </Link>
            </div>
            <div className="pt-2 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-[#8EB29C]">
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#9FE870]" aria-hidden="true" />
                No credit card required
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-[#9FE870]" aria-hidden="true" />
                TLS encrypted
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#9FE870]" aria-hidden="true" />
                Cancel anytime via Dodo Payments
              </span>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
      <SampleOutputPreviewModal
        open={showSamplePreview}
        onClose={() => setShowSamplePreview(false)}
      />
    </div>
  );
}
