import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, ArrowRight, CheckCircle2 } from 'lucide-react';
import { TOOL_PRESETS, getToolPresetBySlug } from '../../../lib/toolPresets';
import { ToolPresetGenerator } from '../../../components/ToolPresetGenerator';
import { SiteFooter } from '../../../components/SiteFooter';
import { safeJsonLd } from '../../../lib/safeJsonLd';

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateStaticParams() {
  return TOOL_PRESETS.map((preset) => ({ slug: preset.slug }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const preset = getToolPresetBySlug(slug);
  if (!preset) {
    return { title: 'Tool Not Found | Free Invoice' };
  }

  const pageUrl = `https://www.freeinvoice.live/tools/${preset.slug}`;
  return {
    title: preset.metaTitle,
    description: preset.metaDescription,
    openGraph: {
      title: preset.metaTitle,
      description: preset.metaDescription,
      url: pageUrl,
      siteName: 'Free Invoice',
      type: 'website',
      images: [
        {
          url: 'https://www.freeinvoice.live/opengraph-image',
          width: 1200,
          height: 630,
          alt: preset.metaTitle,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: preset.metaTitle,
      description: preset.metaDescription,
      images: ['https://www.freeinvoice.live/twitter-image'],
    },
    alternates: {
      canonical: pageUrl,
    },
  };
}

export default async function ToolPresetDetailPage({ params }: PageProps) {
  const { slug } = await params;
  const preset = getToolPresetBySlug(slug);
  if (!preset) {
    notFound();
  }

  const baseUrl = 'https://www.freeinvoice.live';
  const pageUrl = `${baseUrl}/tools/${preset.slug}`;
  const otherPresets = TOOL_PRESETS.filter((item) => item.slug !== preset.slug);

  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: baseUrl },
      { '@type': 'ListItem', position: 2, name: 'Free Tools', item: `${baseUrl}/tools` },
      { '@type': 'ListItem', position: 3, name: preset.title, item: pageUrl },
    ],
  };

  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: preset.faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: { '@type': 'Answer', text: faq.answer },
    })),
  };

  const softwareJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: preset.title,
    url: pageUrl,
    description: preset.metaDescription,
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Any Web Browser',
    dateModified: `${preset.lastUpdatedIso}T00:00:00.000Z`,
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'USD',
      description: 'Free zero-signup browser generator with print / save as PDF.',
    },
    publisher: {
      '@type': 'Organization',
      name: 'Free Invoice',
      url: baseUrl,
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
        dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(softwareJsonLd) }}
      />

      <header className="no-print bg-white/95 backdrop-blur-xs border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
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
              href="/builder"
              className="px-3.5 py-2 rounded-lg bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] transition-colors"
            >
              Open Full Builder
            </Link>
          </div>
        </div>
      </header>

      <main
        id="main-content"
        className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-12"
      >
        <div className="no-print space-y-4 max-w-4xl">
          <nav
            aria-label="Breadcrumb"
            className="flex items-center gap-2 text-xs text-slate-500 font-medium"
          >
            <Link href="/" className="hover:text-slate-900 transition-colors">
              Free Invoice
            </Link>
            <span aria-hidden="true">/</span>
            <Link href="/tools" className="hover:text-slate-900 transition-colors">
              Free Tools
            </Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page" className="text-slate-900 font-semibold truncate">
              {preset.title}
            </span>
          </nav>

          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
            {preset.category} · Updated {preset.lastUpdatedIso}
          </p>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-950 tracking-tight leading-tight">
            {preset.h1}
          </h1>
          <p className="text-base text-slate-700 leading-relaxed">{preset.directAnswer}</p>
        </div>

        {/* Interactive Zero-Signup Generator */}
        <ToolPresetGenerator preset={preset} />

        {/* Tips */}
        <section className="no-print bg-white border border-slate-200 rounded-2xl p-6 space-y-4 max-w-4xl">
          <h2 className="text-lg font-bold text-slate-950 tracking-tight">
            Quick tips before you send
          </h2>
          <ul className="space-y-2.5 text-sm text-slate-700 leading-relaxed">
            {preset.tips.map((tip) => (
              <li key={tip} className="flex items-start gap-2.5">
                <CheckCircle2
                  className="w-4 h-4 text-emerald-700 shrink-0 mt-1"
                  aria-hidden="true"
                />
                <span>{tip}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* Visible FAQs matching FAQPage JSON-LD */}
        <section className="no-print space-y-4 max-w-4xl">
          <h2 className="text-xl font-bold text-slate-950 tracking-tight">
            Frequently Asked Questions
          </h2>
          <div className="space-y-3">
            {preset.faqs.map((faq) => (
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

        {/* Full Builder CTA Banner */}
        <section className="no-print bg-[#112A1F] text-white rounded-2xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-bold">Ready to save history, send by Email, or share on WhatsApp?</h2>
            <p className="text-xs sm:text-sm text-slate-300">
              Continue in the full Free Invoice workspace to store clients, export CSV/JSON, and
              manage recurring invoices.
            </p>
          </div>
          <Link
            href="/builder"
            className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs sm:text-sm font-bold shrink-0 transition-colors"
          >
            <span>Open Full Invoice Builder (Save, Email &amp; WhatsApp)</span>
            <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
          </Link>
        </section>

        {/* More Free Generators */}
        <section className="no-print space-y-3 pt-4 border-t border-slate-200">
          <h2 className="text-sm font-bold text-slate-900">More free generators</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {otherPresets.map((other) => (
              <Link
                key={other.slug}
                href={`/tools/${other.slug}`}
                className="bg-white border border-slate-200 hover:border-emerald-300 rounded-xl p-4 space-y-1 transition-colors"
              >
                <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
                  {other.category}
                </p>
                <p className="text-xs font-bold text-slate-900 leading-snug">{other.title}</p>
              </Link>
            ))}
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
