'use client';

import Link from 'next/link';
import { ShieldCheck, Linkedin, Lock, Mail } from 'lucide-react';
import { useTranslation } from '../lib/i18n/LanguageContext';
import { BrandMark } from './BrandMark';

const SUPPORT_EMAIL = 'support@freeinvoice.live';

export interface SiteFooterProps {
  onShowPrivacy?: () => void;
}

export function SiteFooter({ onShowPrivacy }: SiteFooterProps) {
  const { t } = useTranslation();

  return (
    <footer className="no-print bg-[#0B1F16] text-[#CBE0D2] border-t border-[rgba(203,224,210,0.14)] mt-auto">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-12">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-8 pb-9 border-b border-[rgba(203,224,210,0.14)]">
          {/* Brand & Trust Column */}
          <div className="lg:col-span-5 space-y-4">
            <Link
              href="/"
              className="inline-flex items-center gap-2.5 text-white hover:opacity-90 transition-opacity focus-visible:outline-[#9FE870]"
            >
              <BrandMark variant="dark" size={28} />
              <span className="font-display text-base font-bold tracking-[-0.03em]">
                Free Invoice Generator
              </span>
            </Link>

            <p className="text-xs text-[#8EB29C] leading-relaxed max-w-sm">
              Create crisp, accountant-ready PDF invoices in seconds. Start privately in Guest Mode with zero signup, or sync across devices with an optional cloud workspace.
            </p>

            {/* Product Hunt Recognition */}
            <div className="pt-1">
              <a
                href="https://www.producthunt.com/products/free-invoice-generator-23?embed=true&utm_source=badge-featured&utm_medium=badge&utm_campaign=badge-free-invoice-generator-5b070a33-64e9-4f15-b14b-a0653c2d0ffd"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center transition-opacity hover:opacity-85 focus-visible:outline-[#9FE870]"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1218077&theme=neutral&t=1787308287940"
                  alt="Free Invoice Generator on Product Hunt"
                  width={185}
                  height={40}
                  className="w-[185px] h-[40px] rounded-md"
                />
              </a>
            </div>
          </div>

          {/* Product Column */}
          <div className="lg:col-span-2 space-y-3">
            <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#9FE870]">
              Product
            </h2>
            <ul className="space-y-2 text-xs text-[#CBE0D2]">
              <li>
                <Link href="/builder" className="hover:text-[#9FE870] transition-colors">
                  Invoice Builder
                </Link>
              </li>
              <li>
                <Link href="/dashboard" className="hover:text-[#9FE870] transition-colors">
                  Money-in-Flight Dashboard
                </Link>
              </li>
              <li>
                <Link href="/pricing" className="hover:text-[#9FE870] transition-colors">
                  Pricing &amp; Plans
                </Link>
              </li>
              <li>
                <Link href="/settings/billing" className="hover:text-[#9FE870] transition-colors">
                  Billing &amp; Plan
                </Link>
              </li>
              <li>
                <Link href="/settings/team" className="hover:text-[#9FE870] transition-colors">
                  Team &amp; Seats
                </Link>
              </li>
            </ul>
          </div>

          {/* Resources Column */}
          <div className="lg:col-span-2 space-y-3">
            <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#9FE870]">
              Resources
            </h2>
            <ul className="space-y-2 text-xs text-[#CBE0D2]">
              <li>
                <Link href="/blog" className="hover:text-[#9FE870] transition-colors">
                  {t('blogTitle')}
                </Link>
              </li>
              <li>
                <Link href="/tools" className="hover:text-[#9FE870] transition-colors">
                  Free Invoice Tools
                </Link>
              </li>
              <li>
                <Link href="/alternatives" className="hover:text-[#9FE870] transition-colors">
                  Compare Alternatives (2026)
                </Link>
              </li>
              <li>
                <Link href="/answers" className="hover:text-[#9FE870] transition-colors">
                  Buyer Answers &amp; FAQs
                </Link>
              </li>
              <li>
                <Link href="/login" className="hover:text-[#9FE870] transition-colors">
                  Sign In
                </Link>
              </li>
              <li>
                <Link href="/sign-up" className="hover:text-[#9FE870] transition-colors">
                  Create Free Account
                </Link>
              </li>
              {onShowPrivacy && (
                <li>
                  <button
                    type="button"
                    onClick={onShowPrivacy}
                    className="inline-flex items-center gap-1.5 min-h-[28px] py-1 text-[#CBE0D2] hover:text-[#9FE870] transition-colors cursor-pointer text-left"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-[#9FE870] shrink-0" />
                    <span>{t('footerPrivacyNotice')}</span>
                  </button>
                </li>
              )}
            </ul>
          </div>

          {/* Legal & Support Column */}
          <div className="lg:col-span-3 space-y-3">
            <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#9FE870]">
              Legal &amp; Support
            </h2>
            <ul className="space-y-2 text-xs text-[#CBE0D2]">
              <li>
                <Link href="/privacy" className="hover:text-[#9FE870] transition-colors">
                  {t('footerPrivacyPolicy')}
                </Link>
              </li>
              <li>
                <Link href="/dpa" className="hover:text-[#9FE870] transition-colors">
                  DPA &amp; Security
                </Link>
              </li>
              <li>
                <Link href="/terms" className="hover:text-[#9FE870] transition-colors">
                  Terms of Service
                </Link>
              </li>
              <li>
                <Link href="/refund-policy" className="hover:text-[#9FE870] transition-colors">
                  Refund Policy
                </Link>
              </li>
              <li>
                <Link href="/accessibility" className="hover:text-[#9FE870] transition-colors">
                  Accessibility Statement
                </Link>
              </li>
              <li className="pt-1">
                <a
                  href={`mailto:${SUPPORT_EMAIL}`}
                  className="inline-flex items-center gap-1.5 text-white hover:text-[#9FE870] font-medium transition-colors"
                >
                  <Mail className="w-3.5 h-3.5 text-[#9FE870] shrink-0" />
                  <span>{SUPPORT_EMAIL}</span>
                </a>
              </li>
              <li>
                <a
                  href="https://www.linkedin.com/company/freeinvoice-live/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 hover:text-[#9FE870] transition-colors"
                >
                  <Linkedin className="w-3.5 h-3.5 shrink-0" />
                  <span>LinkedIn</span>
                </a>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Legal Strip */}
        <div className="pt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-[11px] text-[#8EB29C]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <span>© {new Date().getFullYear()} Free Invoice Generator</span>
            <span className="hidden sm:inline text-[rgba(203,224,210,0.3)]" aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 text-[#CBE0D2]">
              <Lock className="w-3 h-3 text-[#9FE870] shrink-0" />
              TLS encrypted · Free CSV &amp; JSON export
            </span>
          </div>
          <p className="text-[11px] text-[#8EB29C] font-mono">
            0% FreeInvoice Fee · Billing via Dodo Payments · 18 ISO Currencies
          </p>
        </div>
      </div>
    </footer>
  );
}
