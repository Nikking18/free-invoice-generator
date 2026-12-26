'use client';

import Link from 'next/link';
import { ArrowLeft, FileText } from 'lucide-react';
import { useTranslation } from '../lib/i18n/LanguageContext';
import { BrandMark } from './BrandMark';

interface BlogHeaderProps {
  backLink?: string;
  backText?: string;
  backTextKey?: string;
  defaultBackText?: string;
}

export function BlogHeader({
  backLink = '/builder',
  backText,
  backTextKey,
  defaultBackText = 'Back to App',
}: BlogHeaderProps) {
  const { t } = useTranslation();

  const displayBackText = backTextKey ? t(backTextKey) : backText || defaultBackText;

  return (
    <header className="no-print bg-white/95 backdrop-blur-xs border-b border-[#D4DFD7] sticky top-0 z-30">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <Link
            href={backLink}
            aria-label={displayBackText}
            className="inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-[#0D1912] hover:bg-[#E4EEE6] bg-[#EFF5F0] border border-[#D4DFD7] px-3 py-2 min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-0 rounded-full transition-colors shrink-0 whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{displayBackText}</span>
          </Link>

          <Link
            href="/"
            className="flex items-center gap-2.5 hover:opacity-90 transition-opacity cursor-pointer min-w-0"
            title="Go to Free Invoice Generator Home"
          >
            <BrandMark variant="light" size={26} />
            <span className="font-display font-bold text-sm sm:text-[17px] tracking-[-0.03em] text-[#0D1912] truncate">
              {t('appName')}
            </span>
          </Link>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <Link
            href="/tools"
            className="hidden md:inline-flex items-center px-3 py-2 min-h-[36px] text-xs font-semibold text-[#4A5D52] hover:text-[#0D1912] rounded-lg hover:bg-[#EFF5F0] transition-colors whitespace-nowrap"
          >
            Free Tools
          </Link>
          <Link
            href="/compare"
            className="hidden md:inline-flex items-center px-3 py-2 min-h-[36px] text-xs font-semibold text-[#4A5D52] hover:text-[#0D1912] rounded-lg hover:bg-[#EFF5F0] transition-colors whitespace-nowrap"
          >
            Compare
          </Link>
          <Link
            href="/pricing"
            className="hidden sm:inline-flex items-center border border-[#D4DFD7] bg-white hover:bg-[#EFF5F0] text-[#0D1912] font-semibold text-xs rounded-full px-3.5 py-2 min-h-[36px] transition-colors whitespace-nowrap"
          >
            Pricing
          </Link>

          <Link
            href="/builder"
            aria-label={t('lblCreateInvoice')}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[44px] sm:min-h-[36px] bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] text-xs font-bold rounded-full transition-colors whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="sm:hidden">Builder</span>
            <span className="hidden sm:inline">{t('lblCreateInvoice')}</span>
          </Link>
        </div>
      </div>
    </header>
  );
}
