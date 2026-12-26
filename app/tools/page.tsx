import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, FileText, Printer, ShieldCheck } from 'lucide-react';
import { TOOL_PRESETS, TOOL_PRESETS_LAST_MODIFIED_ISO } from '../../lib/toolPresets';
import { SiteFooter } from '../../components/SiteFooter';
import { safeJsonLd } from '../../lib/safeJsonLd';

export const metadata: Metadata = {
  title: 'Free Invoice, Receipt & Purchase Order Generators | Free Invoice',
  description:
    'Six free, zero-signup document generators for contractors, freelancers, consultants, auto repair shops, payment receipts, and purchase orders. Print or save as PDF.',
  openGraph: {
    title: 'Free Invoice, Receipt & Purchase Order Generators | Free Invoice',
    description:
      'Edit directly in your browser with zero signup and print or save as PDF. Built by Free Invoice for contractors, freelancers, consultants, and small shops.',
    url: 'https://www.freeinvoice.live/tools',
    siteName: 'Free Invoice',
    type: 'website',
    images: [
      {
        url: 'https://www.freeinvoice.live/opengraph-image',
        width: 1200,
        height: 630,
        alt: 'Free Invoice — Free Invoice, Receipt & Purchase Order Generators',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Free Invoice, Receipt & Purchase Order Generators',
    description:
      'Six browser-only, zero-signup PDF document generators for invoices, payment receipts, and purchase orders.',
    images: ['https://www.freeinvoice.live/twitter-image'],
  },
  alternates: {
    canonical: 'https://www.freeinvoice.live/tools',
  },
};

export default function ToolsHubPage() {
  const baseUrl = 'https://www.freeinvoice.live';

  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: baseUrl },
      { '@type': 'ListItem', position: 2, name: 'Free Tools', item: `${baseUrl}/tools` },
    ],
  };

  const collectionJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Free Invoice, Receipt & Purchase Order Generators',
    url: `${baseUrl}/tools`,
    dateModified: `${TOOL_PRESETS_LAST_MODIFIED_ISO}T00:00:00.000Z`,
    description:
      'Six free zero-signup browser tools for creating printable invoices, payment receipts, and purchase orders.',
    mainEntity: {
      '@type': 'ItemList',
      itemListElement: TOOL_PRESETS.map((preset, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: preset.title,
        url: `${baseUrl}/tools/${preset.slug}`,
      })),
    },
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-slate-900">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(collectionJsonLd) }}
      />

      <header className="no-print bg-white/95 backdrop-blur-xs border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-2 sm:gap-4">
          <Link
            href="/builder"
            className="inline-flex items-center gap-1.5 sm:gap-2 min-h-[44px] sm:min-h-[36px] text-xs sm:text-sm font-semibold text-slate-800 hover:text-slate-950 transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="sm:hidden">Builder</span>
            <span className="hidden sm:inline">Back to Invoice Builder</span>
          </Link>
          <div className="flex items-center gap-2 sm:gap-3 text-xs font-semibold shrink-0">
            <Link
              href="/pricing"
              className="hidden sm:inline-flex items-center min-h-[36px] px-2 text-slate-600 hover:text-slate-950 whitespace-nowrap"
            >
              Pricing
            </Link>
            <Link
              href="/compare"
              className="hidden md:inline-flex items-center min-h-[36px] px-2 text-slate-600 hover:text-slate-950 whitespace-nowrap"
            >
              Compare
            </Link>
            <Link
              href="/blog"
              className="hidden sm:inline-flex items-center min-h-[36px] px-2 text-slate-600 hover:text-slate-950 whitespace-nowrap"
            >
              Blog
            </Link>
            <Link
              href="/builder"
              className="inline-flex items-center justify-center min-h-[44px] sm:min-h-[36px] px-3.5 py-2 rounded-lg bg-[#047857] hover:bg-[#065F46] text-white transition-colors whitespace-nowrap shrink-0"
            >
              <span className="sm:hidden">Open Builder</span>
              <span className="hidden sm:inline">Open Full Builder</span>
            </Link>
          </div>
        </div>
      </header>

      <main
        id="main-content"
        className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-12"
      >
        <nav
          aria-label="Breadcrumb"
          className="no-print flex items-center gap-2 text-xs text-slate-600 font-medium"
        >
          <Link href="/" className="hover:text-slate-900 transition-colors">
            Home
          </Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page" className="text-slate-900 font-semibold">
            Free Tools
          </span>
        </nav>

        <section className="space-y-4 max-w-3xl">
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
            Free Browser Generators · Zero Signup
          </p>
          <h1 className="font-serif text-3xl sm:text-5xl font-normal text-slate-950 tracking-tight leading-[1.1]">
            Free Invoice, Receipt &amp; Purchase Order Generators
          </h1>
          <p className="text-base text-slate-700 leading-relaxed">
            Pick a preset pre-loaded with realistic line items, terms, and tax math. Every tool
            runs strictly inside your browser with zero login wall — edit the fields and print or
            save a clean PDF immediately.
          </p>
          <div className="flex flex-wrap items-center gap-4 pt-1 text-xs font-semibold text-slate-700">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-700" aria-hidden="true" />
              <span>Local-only state (no signup)</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Printer className="w-4 h-4 text-emerald-700" aria-hidden="true" />
              <span>1-click Print / Save as PDF</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-emerald-700" aria-hidden="true" />
              <span>18 ISO currencies</span>
            </span>
          </div>
        </section>

        <section aria-labelledby="fee-calc-banner-heading">
          <Link
            href="/tools/payment-fee-calculator"
            className="group flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl bg-[#0F172A] text-white p-6 hover:bg-slate-900 transition-colors"
          >
            <div className="space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                Free Savings Calculator · Zero Signup
              </p>
              <h2 id="fee-calc-banner-heading" className="text-lg font-bold">
                Invoice Payment Fee Savings Calculator
              </h2>
              <p className="text-xs sm:text-sm text-slate-300">
                See how much 2.9%–3.5% payment fees cost you each year vs 0% Free Invoice platform fees.
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-500 group-hover:bg-emerald-400 text-slate-950 text-xs font-bold shrink-0">
              <span>Calculate Savings</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
          </Link>
        </section>

        <section aria-labelledby="tools-grid-heading" className="space-y-5">
          <h2 id="tools-grid-heading" className="text-xl font-bold text-slate-950 tracking-tight">
            {TOOL_PRESETS.length} Ready-to-Use Document Generators
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {TOOL_PRESETS.map((preset) => (
              <Link
                key={preset.slug}
                href={`/tools/${preset.slug}`}
                className="group bg-white border border-slate-200 hover:border-emerald-400 rounded-2xl p-6 flex flex-col justify-between gap-4 shadow-2xs transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
                      {preset.category}
                    </span>
                    <span className="text-[11px] font-mono font-semibold text-slate-500">
                      {preset.numberPrefix}1001
                    </span>
                  </div>
                  <h3 className="text-base sm:text-lg font-bold text-slate-950 group-hover:text-emerald-900 leading-snug">
                    {preset.title}
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    {preset.shortDescription}
                  </p>
                </div>
                <span className="text-xs font-semibold text-emerald-800 inline-flex items-center gap-1.5 pt-3 border-t border-slate-100">
                  <span>Open free generator</span>
                  <ArrowRight
                    className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </span>
              </Link>
            ))}
          </div>
        </section>

        <section className="no-print bg-[#0F172A] text-white rounded-2xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h2 className="text-lg font-bold">Need cloud history, saved clients, or Email &amp; WhatsApp?</h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Move into the full Free Invoice builder anytime for saved templates, client lists,
              CSV/JSON exports, and optional hosted links on paid plans.
            </p>
          </div>
          <Link
            href="/builder"
            className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs sm:text-sm font-bold shrink-0 transition-colors"
          >
            <span>Open Full Invoice Builder</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
