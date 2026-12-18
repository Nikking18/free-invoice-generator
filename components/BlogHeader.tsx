'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowLeft, FileText, Globe, Sparkles } from 'lucide-react';
import { useTranslation } from '../lib/i18n/LanguageContext';
import { AppLanguage } from '../lib/i18n/translations';

interface BlogHeaderProps {
  backLink?: string;
  backText?: string;
  backTextKey?: string;
  defaultBackText?: string;
}

export function BlogHeader({
  backLink = '/',
  backText,
  backTextKey,
  defaultBackText = 'Back to App',
}: BlogHeaderProps) {
  const { appLanguage, setAppLanguage, t } = useTranslation();

  const displayBackText = backTextKey ? t(backTextKey) : backText || defaultBackText;

  return (
    <header className="no-print bg-white/95 backdrop-blur-xs border-b border-slate-200 sticky top-0 z-30">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <Link
            href={backLink}
            aria-label={displayBackText}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/80 px-3 py-2 min-h-[36px] rounded-lg transition-colors shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{displayBackText}</span>
          </Link>

          <Link
            href="/"
            className="flex items-center gap-2.5 hover:opacity-90 transition-opacity cursor-pointer min-w-0"
            title="Go to Free Invoice Generator Home"
          >
            <div className="w-8 h-8 bg-[#0F172A] text-white flex items-center justify-center rounded-lg shrink-0">
              <div className="flex flex-col gap-1 w-3.5">
                <span className="h-[2px] w-3.5 bg-white rounded-full" />
                <span className="h-[2px] w-2 bg-emerald-400 rounded-full" />
              </div>
            </div>
            <span className="font-bold text-sm sm:text-base tracking-tight text-slate-900 truncate">
              {t('appName')}
            </span>
          </Link>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <Link
            href="/pricing"
            className="hidden sm:inline-flex items-center gap-1.5 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs rounded-lg px-3 py-2 min-h-[36px] transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5 text-emerald-700" />
            <span>Pricing</span>
          </Link>

          <div className="flex items-center gap-1 border border-slate-200 bg-slate-50 rounded-lg px-2 py-1.5 min-h-[36px]">
            <Globe className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
            <label htmlFor="blog-interface-language" className="sr-only">
              Interface Language
            </label>
            <select
              id="blog-interface-language"
              name="language"
              value={appLanguage}
              onChange={(e) => setAppLanguage(e.target.value as AppLanguage)}
              className="bg-transparent text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer"
              aria-label="Interface Language"
            >
              <option value="en">EN</option>
              <option value="es">ES</option>
              <option value="fr">FR</option>
              <option value="de">DE</option>
            </select>
          </div>

          <Link
            href="/"
            aria-label={t('lblCreateInvoice')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[36px] bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold rounded-lg transition-colors shadow-xs"
          >
            <FileText className="w-3.5 h-3.5 text-white shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">{t('lblCreateInvoice')}</span>
          </Link>
        </div>
      </div>
    </header>
  );
}
