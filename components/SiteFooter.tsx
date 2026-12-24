'use client';

import React from 'react';
import Link from 'next/link';
import { ShieldCheck, Linkedin, Lock, Mail } from 'lucide-react';
import { useTranslation } from '../lib/i18n/LanguageContext';

const SUPPORT_EMAIL = 'support@freeinvoice.live';

export interface SiteFooterProps {
  onShowPrivacy?: () => void;
}

export function SiteFooter({ onShowPrivacy }: SiteFooterProps) {
  const { t } = useTranslation();

  return (
    <footer className="no-print bg-white text-slate-700 border-t border-slate-200 mt-auto">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-8 pb-8 border-b border-slate-100">
          {/* Brand & Trust Column */}
          <div className="lg:col-span-5 space-y-4">
            <Link href="/" className="inline-flex items-center gap-2.5">
              <div className="w-8 h-8 bg-[#0F172A] text-white flex items-center justify-center rounded-lg shrink-0">
                <div className="flex flex-col gap-1 w-3.5">
                  <span className="h-[2px] w-3.5 bg-white rounded-full" />
                  <span className="h-[2px] w-2 bg-emerald-400 rounded-full" />
                </div>
              </div>
              <span className="text-sm font-bold text-slate-900 tracking-tight">
                Free Invoice Generator
              </span>
            </Link>

            <p className="text-xs text-slate-600 leading-relaxed max-w-sm">
              Create crisp, accountant-ready PDF invoices in seconds. Start privately in Guest Mode with zero signup, or sync across devices with an optional cloud workspace.
            </p>

            {/* Product Hunt Recognition (moved out of top navigation for calm header clarity) */}
            <div className="pt-1">
              <a
                href="https://www.producthunt.com/products/free-invoice-generator-23?embed=true&utm_source=badge-featured&utm_medium=badge&utm_campaign=badge-free-invoice-generator-5b070a33-64e9-4f15-b14b-a0653c2d0ffd"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center transition-opacity hover:opacity-85"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1218077&theme=neutral&t=1787308287940"
                  alt="Free Invoice Generator on Product Hunt"
                  width={185}
                  height={40}
                  className="w-[185px] h-[40px]"
                />
              </a>
            </div>
          </div>

          {/* Product Column */}
          <div className="lg:col-span-2 space-y-3">
            <h2 className="text-xs font-semibold text-slate-900">Product</h2>
            <ul className="space-y-2 text-xs text-slate-600">
              <li>
                <Link href="/" className="hover:text-slate-900 transition-colors">
                  Invoice Builder
                </Link>
              </li>
              <li>
                <Link href="/pricing" className="hover:text-slate-900 transition-colors">
                  Pricing &amp; Plans
                </Link>
              </li>
              <li>
                <Link href="/settings/billing" className="hover:text-slate-900 transition-colors">
                  Billing &amp; Plan
                </Link>
              </li>
              <li>
                <Link href="/settings/team" className="hover:text-slate-900 transition-colors">
                  Team &amp; Seats
                </Link>
              </li>
            </ul>
          </div>

          {/* Resources Column */}
          <div className="lg:col-span-2 space-y-3">
            <h2 className="text-xs font-semibold text-slate-900">Resources</h2>
            <ul className="space-y-2 text-xs text-slate-600">
              <li>
                <Link href="/blog" className="hover:text-slate-900 transition-colors">
                  {t('blogTitle')}
                </Link>
              </li>
              <li>
                <Link href="/tools" className="hover:text-slate-900 transition-colors">
                  Free Invoice Tools
                </Link>
              </li>
              <li>
                <Link href="/alternatives" className="hover:text-slate-900 transition-colors">
                  Compare Alternatives (2026)
                </Link>
              </li>
              <li>
                <Link href="/answers" className="hover:text-slate-900 transition-colors">
                  Buyer Answers &amp; FAQs
                </Link>
              </li>
              <li>
                <Link href="/login" className="hover:text-slate-900 transition-colors">
                  Sign In
                </Link>
              </li>
              <li>
                <Link href="/sign-up" className="hover:text-slate-900 transition-colors">
                  Create Free Account
                </Link>
              </li>
              {onShowPrivacy && (
                <li>
                  <button
                    type="button"
                    onClick={onShowPrivacy}
                    className="inline-flex items-center gap-1.5 min-h-[28px] py-1 text-slate-600 hover:text-slate-900 transition-colors cursor-pointer text-left"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span>{t('footerPrivacyNotice')}</span>
                  </button>
                </li>
              )}
            </ul>
          </div>

          {/* Legal & Support Column */}
          <div className="lg:col-span-3 space-y-3">
            <h2 className="text-xs font-semibold text-slate-900">Legal &amp; Support</h2>
            <ul className="space-y-2 text-xs text-slate-600">
              <li>
                <Link href="/privacy" className="hover:text-slate-900 transition-colors">
                  {t('footerPrivacyPolicy')}
                </Link>
              </li>
              <li>
                <Link href="/dpa" className="hover:text-slate-900 transition-colors">
                  DPA &amp; Security
                </Link>
              </li>
              <li>
                <Link href="/terms" className="hover:text-slate-900 transition-colors">
                  Terms of Service
                </Link>
              </li>
              <li>
                <Link href="/refund-policy" className="hover:text-slate-900 transition-colors">
                  Refund Policy
                </Link>
              </li>
              <li>
                <Link href="/accessibility" className="hover:text-slate-900 transition-colors">
                  Accessibility Statement
                </Link>
              </li>
              <li>
                <a
                  href={`mailto:${SUPPORT_EMAIL}`}
                  className="inline-flex items-center gap-1.5 font-medium text-emerald-700 hover:text-emerald-900 transition-colors"
                >
                  <Mail className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{SUPPORT_EMAIL}</span>
                </a>
              </li>
            </ul>

            <div className="pt-2 space-y-2">
              <p className="text-xs text-slate-600">
                Independent web SaaS · Operated from India
              </p>
              <div className="flex items-center gap-2">
                <a
                  href="https://www.linkedin.com/company/freeinvoice-live/"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Free Invoice on LinkedIn"
                  className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 hover:text-slate-900 transition-colors border border-slate-200"
                >
                  <Linkedin className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              </div>
            </div>
          </div>
        </div>

        {/* Understated Trust & Support Bar */}
        <div className="py-4 border-b border-slate-100 flex flex-wrap items-center justify-center sm:justify-between gap-x-4 gap-y-2 text-xs text-slate-600">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-2 gap-y-1">
            <Lock className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
            <span>Dodo Payments-secured billing</span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span>Clerk authentication</span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span>JSON data portability</span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="font-medium text-emerald-700 hover:text-emerald-900 hover:underline underline-offset-2 transition-colors"
            >
              {SUPPORT_EMAIL}
            </a>
          </div>
          <span className="text-[11px] text-slate-500">1–2 business day support response</span>
        </div>

        {/* Bottom Copyright Bar */}
        <div className="pt-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <p>
            © {new Date().getFullYear()} {t('footerCopyrightNotice')}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-slate-500">
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event('fi:open-cookie-consent'))}
              className="underline underline-offset-2 hover:text-slate-900 transition-colors cursor-pointer min-h-[24px]"
            >
              Cookie preferences
            </button>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span>No invoice data sent to analytics · TLS encrypted</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
