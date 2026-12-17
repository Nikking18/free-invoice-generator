'use client';

import React from 'react';
import Link from 'next/link';
import { Heart, ShieldCheck, Github, Linkedin, Twitter } from 'lucide-react';
import { useTranslation } from '../lib/i18n/LanguageContext';

interface SiteFooterProps {
  onShowPrivacy?: () => void;
}

export function SiteFooter({ onShowPrivacy }: SiteFooterProps) {
  const { t } = useTranslation();

  return (
    <footer className="no-print bg-white text-gray-800 border-t border-gray-200 py-6 text-xs">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="flex flex-wrap items-center justify-center md:justify-start gap-3">
          <span className="font-medium text-black flex items-center gap-1.5">
            {t('footerCreatedWith')} <Heart className="w-3.5 h-3.5 text-black fill-black shrink-0" /> {t('footerBy')}{' '}
            <strong className="font-bold text-black">Nikhil Khanpara</strong>
          </span>
          <span className="text-gray-300 hidden sm:inline">•</span>
          <div className="flex items-center space-x-2">
            <a
              href="https://github.com/Nikking18"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-gray-100 text-black hover:bg-gray-200 transition-colors font-medium border border-gray-200"
            >
              <Github className="w-3.5 h-3.5" />
              <span>GitHub</span>
            </a>
            <a
              href="https://www.linkedin.com/in/nikhilkhanpara/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-gray-100 text-black hover:bg-gray-200 transition-colors font-medium border border-gray-200"
            >
              <Linkedin className="w-3.5 h-3.5" />
              <span>LinkedIn</span>
            </a>
            <a
              href="https://x.com/nikhilkhanpara"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-gray-100 text-black hover:bg-gray-200 transition-colors font-medium border border-gray-200"
            >
              <Twitter className="w-3.5 h-3.5" />
              <span>Twitter</span>
            </a>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-center md:justify-end gap-3">
          {onShowPrivacy && (
            <button
              onClick={onShowPrivacy}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-gray-700 hover:text-black transition-colors hover:bg-gray-100"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-black" />
              <span>{t('footerPrivacyNotice')}</span>
            </button>
          )}
          <Link href="/pricing" className="text-gray-700 hover:text-black hover:underline font-medium">
            Pricing
          </Link>
          <span className="text-gray-300">•</span>
          <Link href="/privacy" className="text-gray-700 hover:text-black hover:underline font-medium">
            {t('footerPrivacyPolicy')}
          </Link>
          <span className="text-gray-300">•</span>
          <Link href="/terms" className="text-gray-700 hover:text-black hover:underline font-medium">
            Terms
          </Link>
          <span className="text-gray-300">•</span>
          <Link href="/refund-policy" className="text-gray-700 hover:text-black hover:underline font-medium">
            Refund Policy
          </Link>
          <span className="text-gray-300">•</span>
          <Link href="/blog" className="text-gray-700 hover:text-black hover:underline font-medium">
            {t('blogTitle')}
          </Link>
          <span className="text-gray-300">•</span>
          <span className="text-gray-600">© {new Date().getFullYear()} {t('footerCopyrightNotice')}</span>
        </div>
      </div>
    </footer>
  );
}
