'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Clock, ArrowRight, Calendar, Search, BookOpen, FileText } from 'lucide-react';
import { getBlogPosts } from '../lib/blogs';
import { useTranslation } from '../lib/i18n/LanguageContext';

export function BlogSection() {
  const { appLanguage, t } = useTranslation();
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const categories = ['All', 'Invoicing 101', 'Payment Terms', 'Late Payments', 'Privacy & Security'];

  const posts = getBlogPosts(appLanguage);

  const filteredPosts = posts.filter((post) => {
    const matchesCategory = selectedCategory === 'All' || post.category === selectedCategory;
    const matchesSearch =
      post.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      post.summary.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCategory && matchesSearch;
  });

  return (
    <div className="py-10 sm:py-12 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto space-y-8 text-slate-900">
      {/* Clean Editorial Header */}
      <div className="space-y-3 max-w-3xl">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-800 text-xs font-semibold border border-emerald-200">
          <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{t('blogKnowledgeHub')}</span>
        </div>

        <h1 className="font-serif text-4xl sm:text-5xl font-normal text-slate-900 tracking-tight leading-[1.1]">
          {t('blogTitle')}
        </h1>

        <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
          {t('blogSubtitle')}
        </p>
      </div>

      {/* Search & Category Filter Controls */}
      <div className="bg-white border border-slate-200 p-4 sm:p-5 rounded-2xl shadow-2xs space-y-4 max-w-4xl">
        <div role="search" className="relative">
          <label htmlFor="blog-article-search" className="sr-only">
            {t('lblSearchArticles')}
          </label>
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            id="blog-article-search"
            name="blogSearch"
            type="search"
            autoComplete="off"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('lblSearchArticles')}
            aria-label={t('lblSearchArticles')}
            className="w-full pl-10 pr-4 py-2.5 min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-900 placeholder:text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700/40 focus:border-emerald-700 focus:bg-white transition-colors"
          />
        </div>

        <div
          role="group"
          aria-label="Filter articles by category"
          className="flex items-center flex-wrap gap-2 pt-1"
        >
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              aria-pressed={selectedCategory === cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-3.5 py-2 min-h-[44px] sm:min-h-[36px] rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                selectedCategory === cat
                  ? 'bg-[#112A1F] text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200'
              }`}
            >
              {cat === 'All' ? t('filterAll') : cat}
            </button>
          ))}
        </div>
      </div>

      {/* Articles Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {filteredPosts.map((post) => (
          <Link
            key={post.id}
            href={`/blog/${post.slug}`}
            className="group bg-white border border-slate-200 hover:border-emerald-600 rounded-2xl p-6 transition-[border-color,box-shadow] duration-200 flex flex-col justify-between shadow-2xs hover:shadow-md"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 font-semibold border border-emerald-200">
                  {post.category}
                </span>
                <span className="flex items-center gap-1 text-slate-500 font-mono text-[11px]">
                  <Clock className="w-3 h-3 text-slate-400" aria-hidden="true" />
                  {post.readTime}
                </span>
              </div>

              <h2 className="text-base sm:text-lg font-bold text-slate-900 group-hover:text-emerald-800 transition-colors leading-snug">
                {post.title}
              </h2>

              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed line-clamp-3">
                {post.summary}
              </p>
            </div>

            <div className="pt-4 mt-6 border-t border-slate-100 flex items-center justify-between text-xs">
              <span className="text-slate-500 flex items-center gap-1 font-mono text-[11px]">
                <Calendar className="w-3 h-3 text-slate-400" aria-hidden="true" />
                {post.date}
              </span>
              <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 group-hover:translate-x-1 transition-transform">
                <span>{t('btnReadArticle')}</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
            </div>
          </Link>
        ))}
      </div>

      {filteredPosts.length === 0 && (
        <div
          role="status"
          aria-live="polite"
          className="text-center py-12 bg-white rounded-2xl border border-slate-200 space-y-3 shadow-2xs"
        >
          <BookOpen className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
          <p className="text-sm font-semibold text-slate-900">
            No articles found matching &quot;{searchQuery}&quot;
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setSelectedCategory('All');
            }}
            className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
          >
            Clear search filters
          </button>
        </div>
      )}

      {/* Subtle Bottom Conversion Strip */}
      <section
        aria-label="Start invoicing with Free Invoice"
        className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-5 shadow-2xs"
      >
        <div className="space-y-1.5 max-w-2xl">
          <h2 className="font-serif text-2xl font-normal text-slate-900 tracking-tight">
            Ready to send a cleaner invoice in 60 seconds?
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            Draft invoices in Private Guest Mode with zero signup, or explore Free, Pro, and Business plans with custom
            logo PDFs, Hosted Client Links, WhatsApp/Email delivery, and up to 5 free Accountant &amp; Approver seats.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
          <Link
            href="/builder"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] text-xs sm:text-sm font-semibold rounded-xl transition-colors shadow-xs"
          >
            <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Open Free Invoice Builder</span>
          </Link>
          <Link
            href="/pricing"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] bg-white hover:bg-slate-50 text-slate-900 border border-slate-300 text-xs sm:text-sm font-semibold rounded-xl transition-colors"
          >
            <span>Compare Pro &amp; Business Plans</span>
            <ArrowRight className="w-4 h-4 shrink-0 text-emerald-700" aria-hidden="true" />
          </Link>
        </div>
      </section>
    </div>
  );
}
