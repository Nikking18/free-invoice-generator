import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Info,
  Scale,
} from 'lucide-react';
import { BUYER_GUIDES, getBuyerGuideBySlug } from '../../../lib/buyerGuides';
import { SiteFooter } from '../../../components/SiteFooter';
import { safeJsonLd } from '../../../lib/safeJsonLd';

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateStaticParams() {
  return BUYER_GUIDES.map((guide) => ({ slug: guide.slug }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const guide = getBuyerGuideBySlug(slug);
  if (!guide) {
    return { title: 'Answer Not Found | Free Invoice' };
  }

  return {
    title: guide.metaTitle,
    description: guide.metaDescription,
    keywords: guide.keywords,
    openGraph: {
      title: guide.question,
      description: guide.metaDescription,
      url: `https://www.freeinvoice.live/answers/${guide.slug}`,
      siteName: 'Free Invoice',
      type: 'article',
      publishedTime: `${guide.lastUpdatedIso}T00:00:00.000Z`,
      modifiedTime: `${guide.lastUpdatedIso}T00:00:00.000Z`,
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
      title: guide.question,
      description: guide.metaDescription,
      images: ['https://www.freeinvoice.live/twitter-image'],
    },
    alternates: {
      canonical: `https://www.freeinvoice.live/answers/${guide.slug}`,
    },
  };
}

export default async function BuyerGuideDetailPage({ params }: PageProps) {
  const { slug } = await params;
  const guide = getBuyerGuideBySlug(slug);
  if (!guide) {
    notFound();
  }

  const baseUrl = 'https://www.freeinvoice.live';
  const pageUrl = `${baseUrl}/answers/${guide.slug}`;
  const otherGuides = BUYER_GUIDES.filter((item) => item.slug !== guide.slug);

  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: baseUrl },
      { '@type': 'ListItem', position: 2, name: 'Buyer Answers', item: `${baseUrl}/answers` },
      { '@type': 'ListItem', position: 3, name: guide.shortLabel, item: pageUrl },
    ],
  };

  const howToJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'HowTo',
    name: guide.question,
    description: guide.directAnswer,
    totalTime: guide.totalTimeIso,
    step: guide.steps.map((step, index) => ({
      '@type': 'HowToStep',
      position: index + 1,
      name: step.title,
      text: step.detail,
      url: `${pageUrl}#step-${index + 1}`,
    })),
  };

  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: guide.faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: { '@type': 'Answer', text: faq.answer },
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
        dangerouslySetInnerHTML={{ __html: safeJsonLd(howToJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd) }}
      />

      <header className="bg-white/95 backdrop-blur-xs border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <Link
            href="/answers"
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-800 hover:text-slate-950 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>All Buyer Answers</span>
          </Link>
          <div className="flex items-center gap-3 text-xs font-semibold">
            <Link href="/pricing" className="text-slate-600 hover:text-slate-950">
              Pricing
            </Link>
            <Link
              href="/alternatives"
              className="hidden sm:inline text-slate-600 hover:text-slate-950"
            >
              Alternatives
            </Link>
            <Link
              href="/builder"
              className="px-3.5 py-2 rounded-lg bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] transition-colors"
            >
              Open Invoice Builder
            </Link>
          </div>
        </div>
      </header>

      <main id="main-content" className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-12">
        {/* Breadcrumb */}
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-slate-500 font-medium">
          <Link href="/" className="hover:text-slate-900 transition-colors">
            Free Invoice
          </Link>
          <span aria-hidden="true">/</span>
          <Link href="/answers" className="hover:text-slate-900 transition-colors">
            Buyer Answers
          </Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page" className="text-slate-900 font-semibold truncate">
            {guide.shortLabel}
          </span>
        </nav>

        {/* Exact Buyer Question H1 + Direct 2-Sentence Answer */}
        <section className="space-y-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
            {guide.category} · Updated {guide.lastUpdated}
          </p>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-950 tracking-tight leading-tight">
            {guide.question}
          </h1>
          <div className="bg-white border border-emerald-200 rounded-2xl p-5 sm:p-6 shadow-2xs space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-800">
              Direct Answer
            </p>
            <p className="text-base text-slate-800 leading-relaxed">{guide.directAnswer}</p>
          </div>
          <div className="flex items-start gap-2.5 rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-600">
            <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
            <p>
              <strong>Disclosure:</strong> Published by Free Invoice (www.freeinvoice.live). Plan
              numbers and competitor tiers reflect public pricing verified in December 2026.
              Questions? Contact{' '}
              <a
                href="mailto:support@freeinvoice.live"
                className="font-semibold text-slate-800 underline"
              >
                support@freeinvoice.live
              </a>
              .
            </p>
          </div>
        </section>

        {/* Key Numbers Strip */}
        <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
          <h2 className="text-base font-bold text-slate-950">Key numbers at a glance</h2>
          <ul className="space-y-2 text-sm text-slate-700">
            {guide.keyFacts.map((fact) => (
              <li key={fact} className="flex items-start gap-2.5">
                <CheckCircle2
                  className="w-4 h-4 text-emerald-700 shrink-0 mt-1"
                  aria-hidden="true"
                />
                <span>{fact}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* Step-by-Step HowTo Section */}
        <section className="space-y-4">
          <h2 className="text-xl font-bold text-slate-950 tracking-tight">{guide.stepsHeading}</h2>
          <ol className="space-y-3">
            {guide.steps.map((step, index) => (
              <li
                key={step.title}
                id={`step-${index + 1}`}
                className="bg-white border border-slate-200 rounded-2xl p-5 flex items-start gap-4 shadow-2xs"
              >
                <span className="w-7 h-7 rounded-full bg-[#112A1F] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                  {index + 1}
                </span>
                <div className="space-y-1">
                  <h3 className="text-sm sm:text-base font-bold text-slate-950">{step.title}</h3>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{step.detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        {/* Plain-Text Comparison Table */}
        <section className="space-y-4">
          <h2 className="text-xl font-bold text-slate-950 tracking-tight">{guide.table.heading}</h2>
          <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto shadow-2xs">
            <table className="w-full text-left border-collapse min-w-[680px] text-xs sm:text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  {guide.table.columns.map((col) => (
                    <th key={col} className="py-3.5 px-4">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {guide.table.rows.map((row, rowIndex) => (
                  <tr
                    key={row[0]}
                    className={rowIndex === 0 ? 'bg-emerald-50/30' : 'hover:bg-slate-50/60'}
                  >
                    <td className="py-3.5 px-4 font-semibold text-slate-900 align-top">{row[0]}</td>
                    <td className="py-3.5 px-4 text-slate-700 align-top">{row[1]}</td>
                    <td className="py-3.5 px-4 text-slate-700 align-top">{row[2]}</td>
                    <td className="py-3.5 px-4 text-slate-600 align-top">{row[3]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Honest Limits + When Another Tool Fits Better */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-6 space-y-3">
            <h2 className="text-base font-bold text-slate-950 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-slate-600 shrink-0" aria-hidden="true" />
              <span>Honest limits of Free Invoice</span>
            </h2>
            <ul className="list-disc pl-5 space-y-2 text-xs sm:text-sm text-slate-700 leading-relaxed">
              {guide.honestLimits.map((limit) => (
                <li key={limit}>{limit}</li>
              ))}
            </ul>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
            <h2 className="text-base font-bold text-slate-950 flex items-center gap-2">
              <Scale className="w-4 h-4 text-slate-600 shrink-0" aria-hidden="true" />
              <span>When another tool fits better</span>
            </h2>
            <ul className="space-y-2.5 text-xs sm:text-sm text-slate-700 leading-relaxed">
              {guide.whenAnotherToolFits.map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <span
                    aria-hidden="true"
                    className="w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0 mt-2"
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Calm CTA Banner */}
        <section className="bg-[#112A1F] text-white rounded-2xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-bold">Try Free Invoice directly in your browser</h2>
            <p className="text-xs sm:text-sm text-slate-300">
              $0 Private Guest Mode (no signup) · $0 Free Cloud Account (10 watermark-free PDFs/mo) ·
              7-day free trial on Pro &amp; Business (cancel before Day 7 to pay $0).
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <Link
              href="/pricing"
              className="px-4 py-2.5 rounded-lg border border-slate-600 text-xs font-semibold text-white hover:bg-slate-800 transition-colors"
            >
              View Pricing
            </Link>
            <Link
              href="/builder"
              className="px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
            >
              <span>Create Free Invoice</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        </section>

        {/* Visible FAQs matching FAQPage JSON-LD */}
        <section className="space-y-4">
          <h2 className="text-xl font-bold text-slate-950 tracking-tight">
            Frequently Asked Questions
          </h2>
          <div className="space-y-3">
            {guide.faqs.map((faq) => (
              <div
                key={faq.question}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5"
              >
                <h3 className="text-sm font-bold text-slate-950">{faq.question}</h3>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{faq.answer}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Related Comparisons, Guides & Other Buyer Answers */}
        <section className="space-y-6 pt-4 border-t border-slate-200">
          <div className="space-y-3">
            <h2 className="text-sm font-bold text-slate-900">Related resources</h2>
            <div className="flex flex-wrap gap-2">
              {guide.relatedLinks.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className="px-3.5 py-2 rounded-lg bg-white border border-slate-200 hover:border-emerald-300 text-xs font-semibold text-slate-800"
                >
                  {link.label}
                </Link>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <h2 className="text-sm font-bold text-slate-900">More buyer answers</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {otherGuides.map((other) => (
                <Link
                  key={other.slug}
                  href={`/answers/${other.slug}`}
                  className="bg-white border border-slate-200 hover:border-emerald-300 rounded-xl p-4 space-y-1 transition-colors"
                >
                  <p className="text-[11px] font-semibold text-emerald-700">{other.category}</p>
                  <p className="text-xs font-bold text-slate-900 leading-snug">{other.question}</p>
                </Link>
              ))}
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
