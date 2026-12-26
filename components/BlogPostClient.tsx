'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  Clock,
  Calendar,
  Check,
  CheckCircle2,
  FileText,
  BookOpen,
  ArrowRight,
  Info,
  Lightbulb,
  Link2,
  Sparkles,
} from 'lucide-react';
import { getBlogPostBySlug, getBlogPosts, POSTS_WITH_UPDATE_NOTE } from '../lib/blogs';
import { useTranslation } from '../lib/i18n/LanguageContext';
import { BlogHeader } from './BlogHeader';
import { FeedbackWidget } from './FeedbackWidget';
import { PrivacyModal } from './PrivacyBanner';
import { SiteFooter } from './SiteFooter';

interface BlogPostClientProps {
  slug: string;
}

export function BlogPostClient({ slug }: BlogPostClientProps) {
  const { appLanguage, t } = useTranslation();
  const [showPrivacyModal, setShowPrivacyModal] = useState<boolean>(false);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const post = getBlogPostBySlug(slug, appLanguage);

  const handleCopyArticleLink = async () => {
    try {
      const shareUrl = `https://www.freeinvoice.live/blog/${slug}`;
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2500);
      }
    } catch {
      // Clipboard blocked in restricted browsers; ignore cleanly.
    }
  };

  if (!post) {
    return (
      <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-slate-900 font-sans antialiased justify-center items-center p-8 space-y-4">
        <h1 className="text-2xl font-bold">Article Not Found</h1>
        <Link
          href="/blog"
          className="px-4 py-2.5 bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] rounded-xl text-xs font-semibold"
        >
          {t('btnAllArticles')}
        </Link>
      </div>
    );
  }

  const allPosts = getBlogPosts(appLanguage);
  const otherPosts = allPosts.filter((p) => p.id !== post.id);
  const sameCategory = otherPosts.filter((p) => p.category === post.category);
  const differentCategory = otherPosts.filter((p) => p.category !== post.category);
  const relatedPosts = [...sameCategory, ...differentCategory].slice(0, 3);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-slate-900 font-sans antialiased">
      <BlogHeader backLink="/blog" backTextKey="btnAllArticles" defaultBackText="All Articles" />

      <main id="main-content" className="flex-1 py-10 px-4 sm:px-6 lg:px-8 max-w-4xl mx-auto space-y-7 w-full">
        {/* Breadcrumb Trail */}
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 font-medium">
          <Link href="/" className="hover:text-slate-900 transition-colors whitespace-nowrap">
            Home
          </Link>
          <span aria-hidden="true">/</span>
          <Link href="/blog" className="hover:text-slate-900 transition-colors whitespace-nowrap">
            Blog
          </Link>
          <span aria-hidden="true">/</span>
          <span
            aria-current="page"
            className="text-slate-900 font-semibold truncate max-w-[220px] sm:max-w-md"
          >
            {post.title}
          </span>
        </nav>

        {/* Article Title Header */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-4 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 font-semibold border border-emerald-200">
                {post.category}
              </span>
              <span className="text-slate-600 flex items-center gap-1 font-mono text-[11px]">
                <Clock className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                {post.readTime}
              </span>
              <span aria-hidden="true" className="hidden sm:inline text-slate-300">·</span>
              <span className="text-slate-600 flex items-center gap-1 font-mono text-[11px]">
                <Calendar className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                {post.date}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyArticleLink()}
              aria-live="polite"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
            >
              {copiedLink ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                  <span>Link copied</span>
                </>
              ) : (
                <>
                  <Link2 className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  <span>Copy link</span>
                </>
              )}
            </button>
          </div>

          <h1 className="font-serif text-3xl sm:text-4xl font-normal text-slate-900 tracking-tight leading-tight">
            {post.title}
          </h1>

          <p className="text-sm sm:text-base text-slate-700 leading-relaxed bg-slate-50 p-4 rounded-xl border border-slate-200">
            {post.summary}
          </p>
        </div>

        {/* Article Content Body */}
        {POSTS_WITH_UPDATE_NOTE.includes(post.slug) && (
          <div
            role="note"
            className="flex items-start gap-3 p-4 rounded-2xl border border-amber-200 bg-amber-50 text-amber-950 text-xs sm:text-sm leading-relaxed"
          >
            <Info className="w-5 h-5 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
            <p>{t('blogUpdateNote')}</p>
          </div>
        )}

        <article className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-8 text-slate-900 leading-relaxed shadow-2xs">
          <p className="text-base sm:text-lg leading-relaxed text-slate-700 font-normal">
            {post.content.intro}
          </p>

          {post.content.sections.map((sec, idx) => (
            <div key={idx} className="space-y-3 pt-2">
              <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight border-b border-slate-100 pb-2">
                {sec.heading}
              </h2>

              <p className="text-sm sm:text-base text-slate-700 leading-relaxed">{sec.body}</p>

              {sec.table && (
                <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200 bg-white">
                  <table className="w-full text-left border-collapse min-w-[640px] text-xs sm:text-sm">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                        {sec.table.headers.map((header) => (
                          <th key={header} className="py-3 px-3.5">
                            {header}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {sec.table.rows.map((row, rowIdx) => (
                        <tr
                          key={row[0] ?? rowIdx}
                          className={rowIdx === 0 ? 'bg-emerald-50/35' : 'hover:bg-slate-50/60'}
                        >
                          {row.map((cell, cellIdx) => (
                            <td
                              key={cellIdx}
                              className={`py-2.5 px-3.5 align-top ${
                                cellIdx === 0
                                  ? 'font-semibold text-slate-900'
                                  : 'text-slate-700'
                              }`}
                            >
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {sec.bullets && (
                <ul className="space-y-2.5 pl-1 pt-1">
                  {sec.bullets.map((bullet, i) => (
                    <li
                      key={i}
                      className="flex items-start gap-2.5 text-xs sm:text-sm text-slate-800 font-medium"
                    >
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{bullet}</span>
                    </li>
                  ))}
                </ul>
              )}

              {sec.proTip && (
                <div className="mt-4 p-4 bg-emerald-50/60 border border-emerald-200 rounded-xl text-xs sm:text-sm text-emerald-950 flex items-start gap-3">
                  <Lightbulb className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <span className="font-bold">Pro Tip: </span>
                    {sec.proTip}
                  </div>
                </div>
              )}
            </div>
          ))}

          {/* Key Takeaway Box */}
          <div className="bg-[#112A1F] text-white p-6 rounded-2xl space-y-2">
            <h3 className="font-bold text-base flex items-center gap-2 text-white">
              <CheckCircle2 className="w-5 h-5 text-emerald-400" aria-hidden="true" />
              {t('lblKeyTakeaway')}
            </h3>
            <p className="text-sm text-slate-200 leading-relaxed">{post.content.conclusion}</p>
          </div>

          {/* Author Signature */}
          <div className="pt-6 border-t border-slate-200 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div
                aria-hidden="true"
                className="w-10 h-10 rounded-full bg-[#112A1F] text-white font-bold flex items-center justify-center text-sm shrink-0"
              >
                FI
              </div>
              <div>
                <p className="text-sm font-bold text-slate-900">Free Invoice Editorial Team</p>
                <p className="text-xs text-slate-500">support@freeinvoice.live</p>
              </div>
            </div>
            <span className="hidden sm:inline-flex text-[11px] font-mono text-slate-500">
              Updated {post.date}
            </span>
          </div>
        </article>

        {/* Conversion-Focused Bottom CTA Card */}
        <section
          aria-label="Create an invoice with Free Invoice"
          className="bg-white border border-emerald-200 rounded-2xl p-6 sm:p-8 shadow-2xs space-y-5"
        >
          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Free Invoice Builder</span>
            </div>
            <h2 className="font-serif text-2xl sm:text-3xl font-normal text-slate-900 tracking-tight">
              Ready to send a cleaner invoice in 60 seconds?
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed max-w-2xl">
              Start immediately in Private Guest Mode with zero signup, unlock 10 clean watermark-free PDFs/month on a
              Free Account, or upgrade to Pro &amp; Business for custom logo PDFs, Hosted Client Links with Viewed
              tracking, Direct Email &amp; WhatsApp delivery, and team seats.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <Link
              href="/builder"
              className="inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[44px] bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] text-xs sm:text-sm font-semibold rounded-xl transition-colors shadow-xs"
            >
              <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Open Free Invoice Builder</span>
            </Link>
            <Link
              href="/pricing"
              className="inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[44px] bg-white hover:bg-slate-50 text-slate-900 border border-slate-300 text-xs sm:text-sm font-semibold rounded-xl transition-colors"
            >
              <span>Compare Pro &amp; Business Plans</span>
              <ArrowRight className="w-4 h-4 shrink-0 text-emerald-700" aria-hidden="true" />
            </Link>
          </div>

          <p className="text-xs text-slate-500">
            No credit card required for Free · 7-day free trial on paid plans · 1-click JSON export anytime
          </p>
        </section>

        {/* Calm Internal-Linking Callout: Compare Plans & Buyer Answers */}
        <section
          aria-labelledby="compare-plans-buyer-answers-heading"
          className="bg-slate-50 border border-slate-200 rounded-2xl p-6 space-y-4"
        >
          <div className="space-y-1">
            <h2
              id="compare-plans-buyer-answers-heading"
              className="text-base font-bold text-slate-900 tracking-tight"
            >
              Compare Plans &amp; Buyer Answers
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              Evaluating Free Invoice for solo client billing or a small agency? Review verified
              tier limits, honest competitor comparisons, and plain-English workflow answers.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Link
              href="/pricing"
              className="group bg-white border border-slate-200 hover:border-emerald-400 rounded-xl p-4 space-y-1.5 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-900 group-hover:text-emerald-800">
                  Pricing &amp; Plan Limits
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-emerald-700 shrink-0" aria-hidden="true" />
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                $0 Guest Mode, $0 Free Account (10 clean PDFs/mo), $10/mo Pro, and $19.99/mo Business (3 seats).
              </p>
            </Link>
            <Link
              href="/alternatives"
              className="group bg-white border border-slate-200 hover:border-emerald-400 rounded-xl p-4 space-y-1.5 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-900 group-hover:text-emerald-800">
                  2026 Alternatives
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-emerald-700 shrink-0" aria-hidden="true" />
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                Fact-checked comparisons vs Wave, Invoice Simple, Zoho Invoice, FreshBooks, and Invoice-Generator.com.
              </p>
            </Link>
            <Link
              href="/answers"
              className="group bg-white border border-slate-200 hover:border-emerald-400 rounded-xl p-4 space-y-1.5 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-900 group-hover:text-emerald-800">
                  Buyer Answers &amp; FAQs
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-emerald-700 shrink-0" aria-hidden="true" />
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                Direct answers on watermark-free PDFs, no-signup mode, WhatsApp Viewed links, accountant roles, and 0% fees.
              </p>
            </Link>
          </div>
        </section>

        {/* Related Articles Section */}
        {relatedPosts.length > 0 && (
          <section aria-labelledby="related-guides-heading" className="space-y-4 pt-2">
            <h2
              id="related-guides-heading"
              className="text-lg font-bold text-slate-900 flex items-center gap-2"
            >
              <BookOpen className="w-5 h-5 text-emerald-700" aria-hidden="true" />
              <span>{t('lblRelatedGuides')}</span>
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {relatedPosts.map((rel) => (
                <Link
                  key={rel.id}
                  href={`/blog/${rel.slug}`}
                  className="group bg-white border border-slate-200 hover:border-emerald-600 p-5 rounded-2xl transition-[border-color,box-shadow] flex flex-col justify-between shadow-2xs hover:shadow-md"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-block text-[10px] font-semibold px-2.5 py-0.5 bg-slate-100 text-slate-700 rounded-full border border-slate-200">
                        {rel.category}
                      </span>
                      <span className="text-[10px] font-mono text-slate-500">{rel.readTime}</span>
                    </div>
                    <h3 className="text-xs sm:text-sm font-bold text-slate-900 group-hover:text-emerald-800 line-clamp-2 transition-colors">
                      {rel.title}
                    </h3>
                  </div>
                  <span className="pt-3 text-[11px] font-semibold text-emerald-700 flex items-center gap-1 group-hover:translate-x-1 transition-transform">
                    <span>{t('btnReadArticle')}</span>
                    <ArrowRight className="w-3 h-3" aria-hidden="true" />
                  </span>
                </Link>
              ))}
            </div>
          </section>
        )}
      </main>

      <SiteFooter onShowPrivacy={() => setShowPrivacyModal(true)} />

      <PrivacyModal isOpen={showPrivacyModal} onClose={() => setShowPrivacyModal(false)} />

      <FeedbackWidget />
    </div>
  );
}
