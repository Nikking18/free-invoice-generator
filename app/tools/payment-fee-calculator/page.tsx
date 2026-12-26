import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, CheckCircle2 } from 'lucide-react';
import { PaymentFeeCalculator } from '../../../components/PaymentFeeCalculator';
import { SiteFooter } from '../../../components/SiteFooter';
import { safeJsonLd } from '../../../lib/safeJsonLd';

const PAGE_URL = 'https://www.freeinvoice.live/tools/payment-fee-calculator';

const CALCULATOR_FAQS = [
  {
    q: 'Does Free Invoice take a percentage cut on my invoices?',
    a: 'No. Free Invoice charges a 0% platform fee on every tier — Guest ($0), Free Cloud ($0), Pro ($10/mo), and Business ($19.99/mo). You paste your own Payment Link or bank transfer instructions directly on the invoice.',
  },
  {
    q: 'If I add a card link, do I still pay my external processor fee?',
    a: 'Yes. Free Invoice adds zero markup, so you keep 100% of what your bank or payment processor settles. Switching regular B2B clients to ACH, Interac e-Transfer, Faster Payments, PayID, or direct bank transfer is how small businesses capture the full savings shown above.',
  },
  {
    q: 'How much does a 3.5% invoice fee actually cost per year?',
    a: 'At $60,000 in annual billed revenue, a 3.5% fee takes $2,100 per year ($10,500 over 5 years) directly out of your net profit — enough to pay for over 21 years of Free Invoice Pro ($96/yr billed yearly).',
  },
  {
    q: 'Does this calculator send my revenue numbers to a server?',
    a: 'No. Every calculation runs locally inside your browser with zero signup required.',
  },
] as const;

export const metadata: Metadata = {
  title: 'Invoice Payment Fee Calculator — 0% vs 3.5% | Free Invoice',
  description:
    'Free browser calculator showing how much 2.9%–3.5% invoice payment fees cost your business every year vs 0% platform fees on Free Invoice.',
  openGraph: {
    title: 'Invoice Payment Fee Savings Calculator (0% vs 3.5%) | Free Invoice',
    description:
      'Calculate your annual and 5-year fee leak from 2.9%–3.5% payment links and compare against 0% Free Invoice platform fees.',
    url: PAGE_URL,
    siteName: 'Free Invoice',
    type: 'website',
    images: [
      {
        url: 'https://www.freeinvoice.live/opengraph-image',
        width: 1200,
        height: 630,
        alt: 'Free Invoice — Payment Fee Savings Calculator',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Invoice Payment Fee Calculator — 0% vs 3.5% Fees',
    description:
      'See how much 2.9%–3.5% invoice fees cost you every year — runs locally in your browser with zero signup.',
    images: ['https://www.freeinvoice.live/twitter-image'],
  },
  alternates: {
    canonical: PAGE_URL,
  },
};

export default function PaymentFeeCalculatorPage() {
  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://www.freeinvoice.live' },
      { '@type': 'ListItem', position: 2, name: 'Free Tools', item: 'https://www.freeinvoice.live/tools' },
      { '@type': 'ListItem', position: 3, name: 'Payment Fee Calculator', item: PAGE_URL },
    ],
  };

  const appJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'Free Invoice Payment Fee Savings Calculator',
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    url: PAGE_URL,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    description:
      'Calculate annual and 5-year invoicing payment fee leaks at 2.9%–3.5% vs 0% Free Invoice platform fees.',
  };

  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: CALCULATOR_FAQS.map((item) => ({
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
        dangerouslySetInnerHTML={{ __html: safeJsonLd(appJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd) }}
      />

      <header className="no-print bg-white/95 backdrop-blur-xs border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
          <Link
            href="/tools"
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-800 hover:text-slate-950 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>All Free Tools</span>
          </Link>
          <div className="flex items-center gap-3 text-xs font-semibold">
            <Link href="/pricing" className="text-slate-600 hover:text-slate-950">
              Pricing
            </Link>
            <Link
              href="/builder?utm_source=fee_calculator&utm_medium=free_tool"
              className="px-3.5 py-2 rounded-lg bg-[#047857] hover:bg-[#065F46] text-white transition-colors"
            >
              Open Builder Free
            </Link>
          </div>
        </div>
      </header>

      <main
        id="main-content"
        className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-12"
      >
        <section className="space-y-4 max-w-3xl">
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
            Free Browser Calculator · No Signup
          </p>
          <h1 className="font-serif text-3xl sm:text-5xl font-normal text-slate-950 tracking-tight leading-[1.1]">
            Invoice Payment Fee Savings Calculator
          </h1>
          <p className="text-base text-slate-700 leading-relaxed">
            Most invoicing apps take <strong>2.9% to 3.5%</strong> every time a client pays you.
            Enter your yearly billing below to see what percentage cuts actually cost over 1 and 5
            years — and how much you keep with a <strong>0%-fee Payment Link</strong> and direct
            bank transfers.
          </p>
        </section>

        <PaymentFeeCalculator />

        {/* 3 Practical Ways to Keep More Revenue */}
        <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-5">
          <h2 className="text-xl font-bold text-slate-950 tracking-tight">
            3 Simple Habits That Stop Fee Leaks Immediately
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 text-xs sm:text-sm text-slate-700 leading-relaxed">
            <div className="space-y-1.5">
              <p className="font-bold text-slate-950 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                <span>1. Lead with bank transfer</span>
              </p>
              <p>
                Put ACH (US), Interac e-Transfer (Canada), Faster Payments (UK), PayID (Australia),
                or SEPA/bank wire right next to the total due on B2B invoices.
              </p>
            </div>
            <div className="space-y-1.5">
              <p className="font-bold text-slate-950 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                <span>2. Keep card links optional</span>
              </p>
              <p>
                Paste your own checkout link into Free Invoice&apos;s Payment Link field as a
                convenience fallback rather than paying 3.5% on $5,000+ repeat retainers.
              </p>
            </div>
            <div className="space-y-1.5">
              <p className="font-bold text-slate-950 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                <span>3. Avoid payout freezes</span>
              </p>
              <p>
                When funds settle straight to your own bank account, no invoicing app sits between
                you and your revenue or holds milestone payouts for review.
              </p>
            </div>
          </div>
        </section>

        {/* FAQs */}
        <section className="space-y-4">
          <h2 className="text-xl font-bold text-slate-950 tracking-tight">
            Frequently Asked Questions
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {CALCULATOR_FAQS.map((item) => (
              <div
                key={item.q}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5"
              >
                <h3 className="text-sm font-bold text-slate-950">{item.q}</h3>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{item.a}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Related Links */}
        <section className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-200 text-xs font-semibold">
          <Link
            href="/builder?utm_source=fee_calculator&utm_medium=free_tool"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white"
          >
            <span>Open Invoice Builder</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
          <Link
            href="/tools"
            className="px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800"
          >
            Free Invoice Templates &amp; Tools
          </Link>
          <Link
            href="/compare"
            className="px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800"
          >
            Compare 10 Invoicing Apps
          </Link>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
