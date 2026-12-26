'use client';

import { useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BellRing,
  Building2,
  Check,
  CheckCircle2,
  Compass,
  CreditCard,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Lock,
  Menu,
  Paperclip,
  Receipt,
  ShieldCheck,
  Sparkles,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { HOME_FAQS } from './HomeSeoOverview';
import { SiteFooter } from './SiteFooter';
import {
  getActivePromoCodeSnapshot,
  getActivePromoServerSnapshot,
  normalizePromoCode,
  subscribePromoChange,
} from '../lib/billing/promo';

const TRUST_METRICS = [
  { label: '0% FreeInvoice Fee', detail: 'Keep 100% of every client payment' },
  { label: '18 ISO Currencies', detail: 'USD, CAD, GBP, AUD, NZD, EUR & more' },
  { label: '5 Print-Ready Templates', detail: 'Classic, Minimal, Compact, Modern, Bold' },
  { label: '6 Team & Accountant Roles', detail: 'Up to 5 free Accountant & Approver seats' },
  { label: 'Free Exports Forever', detail: '15-column CSV ledger & JSON backup' },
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
      'Paste your PayPal, Wise, Square, bank transfer, or checkout link right on the invoice. FreeInvoice charges 0% fees on client payments and never holds your funds.',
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
      'Attach scope PDFs or job-site photos directly to any invoice for client download, and export a 1-click 15-column CSV spreadsheet for Excel, QuickBooks, or Xero alongside full JSON backups.',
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
    title: 'Get paid with 0% FreeInvoice fee',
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

export function LandingPage() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const storedPromoCode = useSyncExternalStore(
    subscribePromoChange,
    getActivePromoCodeSnapshot,
    getActivePromoServerSnapshot
  );
  const activePromo = normalizePromoCode(storedPromoCode);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-slate-900 font-sans">
      {/* Top Marketing Header */}
      <header className="no-print bg-white/95 backdrop-blur-xs border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
          <Link
            href="/"
            className="flex items-center gap-2.5 hover:opacity-90 transition-opacity shrink-0"
          >
            <div className="w-8 h-8 sm:w-9 sm:h-9 bg-[#0F172A] text-white flex items-center justify-center rounded-lg shadow-xs shrink-0">
              <div className="flex flex-col gap-1 w-3.5 sm:w-4">
                <span className="h-[2px] w-full bg-white rounded-full" />
                <span className="h-[2px] w-2.5 bg-emerald-400 rounded-full" />
              </div>
            </div>
            <span className="text-sm sm:text-base font-bold text-slate-950 tracking-tight">
              Free Invoice
            </span>
          </Link>

          {/* Desktop Navigation */}
          <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-6 text-xs font-semibold text-slate-600">
            <a href="#features" className="hover:text-slate-950 transition-colors">
              Features
            </a>
            <a href="#workflow" className="hover:text-slate-950 transition-colors">
              How It Works
            </a>
            <Link href="/tools" className="hover:text-slate-950 transition-colors">
              Free Tools
            </Link>
            <Link href="/pricing" className="hover:text-slate-950 transition-colors">
              Pricing
            </Link>
            <Link href="/alternatives" className="hover:text-slate-950 transition-colors">
              Compare
            </Link>
            <Link href="/blog" className="hover:text-slate-950 transition-colors">
              Blog
            </Link>
          </nav>

          {/* Header Actions */}
          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/login"
              className="hidden sm:inline-flex items-center justify-center px-3 py-2 min-h-[38px] text-xs font-semibold text-slate-700 hover:text-slate-950 rounded-lg hover:bg-slate-100 transition-colors"
            >
              Sign In
            </Link>
            <Link
              href="/builder"
              className="inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 min-h-[44px] sm:min-h-[38px] rounded-lg bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold shadow-xs transition-colors whitespace-nowrap"
            >
              <span>Start Free Invoice</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            </Link>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              className="lg:hidden inline-flex items-center justify-center w-11 h-11 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <nav
            aria-label="Mobile navigation"
            className="lg:hidden border-t border-slate-200 bg-white px-4 py-3 space-y-1 text-sm font-semibold text-slate-700"
          >
            <a
              href="#features"
              onClick={() => setMobileMenuOpen(false)}
              className="flex items-center min-h-[44px] px-2.5 rounded-lg hover:bg-slate-50"
            >
              Features
            </a>
            <a
              href="#workflow"
              onClick={() => setMobileMenuOpen(false)}
              className="flex items-center min-h-[44px] px-2.5 rounded-lg hover:bg-slate-50"
            >
              How It Works
            </a>
            <Link href="/tools" className="flex items-center min-h-[44px] px-2.5 rounded-lg hover:bg-slate-50">
              Free Tools
            </Link>
            <Link href="/pricing" className="flex items-center min-h-[44px] px-2.5 rounded-lg hover:bg-slate-50">
              Pricing
            </Link>
            <Link href="/alternatives" className="flex items-center min-h-[44px] px-2.5 rounded-lg hover:bg-slate-50">
              Compare Alternatives
            </Link>
            <Link href="/blog" className="flex items-center min-h-[44px] px-2.5 rounded-lg hover:bg-slate-50">
              Blog
            </Link>
            <Link href="/login" className="flex items-center min-h-[44px] px-2.5 rounded-lg hover:bg-slate-50 text-emerald-800">
              Sign In
            </Link>
          </nav>
        )}
      </header>

      <main id="main-content" className="flex-1">
        {/* Hero Section */}
        <section className="relative overflow-hidden bg-white border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 lg:py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
              {/* Left Copy & Dual CTAs */}
              <div className="lg:col-span-6 space-y-6">
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
                  <span>0% Platform Fee · No Signup Required to Start</span>
                </div>

                <h1 className="font-serif text-4xl sm:text-5xl lg:text-[54px] font-normal tracking-tight text-slate-950 leading-[1.06]">
                  Create &amp; Send Professional Invoices in 60 Seconds — Keep 100% of Every Dollar
                </h1>

                <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl">
                  Built for small businesses, contractors, and freelancers in the US, Canada, UK,
                  Australia, New Zealand, and Ireland. Draft and download PDFs across 18 ISO
                  currencies in Private Guest Mode with zero signup—or unlock client e-signatures,
                  deposits, payable statements, auto-receipts, and 0%-fee Payment Links.
                </p>

                {activePromo && (
                  <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs font-semibold">
                    <Sparkles className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
                    <span>
                      {activePromo.headline} ({activePromo.code}) locked in for checkout
                    </span>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3 pt-1">
                  <Link
                    href="/builder"
                    className="inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-xl bg-[#047857] hover:bg-[#065F46] text-white text-sm font-semibold shadow-sm transition-colors"
                  >
                    <span>Create Free Invoice (No Signup)</span>
                    <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                  </Link>

                  <Link
                    href="/builder?tour=1"
                    className="inline-flex items-center justify-center gap-2 min-h-[48px] px-5 py-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-sm font-semibold transition-colors"
                  >
                    <Compass className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                    <span>Take 30s Guided Tour</span>
                  </Link>

                  <Link
                    href="/pricing"
                    className="inline-flex items-center justify-center gap-1 px-3 py-2 min-h-[44px] text-xs font-semibold text-slate-700 hover:text-emerald-800 underline underline-offset-4"
                  >
                    <span>View Pricing</span>
                  </Link>
                </div>

                <p className="text-xs text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <span className="inline-flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                    No credit card required
                  </span>
                  <span aria-hidden="true" className="hidden sm:inline text-slate-300">
                    ·
                  </span>
                  <span>0% FreeInvoice platform fee</span>
                  <span aria-hidden="true" className="hidden sm:inline text-slate-300">
                    ·
                  </span>
                  <span>1-click CSV &amp; JSON export</span>
                </p>
              </div>

              {/* Right Pure CSS/JSX Sample Invoice Preview Card */}
              <div className="lg:col-span-6">
                <div className="relative rounded-2xl bg-[#EAEFF5] p-4 sm:p-6 border border-slate-200 shadow-sm">
                  <div className="bg-white rounded-xl border border-slate-200 shadow-md p-5 sm:p-6 space-y-5">
                    {/* Preview Top Header */}
                    <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-lg bg-[#0F172A] text-white flex items-center justify-center shrink-0">
                          <div className="flex flex-col gap-1 w-3.5">
                            <span className="h-[2px] w-full bg-white rounded-full" />
                            <span className="h-[2px] w-2 bg-emerald-400 rounded-full" />
                          </div>
                        </div>
                        <div>
                          <p className="text-sm font-bold text-slate-950">Northwind Studio LLC</p>
                          <p className="text-[11px] text-slate-500 font-mono">INV-2048 · USD ($)</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold">
                          Paid
                        </span>
                        <span className="px-2.5 py-1 rounded-full bg-[#0F172A] text-white text-[11px] font-semibold">
                          0% Platform Fee
                        </span>
                      </div>
                    </div>

                    {/* Client & Dates */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 text-xs">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                          Bill To
                        </p>
                        <p className="font-bold text-slate-900 mt-0.5">Harborview Logistics</p>
                        <p className="text-slate-600 break-all sm:break-normal">billing@harborview.example</p>
                      </div>
                      <div className="sm:text-right">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                          Payment Terms
                        </p>
                        <p className="font-semibold text-slate-900 mt-0.5 font-mono">Net 15 · Paid</p>
                        <p className="text-slate-600">Bank Transfer (ACH) · Receipt Sent</p>
                      </div>
                    </div>

                    {/* Sample Line Items */}
                    <div className="border-y border-slate-100 py-3 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-slate-800 font-medium">
                          Brand Identity &amp; Design System
                        </span>
                        <span className="font-mono tabular-nums font-semibold text-slate-900">
                          $2,450.00
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-slate-800 font-medium">
                          Frontend Implementation Sprint (14 hrs)
                        </span>
                        <span className="font-mono tabular-nums font-semibold text-slate-900">
                          $1,400.00
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-3 text-slate-500">
                        <span>Sales Tax (8.25%)</span>
                        <span className="font-mono tabular-nums">$317.63</span>
                      </div>
                    </div>

                    {/* Total + Feature Capability Pills */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                          Total Settled
                        </p>
                        <p className="text-2xl font-extrabold font-mono tabular-nums text-slate-950">
                          $4,167.63
                        </p>
                      </div>
                      <Link
                        href="/builder"
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold transition-colors"
                      >
                        <span>Edit This Layout</span>
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </Link>
                    </div>

                    <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-1.5 text-[11px] font-medium text-slate-600">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                        <FileCheck2 className="w-3 h-3 text-emerald-700" aria-hidden="true" />
                        Estimate E-Signed
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                        <Receipt className="w-3 h-3 text-emerald-700" aria-hidden="true" />
                        Auto-Receipt PDF
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                        <Paperclip className="w-3 h-3 text-emerald-700" aria-hidden="true" />
                        Scope PDF Attached
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Trust & Metric Strip */}
        <section aria-label="Key FreeInvoice advantages" className="bg-[#0F172A] text-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              {TRUST_METRICS.map((metric) => (
                <div
                  key={metric.label}
                  className="rounded-xl bg-white/5 border border-white/10 px-4 py-3 space-y-0.5"
                >
                  <p className="text-sm font-bold text-emerald-300">{metric.label}</p>
                  <p className="text-xs text-slate-300">{metric.detail}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Core Capability Showcase (6-card grid) */}
        <section id="features" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-18 space-y-10">
          <div className="max-w-2xl space-y-2.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
              Everything You Need to Bill &amp; Get Paid
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-950 tracking-tight">
              Built for fast cash flow without accounting bloat
            </h2>
            <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
              Send clean invoices in under a minute, track client views, automate follow-ups, and
              accept payments with zero platform markup.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {CORE_CAPABILITIES.map((cap) => {
              const Icon = cap.icon;
              return (
                <div
                  key={cap.title}
                  className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3 shadow-2xs"
                >
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center">
                    <Icon className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <h3 className="text-base font-bold text-slate-950">{cap.title}</h3>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    {cap.description}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* 3-Step Workflow Highlights */}
        <section id="workflow" className="bg-white border-y border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-18 space-y-10">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="max-w-2xl space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                  How It Works
                </p>
                <h2 className="text-2xl sm:text-3xl font-bold text-slate-950 tracking-tight">
                  From blank draft to paid receipt in three simple steps
                </h2>
              </div>
              <Link
                href="/builder"
                className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-emerald-800 hover:text-emerald-950"
              >
                <span>Open Invoice Builder</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {WORKFLOW_STEPS.map((item) => (
                <div
                  key={item.step}
                  className="rounded-2xl border border-slate-200 bg-[var(--bg-canvas)] p-6 space-y-3"
                >
                  <span className="inline-flex items-center justify-center px-2.5 py-1 rounded-lg bg-[#0F172A] text-emerald-300 font-mono text-xs font-bold">
                    Step {item.step}
                  </span>
                  <h3 className="text-base font-bold text-slate-950">{item.title}</h3>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    {item.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 4-Tier Pricing & Comparison Summary */}
        <section id="pricing" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-18 space-y-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                Simple, Transparent Pricing
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-950 tracking-tight">
                Start free with zero signup. Upgrade only when you grow.
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                Paid subscriptions are billed via Dodo Payments (Merchant of Record) with global
                tax receipts and a 7-day free trial for eligible new subscribers. Optional code{' '}
                <strong className="text-slate-900">EARLY25</strong> takes 25% off Pro &amp; Business.
              </p>
              <p className="text-xs sm:text-sm font-medium text-slate-800 bg-emerald-50/70 border border-emerald-200 rounded-xl px-3.5 py-2.5 leading-relaxed">
                <strong>Worked math:</strong> On a $4,000 invoice paid by bank transfer or your
                Payment Link, you pay <strong>$0</strong> to Free Invoice ($0–$10/mo flat) instead
                of $116–$140 in 2.9%–3.5% invoicing app fees.{' '}
                <Link
                  href="/tools/payment-fee-calculator"
                  className="font-semibold text-emerald-800 underline underline-offset-2 hover:text-emerald-950"
                >
                  Calculate your annual savings →
                </Link>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
              <Link
                href="/pricing"
                className="px-4 py-2.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white transition-colors"
              >
                Full Pricing &amp; Seat Calculator
              </Link>
              <Link
                href="/alternatives"
                className="px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 transition-colors"
              >
                Compare 12 Tools
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between gap-5">
              <div className="space-y-3">
                <p className="text-xs font-semibold text-slate-500">No signup</p>
                <h3 className="text-lg font-bold text-slate-950">Guest Mode</h3>
                <p className="text-2xl font-extrabold font-mono tabular-nums text-slate-950">
                  $0 <span className="text-xs font-sans font-medium text-slate-500">forever</span>
                </p>
                <ul className="space-y-2 text-xs text-slate-600">
                  <li className="flex items-start gap-2">
                    <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>2 PDF downloads/day (browser local)</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>Classic, Minimal &amp; Compact templates</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>18 ISO currencies + CSV/JSON export</span>
                  </li>
                </ul>
              </div>
              <Link
                href="/builder"
                className="w-full py-2.5 px-4 text-center rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-xs font-semibold transition-colors"
              >
                Open Builder Free
              </Link>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between gap-5">
              <div className="space-y-3">
                <p className="text-xs font-semibold text-slate-500">No credit card</p>
                <h3 className="text-lg font-bold text-slate-950">Free Cloud</h3>
                <p className="text-2xl font-extrabold font-mono tabular-nums text-slate-950">
                  $0 <span className="text-xs font-sans font-medium text-slate-500">/mo</span>
                </p>
                <ul className="space-y-2 text-xs text-slate-600">
                  <li className="flex items-start gap-2">
                    <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>10 watermark-free PDFs / month</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>Cloud sync (25 invoices, 5 clients, 10 items)</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>1-click browser draft import</span>
                  </li>
                </ul>
              </div>
              <Link
                href="/sign-up"
                className="w-full py-2.5 px-4 text-center rounded-xl border border-slate-900 bg-white hover:bg-slate-50 text-slate-950 text-xs font-semibold transition-colors"
              >
                Create Free Account
              </Link>
            </div>

            <div className="bg-white border-2 border-emerald-700 rounded-2xl p-6 flex flex-col justify-between gap-5 shadow-md">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-emerald-700">Freelancers &amp; solo</p>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold">
                    Most Popular
                  </span>
                </div>
                <h3 className="text-lg font-bold text-slate-950">Pro</h3>
                <p className="text-2xl font-extrabold font-mono tabular-nums text-slate-950">
                  $10<span className="text-xs font-sans font-medium text-slate-500">/mo</span>{' '}
                  <span className="text-xs font-sans font-semibold text-emerald-800">($96/yr)</span>
                </p>
                <ul className="space-y-2 text-xs text-slate-600">
                  <li className="flex items-start gap-2">
                    <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>Unlimited clean PDFs + custom logos</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>All 5 templates, Email &amp; WhatsApp send</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>E-signed estimates, deposits, recurring, reminders &amp; 0%-fee Payment Links</span>
                  </li>
                </ul>
              </div>
              <Link
                href="/pricing?plan=pro"
                className="w-full py-2.5 px-4 text-center rounded-xl bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold transition-colors"
              >
                Start Pro 7-Day Trial
              </Link>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between gap-5">
              <div className="space-y-3">
                <p className="text-xs font-semibold text-slate-500">Teams &amp; agencies</p>
                <h3 className="text-lg font-bold text-slate-950 flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-slate-700" aria-hidden="true" />
                  <span>Business</span>
                </h3>
                <p className="text-2xl font-extrabold font-mono tabular-nums text-slate-950">
                  $19.99<span className="text-xs font-sans font-medium text-slate-500">/mo</span>{' '}
                  <span className="text-xs font-sans font-medium text-slate-500">($192/yr)</span>
                </p>
                <ul className="space-y-2 text-xs text-slate-600">
                  <li className="flex items-start gap-2">
                    <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>3 paid seats included (+$4.99/mo extra)</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>Up to 5 free Accountant &amp; Approver seats</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>Multi-currency AR aging &amp; recurring</span>
                  </li>
                </ul>
              </div>
              <Link
                href="/pricing?plan=business"
                className="w-full py-2.5 px-4 text-center rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold transition-colors"
              >
                Explore Business
              </Link>
            </div>
          </div>
        </section>

        {/* 6 Free Industry Tools Strip */}
        <section id="tools" className="bg-white border-y border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-16 space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="space-y-1.5 max-w-2xl">
                <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                  Free Industry Generators
                </p>
                <h2 className="text-2xl font-bold text-slate-950 tracking-tight">
                  Ready-to-print templates by trade and document type
                </h2>
              </div>
              <Link
                href="/tools"
                className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-emerald-800 hover:text-emerald-950"
              >
                <span>Browse All 6 Free Tools</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {INDUSTRY_TOOLS.map((tool) => (
                <Link
                  key={tool.slug}
                  href={`/tools/${tool.slug}`}
                  className="group bg-[var(--bg-canvas)] border border-slate-200 hover:border-emerald-400 rounded-xl p-5 flex flex-col justify-between gap-3 transition-colors"
                >
                  <div className="space-y-1.5">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
                      <Wrench className="w-3 h-3" aria-hidden="true" />
                      {tool.category}
                    </span>
                    <h3 className="text-sm sm:text-base font-bold text-slate-950 group-hover:text-emerald-900">
                      {tool.title}
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">{tool.description}</p>
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800">
                    <span>Open preset</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* Trust Commitments & Visible FAQs (Synced with HOME_FAQS JSON-LD) */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-18 space-y-12">
          {/* Trust Commitments */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-2">
              <Lock className="w-5 h-5 text-emerald-700" aria-hidden="true" />
              <h3 className="text-sm font-bold text-slate-950">Privacy-First Guest Mode</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Drafts, clients, and items stay in your browser in Guest Mode with no signup
                required. No third-party ad cookies, and site analytics never reads your invoice
                data (opt-in in EEA, UK, and Switzerland).
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-2">
              <FileSpreadsheet className="w-5 h-5 text-emerald-700" aria-hidden="true" />
              <h3 className="text-sm font-bold text-slate-950">Zero Vendor Lock-In</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Export a clean 15-column CSV spreadsheet for Excel, QuickBooks, or Xero and full
                JSON backups anytime—even in Guest Mode or after canceling a paid plan.
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-2">
              <Users className="w-5 h-5 text-emerald-700" aria-hidden="true" />
              <h3 className="text-sm font-bold text-slate-950">Built for Teams &amp; Bookkeepers</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                English-first interface across 18 ISO currencies with 6 granular roles and up to 5
                free Accountant &amp; Approver seats on Business plans.
              </p>
            </div>
          </div>

          {/* Visible FAQ Grid matching HOME_FAQS JSON-LD */}
          <div className="space-y-5">
            <div className="space-y-1.5">
              <h2 className="text-2xl font-bold text-slate-950 tracking-tight">
                Frequently Asked Questions
              </h2>
              <p className="text-xs sm:text-sm text-slate-600">
                Clear answers about no-signup PDFs, removing watermarks, direct delivery, and data
                ownership.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {HOME_FAQS.map((item) => (
                <div
                  key={item.q}
                  className="bg-white border border-slate-200 rounded-xl p-5 space-y-2 shadow-2xs"
                >
                  <h3 className="text-sm font-bold text-slate-950 flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{item.q}</span>
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed pl-6">{item.a}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Final Dark Slate CTA Banner */}
          <div className="bg-[#0F172A] text-white rounded-2xl p-7 sm:p-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6 shadow-lg">
            <div className="space-y-2 max-w-2xl">
              <h2 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-white">
                Start Invoicing Free Today
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Open the no-signup invoice builder right now, customize your template, and download a
                clean PDF in under a minute—with 0% FreeInvoice platform fees.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
              <Link
                href="/builder"
                className="inline-flex items-center justify-center gap-2 min-h-[46px] px-6 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-sm font-bold transition-colors"
              >
                <span>Create Free Invoice</span>
                <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              </Link>
              <Link
                href="/builder?tour=1"
                className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-3 rounded-xl border border-slate-600 hover:bg-slate-800 text-white text-sm font-semibold transition-colors"
              >
                <Compass className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                <span>30s Guided Tour</span>
              </Link>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
