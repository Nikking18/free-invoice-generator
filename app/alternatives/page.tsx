import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, CheckCircle2, Info } from 'lucide-react';
import {
  COMPARISON_GUIDES,
  MARKET_ALTERNATIVES_TABLE,
  PRICES_VERIFIED_DATE,
} from '../../lib/comparisons';
import { SiteFooter } from '../../components/SiteFooter';
import { safeJsonLd } from '../../lib/safeJsonLd';

export const metadata: Metadata = {
  title: 'Best Free Invoice Generator Alternatives (2026 Compared)',
  description:
    'Compare 2026 prices, watermarks, fees & privacy across Free Invoice, Wave, QuickBooks, FreshBooks, PayPal, Square, Xero & Zoho — zero bloat.',
  keywords: [
    'best free invoice generator 2026',
    'free invoice generator without watermark',
    'invoice generator no signup',
    'wave invoicing alternative',
    'invoice simple alternative',
    'zoho invoice alternative',
    'freshbooks alternative',
    'paypal invoicing alternative',
    'quickbooks invoicing alternative',
    'square invoices alternative',
    'xero invoicing alternative',
    'bill com alternative',
    'invoice2go alternative',
  ],
  openGraph: {
    title: 'Best Free Invoice Generator Alternatives (2026) | Free Invoice',
    description:
      'Side-by-side 2026 comparison of 12 top tools — Free Invoice, Wave, Invoice Simple, Zoho Invoice, FreshBooks, PayPal Invoicing, QuickBooks Online, Square Invoices, Xero, BILL, Invoice2go, and Invoice-Generator.com — on real prices, fees, limits, and privacy.',
    url: 'https://www.freeinvoice.live/alternatives',
    siteName: 'Free Invoice',
    type: 'website',
    images: [
      {
        url: 'https://www.freeinvoice.live/opengraph-image',
        width: 1200,
        height: 630,
        alt: 'Free Invoice — Private No-Signup PDF Invoice Generator & Cloud Billing',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Best Free Invoice Generator Alternatives (2026) | Free Invoice',
    description:
      'Compare exact 2026 pricing, transaction fees, watermark rules, no-signup mode, and team seats across the 12 top invoicing tools.',
    images: ['https://www.freeinvoice.live/twitter-image'],
  },
  alternates: {
    canonical: 'https://www.freeinvoice.live/alternatives',
  },
};

const HUB_FAQS = [
  {
    q: 'Which free invoice generator requires no signup in 2026?',
    a: 'Both Free Invoice (www.freeinvoice.live) and Invoice-Generator.com let you create and download a PDF invoice in your browser with zero account creation. Free Invoice Private Guest Mode stores drafts locally in your browser (2 watermarked PDFs/day) and lets you optionally upgrade to a $0 Free Cloud Account for 10 watermark-free PDFs/month.',
  },
  {
    q: 'What is the cheapest unlimited invoice generator with custom logos and email delivery?',
    a: 'Free Invoice Pro is $10/month ($96/year, or $8/month) with 0% platform transaction fees for unlimited watermark-free PDFs, custom logo exports, all 5 templates, 1-click CSV ledger exports, Hosted Client Links with Viewed tracking, and direct Email & WhatsApp sending — compared to ~$19/month for Wave Pro, ~$20/month for Square Invoices Plus (+ ~2.9%–3.5% card fees), ~$21.99/month for Invoice Simple Premium, ~$23–$70/month for FreshBooks, ~$35–$75+/month for QuickBooks Online, ~$47/month for Xero Growing (Xero Early caps at 20 invoices/month), or ~2.99%–3.49% + fixed merchant fees on PayPal Invoicing.',
  },
  {
    q: 'When should I choose Wave, FreshBooks, QuickBooks, Xero, Square Invoices, or PayPal Invoicing instead of Free Invoice?',
    a: 'Choose Wave (US/Canada), FreshBooks, QuickBooks Online, or Xero if you need full double-entry bookkeeping, automated bank feed reconciliation, receipt OCR, inventory, or payroll inside your invoicing app. Choose Square Invoices if you need physical POS hardware or in-person tap/chip card readers, or PayPal Invoicing if your clients insist on 1-click PayPal wallet or Venmo checkout directly inside the invoice. Choose Free Invoice if you want fast, 0%-fee invoicing, 18-currency English PDFs, WhatsApp delivery, 1-click CSV exports, and affordable team seats without accounting bloat.',
  },
];

export default function AlternativesPage() {
  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://www.freeinvoice.live' },
      {
        '@type': 'ListItem',
        position: 2,
        name: 'Invoice Generator Alternatives (2026)',
        item: 'https://www.freeinvoice.live/alternatives',
      },
    ],
  };

  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: HUB_FAQS.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: { '@type': 'Answer', text: item.a },
    })),
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-slate-900">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd) }}
      />

      <header className="bg-white/95 backdrop-blur-xs border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <Link
            href="/builder"
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-800 hover:text-slate-950 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Invoice Generator</span>
          </Link>
          <div className="flex items-center gap-3 text-xs font-semibold">
            <Link href="/pricing" className="text-slate-600 hover:text-slate-950">
              Pricing
            </Link>
            <Link
              href="/builder"
              className="px-3.5 py-2 rounded-lg bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] transition-colors"
            >
              Try Free (No Signup)
            </Link>
          </div>
        </div>
      </header>

      <main id="main-content" className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-12">
        {/* Direct Answer Hero */}
        <section className="space-y-4 max-w-3xl">
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
            2026 Invoicing Comparison · Prices current as of {PRICES_VERIFIED_DATE}
          </p>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-950 tracking-tight leading-tight">
            Best Free Invoice Generator Alternatives in 2026
          </h1>
          <p className="text-base text-slate-700 leading-relaxed">
            If you want to create and download a PDF invoice without signing up,{' '}
            <strong>Free Invoice (freeinvoice.live)</strong> offers Private Guest Mode ($0, 2
            PDFs/day stored in your browser), a $0 Free Cloud Account (10 watermark-free PDFs/month),
            1-click CSV ledger export, and $10/month unlimited Pro with e-signed estimates,
            deposits, recurring schedules, automated reminders, payable client statements, and
            direct Email and WhatsApp delivery. Below is a 12-tool side-by-side comparison against
            Wave, Invoice Simple, Zoho Invoice, FreshBooks, PayPal Invoicing, QuickBooks Online,
            Square Invoices, Xero, BILL, Invoice2go, and Invoice-Generator.com — including where
            each competitor is the better fit.
          </p>
          <div className="flex items-start gap-2.5 rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-600">
            <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
            <p>
              <strong>Disclosure:</strong> This comparison is published by the team behind{' '}
              <Link href="/" className="underline font-semibold text-slate-800">
                Free Invoice
              </Link>
              . We list our own limits alongside every competitor. Prices current as of{' '}
              {PRICES_VERIFIED_DATE}.
            </p>
          </div>
        </section>

        {/* Table First (OpenAEO Best Practice) */}
        <section className="space-y-4">
          <h2 className="text-xl font-bold text-slate-950 tracking-tight">
            Side-by-Side Comparison: All {MARKET_ALTERNATIVES_TABLE.length} Tools on Price, No-Signup Mode, Watermarks &amp; Teams ({PRICES_VERIFIED_DATE})
          </h2>
          <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto shadow-2xs">
            <table className="w-full text-left border-collapse min-w-[820px] text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-3.5 px-4">Product</th>
                  <th className="py-3.5 px-4">Pricing ({PRICES_VERIFIED_DATE})</th>
                  <th className="py-3.5 px-4">No-Signup Mode</th>
                  <th className="py-3.5 px-4">Watermarks / Branding</th>
                  <th className="py-3.5 px-4">Best For</th>
                  <th className="py-3.5 px-4">Main Limitation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {MARKET_ALTERNATIVES_TABLE.map((row) => (
                  <tr
                    key={row.id}
                    className={row.id === 'free-invoice' ? 'bg-emerald-50/35' : 'hover:bg-slate-50/60'}
                  >
                    <td className="py-3.5 px-4 font-bold text-slate-900 align-top">
                      {row.slug ? (
                        <Link
                          href={`/compare/${row.slug}`}
                          className="text-emerald-800 hover:underline"
                        >
                          {row.name}
                        </Link>
                      ) : (
                        row.name
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-slate-700 align-top">{row.startingPrice}</td>
                    <td className="py-3.5 px-4 text-slate-700 align-top">{row.noSignupMode}</td>
                    <td className="py-3.5 px-4 text-slate-700 align-top">{row.watermarkPolicy}</td>
                    <td className="py-3.5 px-4 text-slate-700 align-top">{row.bestFor}</td>
                    <td className="py-3.5 px-4 text-slate-600 align-top">{row.keyLimit}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Deep-Dive Head-to-Head Links */}
        <section className="space-y-4">
          <h2 className="text-xl font-bold text-slate-950 tracking-tight">
            Head-to-Head Comparisons
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {COMPARISON_GUIDES.map((guide) => (
              <Link
                key={guide.slug}
                href={`/compare/${guide.slug}`}
                className="group bg-white border border-slate-200 hover:border-emerald-300 rounded-2xl p-6 space-y-2.5 shadow-2xs transition-all"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                    Free Invoice vs {guide.competitorName}
                  </span>
                  <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-emerald-700 transition-colors" />
                </div>
                <h3 className="text-base font-bold text-slate-950 group-hover:text-emerald-900">
                  {guide.title}
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">{guide.directAnswer}</p>
              </Link>
            ))}
          </div>
        </section>

        {/* Quick Fit Checklist */}
        <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-4">
          <h2 className="text-xl font-bold text-slate-950 tracking-tight">
            How to Pick the Right Tool in 30 Seconds
          </h2>
          <ul className="space-y-2.5 text-sm text-slate-700">
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-1" />
              <span>
                <strong>Best for instant no-signup PDFs, WhatsApp delivery &amp; lean teams:</strong>{' '}
                Free Invoice ($0 Guest / $0 Free Account / $10/mo Pro / $19.99/mo 3-seat Business).
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-slate-500 shrink-0 mt-1" />
              <span>
                <strong>Best for free US/Canada double-entry bookkeeping:</strong> Wave Starter ($0,
                with $19/mo Pro for automatic bank feeds).
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-slate-500 shrink-0 mt-1" />
              <span>
                <strong>Best for mobile field estimates &amp; on-site signatures:</strong> Invoice
                Simple ($6.99–$21.99/mo).
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-slate-500 shrink-0 mt-1" />
              <span>
                <strong>Best if you already run Zoho CRM/Books:</strong> Zoho Invoice ($0 up to
                annual limits with Zoho branding).
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-slate-500 shrink-0 mt-1" />
              <span>
                <strong>Best for built-in time tracking &amp; full accounting:</strong> FreshBooks
                ($23–$70/mo + $11/extra user).
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-slate-500 shrink-0 mt-1" />
              <span>
                <strong>Best for built-in PayPal/Venmo checkout buttons:</strong> PayPal Invoicing
                ($0/mo software; ~2.99%–3.49% + fixed fee per paid invoice).
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-slate-500 shrink-0 mt-1" />
              <span>
                <strong>Best for full CPA general-ledger accounting &amp; payroll:</strong>{' '}
                QuickBooks Online (~$35–$38/mo Simple Start; ~$65–$75/mo Essentials for 3 users).
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-slate-500 shrink-0 mt-1" />
              <span>
                <strong>Best for physical POS hardware &amp; in-person card readers:</strong> Square
                Invoices ($0 Free or ~$20/mo Plus, plus ~2.9%–3.5% + fixed card processing fees).
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-slate-500 shrink-0 mt-1" />
              <span>
                <strong>Best for bank-feed double-entry bookkeeping with unlimited advisor seats:</strong>{' '}
                Xero (~$20–$25/mo Early capped at 20 invoices/mo; ~$47/mo Growing for unlimited
                invoices).
              </span>
            </li>
          </ul>
        </section>

        {/* Visible FAQs matching FAQPage JSON-LD */}
        <section className="max-w-3xl space-y-4">
          <h2 className="text-xl font-bold text-slate-950 tracking-tight">
            Frequently Asked Questions
          </h2>
          <div className="space-y-3">
            {HUB_FAQS.map((item) => (
              <div
                key={item.q}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5"
              >
                <h3 className="text-sm font-bold text-slate-950">{item.q}</h3>
                <p className="text-xs text-slate-600 leading-relaxed">{item.a}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
