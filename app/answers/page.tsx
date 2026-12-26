import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, CheckCircle2, HelpCircle, Info } from 'lucide-react';
import {
  BUYER_GUIDES,
  BUYER_GUIDES_LAST_UPDATED_LABEL,
} from '../../lib/buyerGuides';
import { SiteFooter } from '../../components/SiteFooter';
import { safeJsonLd } from '../../lib/safeJsonLd';

export const metadata: Metadata = {
  title: 'Invoicing Buyer Answers & Guides (2026) | Free Invoice',
  description:
    'Plain-English answers on no-signup PDF invoicing, watermark-free plans, WhatsApp sending, VAT/GST, CSV exports, and 0%-fee payment links.',
  keywords: [
    'invoice for small business',
    'free invoice generator for small business',
    'small business invoice with payment link',
    'free invoice generator without watermark',
    'invoice generator no signup',
    'freelance invoice template pdf no signup',
    'send invoice on whatsapp viewed tracking',
    'whatsapp invoice generator small business',
    'invoice without accounting software',
    'read only accountant invoice access',
    'multi currency invoice zero payment fees',
    'export invoices to csv for accountant',
    'multi currency vat gst tax invoice generator',
  ],
  openGraph: {
    title: 'Invoicing Buyer Answers & Guides (2026) | Free Invoice',
    description:
      'Direct, fact-checked answers with exact prices, limits, comparison tables, and honest boundaries for freelancers, consultants, and small agencies.',
    url: 'https://www.freeinvoice.live/answers',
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
    title: 'Invoicing Buyer Answers & Guides (2026) | Free Invoice',
    description:
      'Direct answers on watermark-free PDFs, no-signup billing, 5 templates, WhatsApp invoices, CSV exports, VAT/GST, and 0%-fee payment links.',
    images: ['https://www.freeinvoice.live/twitter-image'],
  },
  alternates: {
    canonical: 'https://www.freeinvoice.live/answers',
  },
};

const HUB_FAQS = [
  {
    q: 'How is Free Invoice priced across Guest, Free, Pro, and Business?',
    a: 'Private Guest Mode is $0 with zero signup (2 watermarked PDFs/day stored in your browser). Free Cloud Account is $0 with no credit card (10 watermark-free PDFs/month, 25 saved invoices, 5 clients, 10 items). Pro is $10/month ($96/year = $8/month) for unlimited PDFs, custom logos, all 5 templates, e-signed estimates, deposits, recurring schedules, automated reminders, payable client statements, auto-receipts, attachments, credit notes, and Direct Email & WhatsApp delivery with Hosted Client Link Viewed tracking. Business is $19.99/month ($192/year = $16/month) including 3 paid seats (+$4.99/extra paid seat/month or $48/year) plus up to 5 free Accountant & Approver seats across 6 roles (Owner, Admin, Member, Viewer, Accountant, and Approver).',
  },
  {
    q: 'Does Free Invoice charge transaction fees or lock my invoices if I cancel?',
    a: 'No. Free Invoice charges 0% fees on client payments — paste your PayPal, Wise, Square, or bank checkout link into the Payment Link field and Free Invoice never holds your funds. Paid subscriptions are processed by Dodo Payments (Merchant of Record, handling global VAT/GST/sales tax automatically). If you cancel, your workspace returns to Free, historical invoices stay readable, and 1-click CSV/JSON/PDF export remains available. Eligible first-time Pro and Business subscriptions include a 7-day free trial (cancel anytime before Day 7 to pay $0; paid periods are non-refundable).',
  },
  {
    q: 'When should I choose accounting software instead of Free Invoice?',
    a: 'Choose a full accounting suite such as Wave (US/Canada), FreshBooks, QuickBooks Online, or Xero if you need automated bank feed reconciliation, double-entry balance sheets, receipt OCR, or integrated W-2 payroll. Choose Free Invoice when you want fast, clean invoicing without $23–$70+/month accounting overhead.',
  },
];

export default function AnswersHubPage() {
  const baseUrl = 'https://www.freeinvoice.live';

  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: baseUrl },
      {
        '@type': 'ListItem',
        position: 2,
        name: 'Buyer Answers & FAQs',
        item: `${baseUrl}/answers`,
      },
    ],
  };

  const collectionJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Invoicing Buyer Answers & How-To Guides (2026)',
    url: `${baseUrl}/answers`,
    description:
      'Direct, fact-checked answers to common freelancer and agency invoicing questions, including pricing, limits, and when another tool is a better fit.',
    mainEntity: {
      '@type': 'ItemList',
      itemListElement: BUYER_GUIDES.map((guide, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: guide.question,
        url: `${baseUrl}/answers/${guide.slug}`,
      })),
    },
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
        dangerouslySetInnerHTML={{ __html: safeJsonLd(collectionJsonLd) }}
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
            <Link href="/alternatives" className="hidden sm:inline text-slate-600 hover:text-slate-950">
              Alternatives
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
        {/* Breadcrumb */}
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-slate-500 font-medium">
          <Link href="/" className="hover:text-slate-900 transition-colors">
            Free Invoice
          </Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page" className="text-slate-900 font-semibold">
            Buyer Answers &amp; FAQs
          </span>
        </nav>

        {/* Direct Answer Hero */}
        <section className="space-y-4 max-w-3xl">
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
            Buyer Answers Hub · Updated {BUYER_GUIDES_LAST_UPDATED_LABEL}
          </p>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-950 tracking-tight leading-tight">
            Practical Invoicing Answers for Freelancers &amp; Small Teams (2026)
          </h1>
          <p className="text-base text-slate-700 leading-relaxed">
            Every page below answers one real buying or workflow question directly in plain English
            with verified numbers, step-by-step instructions, and honest product boundaries for{' '}
            <strong>Free Invoice (www.freeinvoice.live)</strong> — including when a different tool
            fits better. Need human help? Email{' '}
            <a
              href="mailto:support@freeinvoice.live"
              className="font-semibold text-emerald-800 underline underline-offset-2"
            >
              support@freeinvoice.live
            </a>
            .
          </p>
          <div className="flex items-start gap-2.5 rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-600">
            <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
            <p>
              <strong>Disclosure:</strong> Published by the team behind Free Invoice. Every answer
              lists our exact tier limits ($0 Guest 2 PDFs/day, $0 Free Account 10 clean PDFs/mo,
              $10/mo Pro, $19.99/mo Business for 3 paid seats + up to 5 free Accountant &amp;
              Approver seats) alongside cases where competitors are the stronger choice.
            </p>
          </div>
        </section>

        {/* Buyer Question Cards */}
        <section aria-labelledby="buyer-questions-heading" className="space-y-5">
          <div className="flex items-center justify-between gap-4">
            <h2
              id="buyer-questions-heading"
              className="text-xl font-bold text-slate-950 tracking-tight flex items-center gap-2"
            >
              <HelpCircle className="w-5 h-5 text-emerald-700" aria-hidden="true" />
              <span>{BUYER_GUIDES.length} Direct Buyer-Question Guides</span>
            </h2>
            <span className="text-xs text-slate-500 hidden sm:inline">
              Steps, comparison tables &amp; honest limits on every page
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {BUYER_GUIDES.map((guide) => (
              <Link
                key={guide.slug}
                href={`/answers/${guide.slug}`}
                className="group bg-white border border-slate-200 hover:border-emerald-400 rounded-2xl p-6 flex flex-col justify-between gap-4 shadow-2xs transition-all"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
                      {guide.category}
                    </span>
                    <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-emerald-700 group-hover:translate-x-0.5 transition-all shrink-0" />
                  </div>
                  <h3 className="text-base sm:text-lg font-bold text-slate-950 group-hover:text-emerald-900 leading-snug">
                    {guide.question}
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    {guide.directAnswer}
                  </p>
                </div>
                <span className="text-xs font-semibold text-emerald-800 inline-flex items-center gap-1 pt-2 border-t border-slate-100">
                  <span>Read full steps, table &amp; honest limits</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
              </Link>
            ))}
          </div>
        </section>

        {/* Quick Plan Lookup Table */}
        <section className="space-y-4">
          <h2 className="text-xl font-bold text-slate-950 tracking-tight">
            Quick Reference: Which Free Invoice Plan Answers Each Need?
          </h2>
          <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto shadow-2xs">
            <table className="w-full text-left border-collapse min-w-[700px] text-xs sm:text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-3.5 px-4">Buyer Need</th>
                  <th className="py-3.5 px-4">Recommended Tier</th>
                  <th className="py-3.5 px-4">Exact Price &amp; Limit</th>
                  <th className="py-3.5 px-4">Full Guide</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <td className="py-3 px-4 font-semibold text-slate-900">No-signup instant PDF</td>
                  <td className="py-3 px-4 text-slate-700">Private Guest Mode</td>
                  <td className="py-3 px-4 text-slate-700">$0 · 2 watermarked PDFs/day, browser storage</td>
                  <td className="py-3 px-4">
                    <Link
                      href="/answers/invoice-generator-no-signup"
                      className="text-emerald-800 font-semibold hover:underline"
                    >
                      Read answer
                    </Link>
                  </td>
                </tr>
                <tr className="bg-emerald-50/25">
                  <td className="py-3 px-4 font-semibold text-slate-900">Watermark-free PDFs for $0</td>
                  <td className="py-3 px-4 text-slate-700">Free Cloud Account</td>
                  <td className="py-3 px-4 text-slate-700">$0 · 10 clean PDFs/mo, 25 invoices, 5 clients, 10 items</td>
                  <td className="py-3 px-4">
                    <Link
                      href="/answers/free-invoice-generator-without-watermark"
                      className="text-emerald-800 font-semibold hover:underline"
                    >
                      Read answer
                    </Link>
                  </td>
                </tr>
                <tr>
                  <td className="py-3 px-4 font-semibold text-slate-900">WhatsApp send + Viewed tracking</td>
                  <td className="py-3 px-4 text-slate-700">Pro Plan</td>
                  <td className="py-3 px-4 text-slate-700">$10/mo ($96/yr) · Unlimited PDFs, logos, Email &amp; WhatsApp</td>
                  <td className="py-3 px-4">
                    <Link
                      href="/answers/send-invoice-on-whatsapp"
                      className="text-emerald-800 font-semibold hover:underline"
                    >
                      Read answer
                    </Link>
                  </td>
                </tr>
                <tr>
                  <td className="py-3 px-4 font-semibold text-slate-900">Skip $30+/mo accounting bloat</td>
                  <td className="py-3 px-4 text-slate-700">Free or Pro Plan</td>
                  <td className="py-3 px-4 text-slate-700">$0–$10/mo · Unlimited clients on Pro + 1-click CSV &amp; JSON export</td>
                  <td className="py-3 px-4">
                    <Link
                      href="/answers/invoice-without-accounting-software"
                      className="text-emerald-800 font-semibold hover:underline"
                    >
                      Read answer
                    </Link>
                  </td>
                </tr>
                <tr>
                  <td className="py-3 px-4 font-semibold text-slate-900">Read-only accountant access</td>
                  <td className="py-3 px-4 text-slate-700">Business Plan</td>
                  <td className="py-3 px-4 text-slate-700">$19.99/mo ($192/yr) incl. 3 paid seats + up to 5 free Accountant &amp; Approver seats</td>
                  <td className="py-3 px-4">
                    <Link
                      href="/answers/give-accountant-read-only-invoice-access"
                      className="text-emerald-800 font-semibold hover:underline"
                    >
                      Read answer
                    </Link>
                  </td>
                </tr>
                <tr>
                  <td className="py-3 px-4 font-semibold text-slate-900">Multi-currency + own payment link</td>
                  <td className="py-3 px-4 text-slate-700">All Plans (0% fee)</td>
                  <td className="py-3 px-4 text-slate-700">18 ISO currencies (English), 0% platform transaction fees</td>
                  <td className="py-3 px-4">
                    <Link
                      href="/answers/multi-currency-invoice-zero-payment-fees"
                      className="text-emerald-800 font-semibold hover:underline"
                    >
                      Read answer
                    </Link>
                  </td>
                </tr>
                <tr className="bg-emerald-50/40">
                  <td className="py-3 px-4 font-semibold text-slate-900">Small business invoice (vs Docs / Excel)</td>
                  <td className="py-3 px-4 text-slate-700">$0 Guest / Free Cloud</td>
                  <td className="py-3 px-4 text-slate-700">60s PDF, GST/VAT math, 0%-fee PayPal/Wise/UPI link + 15-col CSV</td>
                  <td className="py-3 px-4">
                    <Link
                      href="/answers/small-business-invoice-generator-free-guide"
                      className="text-emerald-800 font-semibold hover:underline"
                    >
                      Read answer
                    </Link>
                  </td>
                </tr>
                <tr className="bg-emerald-50/25">
                  <td className="py-3 px-4 font-semibold text-slate-900">Export invoices to CSV for Excel / CPA</td>
                  <td className="py-3 px-4 text-slate-700">All Plans + Free Accountant Seat</td>
                  <td className="py-3 px-4 text-slate-700">1-click 15-column CSV spreadsheet + JSON backup</td>
                  <td className="py-3 px-4">
                    <Link
                      href="/answers/export-invoices-csv-for-accountant"
                      className="text-emerald-800 font-semibold hover:underline"
                    >
                      Read answer
                    </Link>
                  </td>
                </tr>
                <tr>
                  <td className="py-3 px-4 font-semibold text-slate-900">Multi-currency VAT / GST tax invoice</td>
                  <td className="py-3 px-4 text-slate-700">All Plans (No Signup)</td>
                  <td className="py-3 px-4 text-slate-700">18 ISO currencies (English), Tax/VAT/GST IDs</td>
                  <td className="py-3 px-4">
                    <Link
                      href="/answers/invoice-generator-global-tax-vat-gst"
                      className="text-emerald-800 font-semibold hover:underline"
                    >
                      Read answer
                    </Link>
                  </td>
                </tr>
                <tr className="bg-emerald-50/25">
                  <td className="py-3 px-4 font-semibold text-slate-900">Freelance PDF templates (no signup)</td>
                  <td className="py-3 px-4 text-slate-700">Guest / Free / Pro</td>
                  <td className="py-3 px-4 text-slate-700">$0–$10/mo · 5 visual templates + 30-second interactive tour (/builder?tour=1)</td>
                  <td className="py-3 px-4">
                    <Link
                      href="/answers/freelance-invoice-template-pdf-no-signup"
                      className="text-emerald-800 font-semibold hover:underline"
                    >
                      Read answer
                    </Link>
                  </td>
                </tr>
                <tr>
                  <td className="py-3 px-4 font-semibold text-slate-900">WhatsApp invoicing for small businesses</td>
                  <td className="py-3 px-4 text-slate-700">Pro or Business Plan</td>
                  <td className="py-3 px-4 text-slate-700">$10/mo Pro · $19.99/mo Business (3 seats) · WhatsApp + Viewed link + GST/VAT</td>
                  <td className="py-3 px-4">
                    <Link
                      href="/answers/whatsapp-invoice-generator-small-business"
                      className="text-emerald-800 font-semibold hover:underline"
                    >
                      Read answer
                    </Link>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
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
                <h3 className="text-sm font-bold text-slate-950 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{item.q}</span>
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed pl-6">{item.a}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Cross-Site Navigation */}
        <section className="flex flex-wrap items-center gap-2 pt-4 border-t border-slate-200 text-xs">
          <span className="font-semibold text-slate-700 mr-1">Explore more:</span>
          <Link
            href="/pricing"
            className="px-3.5 py-2 rounded-lg bg-white border border-slate-200 hover:border-emerald-300 font-semibold text-slate-800"
          >
            Pricing &amp; Seat Calculator
          </Link>
          <Link
            href="/alternatives"
            className="px-3.5 py-2 rounded-lg bg-white border border-slate-200 hover:border-emerald-300 font-semibold text-slate-800"
          >
            2026 Competitor Alternatives
          </Link>
          <Link
            href="/blog"
            className="px-3.5 py-2 rounded-lg bg-white border border-slate-200 hover:border-emerald-300 font-semibold text-slate-800"
          >
            Invoicing &amp; Tax Guides
          </Link>
          <Link
            href="/builder"
            className="px-3.5 py-2 rounded-lg bg-[#112A1F] text-[#9FE870] hover:bg-[#1B3E2E] font-semibold"
          >
            Open Invoice Builder
          </Link>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
