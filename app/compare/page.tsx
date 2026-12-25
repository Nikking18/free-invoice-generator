import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Scale } from 'lucide-react';
import {
  COMPARISON_GUIDES,
  MARKET_ALTERNATIVES_TABLE,
  PRICES_VERIFIED_DATE,
} from '../../lib/comparisons';
import { SiteFooter } from '../../components/SiteFooter';
import { safeJsonLd } from '../../lib/safeJsonLd';

export const metadata: Metadata = {
  title: 'Compare Free Invoice vs Top Invoicing Tools (2026)',
  description:
    'Head-to-head 2026 comparisons of Free Invoice vs Wave, QuickBooks, FreshBooks, Xero, Zoho, PayPal, Square, Invoice Simple, BILL & Invoice2go.',
  keywords: [
    'compare invoice generators 2026',
    'free invoice vs wave',
    'free invoice vs quickbooks',
    'free invoice vs freshbooks',
    'free invoice vs zoho invoice',
    'free invoice vs xero',
    'invoice software comparison',
  ],
  openGraph: {
    title: 'Compare Free Invoice vs Top Invoicing Tools (2026) | Free Invoice',
    description:
      'Honest side-by-side 2026 comparisons across pricing, watermarks, no-signup Guest Mode, transaction fees, and team seats.',
    url: 'https://www.freeinvoice.live/compare',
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
    title: 'Compare Free Invoice vs Top Invoicing Tools (2026) | Free Invoice',
    description:
      'Side-by-side 2026 invoicing comparisons across Wave, QuickBooks, FreshBooks, Xero, Zoho, PayPal, Square, Invoice Simple, BILL, and Invoice2go.',
    images: ['https://www.freeinvoice.live/twitter-image'],
  },
  alternates: {
    canonical: 'https://www.freeinvoice.live/compare',
  },
};

export default function CompareIndexPage() {
  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://www.freeinvoice.live' },
      {
        '@type': 'ListItem',
        position: 2,
        name: 'Compare Invoicing Tools',
        item: 'https://www.freeinvoice.live/compare',
      },
    ],
  };

  const itemListJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: '2026 Head-to-Head Invoice Generator Comparisons',
    itemListElement: COMPARISON_GUIDES.map((guide, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: guide.title,
      url: `https://www.freeinvoice.live/compare/${guide.slug}`,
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
        dangerouslySetInnerHTML={{ __html: safeJsonLd(itemListJsonLd) }}
      />

      <header className="bg-white/95 backdrop-blur-xs border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-2 sm:gap-4">
          <Link
            href="/builder"
            className="inline-flex items-center gap-1.5 sm:gap-2 min-h-[44px] sm:min-h-[36px] text-xs sm:text-sm font-semibold text-slate-800 hover:text-slate-950 transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="sm:hidden">Builder</span>
            <span className="hidden sm:inline">Back to Invoice Generator</span>
          </Link>
          <div className="flex items-center gap-2 sm:gap-3 text-xs font-semibold shrink-0">
            <Link
              href="/alternatives"
              className="hidden md:inline-flex items-center min-h-[36px] px-2 text-slate-600 hover:text-slate-950 whitespace-nowrap"
            >
              All {MARKET_ALTERNATIVES_TABLE.length} Alternatives
            </Link>
            <Link
              href="/tools"
              className="hidden sm:inline-flex items-center min-h-[36px] px-2 text-slate-600 hover:text-slate-950 whitespace-nowrap"
            >
              Free Tools
            </Link>
            <Link
              href="/pricing"
              className="hidden sm:inline-flex items-center min-h-[36px] px-2 text-slate-600 hover:text-slate-950 whitespace-nowrap"
            >
              Pricing
            </Link>
            <Link
              href="/blog"
              className="hidden md:inline-flex items-center min-h-[36px] px-2 text-slate-600 hover:text-slate-950 whitespace-nowrap"
            >
              Blog
            </Link>
            <Link
              href="/builder"
              className="inline-flex items-center justify-center min-h-[44px] sm:min-h-[36px] px-3.5 py-2 rounded-lg bg-[#047857] hover:bg-[#065F46] text-white transition-colors whitespace-nowrap shrink-0"
            >
              <span className="sm:hidden">Start Free</span>
              <span className="hidden sm:inline">Try Free (No Signup)</span>
            </Link>
          </div>
        </div>
      </header>

      <main
        id="main-content"
        className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-10"
      >
        <section className="space-y-4 max-w-3xl">
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700 inline-flex items-center gap-1.5">
            <Scale className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Head-to-Head Comparisons · Prices verified {PRICES_VERIFIED_DATE}</span>
          </p>
          <h1 className="font-serif text-3xl sm:text-5xl font-normal text-slate-950 tracking-tight leading-[1.1]">
            Compare Free Invoice vs Top Invoicing Tools (2026)
          </h1>
          <p className="text-base text-slate-700 leading-relaxed">
            Explore honest, fact-checked comparisons between{' '}
            <strong>Free Invoice (freeinvoice.live)</strong> and {COMPARISON_GUIDES.length} leading
            invoicing platforms — covering real prices, no-signup privacy, watermarks, transaction
            fees, team roles, and when each competitor is the better fit.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/builder"
              className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#047857] hover:bg-[#065F46] text-xs font-semibold text-white transition-colors"
            >
              <span>Open Free Invoice Builder</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
            <Link
              href="/alternatives"
              className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2.5 rounded-xl bg-white border border-slate-300 hover:border-emerald-400 text-xs font-semibold text-slate-900 transition-colors"
            >
              <span>View Full {MARKET_ALTERNATIVES_TABLE.length}-Tool Matrix</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        </section>

        <section aria-label="Head-to-head comparison guides" className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {COMPARISON_GUIDES.map((guide) => (
            <Link
              key={guide.slug}
              href={`/compare/${guide.slug}`}
              className="group bg-white border border-slate-200 hover:border-emerald-300 rounded-2xl p-6 space-y-2.5 shadow-2xs hover:shadow-md transition-[border-color,box-shadow] flex flex-col justify-between"
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                    Free Invoice vs {guide.competitorName}
                  </span>
                  <ArrowRight
                    className="w-4 h-4 text-slate-400 group-hover:text-emerald-700 transition-colors shrink-0"
                    aria-hidden="true"
                  />
                </div>
                <h2 className="text-base font-bold text-slate-950 group-hover:text-emerald-900">
                  {guide.title}
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed line-clamp-3">{guide.directAnswer}</p>
              </div>
              <p className="pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                Updated {guide.lastUpdated} · Verified {guide.priceCheckedDate}
              </p>
            </Link>
          ))}
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
