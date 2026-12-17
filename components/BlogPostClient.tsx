'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Clock,
  Calendar,
  CheckCircle2,
  FileText,
  BookOpen,
  ArrowRight,
  Info,
  Lightbulb,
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
  const post = getBlogPostBySlug(slug, appLanguage);

  if (!post) {
    return (
      <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-slate-900 font-sans antialiased justify-center items-center p-8 space-y-4">
        <h1 className="text-2xl font-bold">Article Not Found</h1>
        <Link
          href="/blog"
          className="px-4 py-2.5 bg-[#0F172A] hover:bg-slate-800 text-white rounded-xl text-xs font-semibold"
        >
          {t('btnAllArticles')}
        </Link>
      </div>
    );
  }

  const allPosts = getBlogPosts(appLanguage);
  const relatedPosts = allPosts.filter((p) => p.id !== post.id).slice(0, 3);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-slate-900 font-sans antialiased">
      <BlogHeader backLink="/blog" backTextKey="btnAllArticles" defaultBackText="All Articles" />

      <main className="flex-1 py-10 px-4 sm:px-6 lg:px-8 max-w-4xl mx-auto space-y-7 w-full">
        {/* Breadcrumb Trail */}
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-slate-500 font-medium">
          <Link href="/" className="hover:text-slate-900 transition-colors">
            {t('appName')}
          </Link>
          <span>/</span>
          <Link href="/blog" className="hover:text-slate-900 transition-colors">
            {t('blogTitle')}
          </Link>
          <span>/</span>
          <span className="text-slate-900 font-semibold truncate max-w-[200px] sm:max-w-xs">
            {post.title}
          </span>
        </nav>

        {/* Article Title Header */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-4 shadow-2xs">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 font-semibold border border-emerald-200">
              {post.category}
            </span>
            <span className="text-slate-500 flex items-center gap-1 font-mono text-[11px]">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              {post.readTime}
            </span>
            <span className="text-slate-300">·</span>
            <span className="text-slate-500 flex items-center gap-1 font-mono text-[11px]">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              {post.date}
            </span>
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
            <Info className="w-5 h-5 shrink-0 mt-0.5 text-amber-700" />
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

              {sec.bullets && (
                <ul className="space-y-2.5 pl-1 pt-1">
                  {sec.bullets.map((bullet, i) => (
                    <li
                      key={i}
                      className="flex items-start gap-2.5 text-xs sm:text-sm text-slate-800 font-medium"
                    >
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                      <span>{bullet}</span>
                    </li>
                  ))}
                </ul>
              )}

              {sec.proTip && (
                <div className="mt-4 p-4 bg-emerald-50/60 border border-emerald-200 rounded-xl text-xs sm:text-sm text-emerald-950 flex items-start gap-3">
                  <Lightbulb className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold">Pro Tip: </span>
                    {sec.proTip}
                  </div>
                </div>
              )}
            </div>
          ))}

          {/* Key Takeaway Box */}
          <div className="bg-[#0F172A] text-white p-6 rounded-2xl space-y-2">
            <h3 className="font-bold text-base flex items-center gap-2 text-white">
              <CheckCircle2 className="w-5 h-5 text-emerald-400" />
              {t('lblKeyTakeaway')}
            </h3>
            <p className="text-sm text-slate-200 leading-relaxed">{post.content.conclusion}</p>
          </div>

          {/* Author Signature & CTA */}
          <div className="pt-6 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-[#0F172A] text-white font-bold flex items-center justify-center text-sm">
                NK
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900">Nikhil Khanpara</h4>
                <p className="text-xs text-slate-500">Creator of Free Invoice Generator</p>
              </div>
            </div>

            <Link
              href="/"
              className="px-5 py-2.5 bg-[#047857] hover:bg-[#065F46] text-white text-xs sm:text-sm font-semibold rounded-xl transition-colors flex items-center gap-2 shadow-xs"
            >
              <FileText className="w-4 h-4" />
              <span>{t('lblCreateInvoice')}</span>
            </Link>
          </div>
        </article>

        {/* Related Articles Section */}
        {relatedPosts.length > 0 && (
          <div className="space-y-4 pt-4">
            <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-emerald-700" />
              <span>{t('lblRelatedGuides')}</span>
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {relatedPosts.map((rel) => (
                <Link
                  key={rel.id}
                  href={`/blog/${rel.slug}`}
                  className="group bg-white border border-slate-200 hover:border-emerald-600 p-5 rounded-2xl transition-all flex flex-col justify-between shadow-2xs"
                >
                  <div className="space-y-2">
                    <span className="inline-block text-[10px] font-semibold px-2.5 py-0.5 bg-slate-100 text-slate-700 rounded-full border border-slate-200">
                      {rel.category}
                    </span>
                    <h4 className="text-xs sm:text-sm font-bold text-slate-900 group-hover:text-emerald-800 line-clamp-2 transition-colors">
                      {rel.title}
                    </h4>
                  </div>
                  <span className="pt-3 text-[11px] font-semibold text-emerald-700 flex items-center gap-1 group-hover:translate-x-1 transition-transform">
                    <span>{t('btnReadArticle')}</span>
                    <ArrowRight className="w-3 h-3" />
                  </span>
                </Link>
              ))}
            </div>
          </div>
        )}
      </main>

      <SiteFooter onShowPrivacy={() => setShowPrivacyModal(true)} />

      <PrivacyModal isOpen={showPrivacyModal} onClose={() => setShowPrivacyModal(false)} />

      <FeedbackWidget />
    </div>
  );
}
