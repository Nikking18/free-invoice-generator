'use client';

import Link from 'next/link';
import { ShieldCheck, Linkedin, Lock, Mail } from 'lucide-react';
import { useTranslation } from '../lib/i18n/LanguageContext';
import { BrandMark } from './BrandMark';

const SUPPORT_EMAIL = 'support@egretbill.com';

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
                EgretBill
              </span>
            </Link>

            <p className="text-xs text-[#8EB29C] leading-relaxed max-w-sm">
              Create crisp, accountant-ready PDF invoices in seconds. Start privately in Guest Mode with zero signup, or sync across devices with an optional cloud workspace.
            </p>
          </div>

          {/* Product Column */}
          <div className="lg:col-span-2 space-y-3">
            <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#9FE870]">
              Product
            </h2>
            <ul className="space-y-0.5 text-xs text-[#CBE0D2]">
              <li>
                <Link href="/builder" className="inline-flex items-center min-h-[28px] py-1 hover:text-[#9FE870] transition-colors focus-visible:outline-[#9FE870]">
                  Invoice Builder
                </Link>
              </li>
              <li>
                <Link href="/dashboard" className="inline-flex items-center min-h-[28px] py-1 hover:text-[#9FE870] transition-colors focus-visible:outline-[#9FE870]">
                  Money-in-Flight Dashboard
                </Link>
              </li>
              <li>
                <Link href="/pricing" className="inline-flex items-center min-h-[28px] py-1 hover:text-[#9FE870] transition-colors focus-visible:outline-[#9FE870]">
                  Pricing &amp; Plans
                </Link>
              </li>
              <li>
                <Link href="/settings/billing" className="inline-flex items-center min-h-[28px] py-1 hover:text-[#9FE870] transition-colors focus-visible:outline-[#9FE870]">
                  Billing &amp; Plan
                </Link>
              </li>
              <li>
                <Link href="/settings/team" className="inline-flex items-center min-h-[28px] py-1 hover:text-[#9FE870] transition-colors focus-visible:outline-[#9FE870]">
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
            <ul className="space-y-0.5 text-xs text-[#CBE0D2]">
              <li>
                <Link href="/blog" className="inline-flex items-center min-h-[28px] py-1 hover:text-[#9FE870] transition-colors focus-visible:outline-[#9FE870]">
                  {t('blogTitle')}
                </Link>
              </li>
              <li>
                <Link href="/tools" className="inline-flex items-center min-h-[28px] py-1 hover:text-[#9FE870] transition-colors focus-visible:outline-[#9FE870]">
                  Free Tools
                </Link>
              </li>
              <li>
                <Link href="/alternatives" className="inline-flex items-center min-h-[28px] py-1 hover:text-[#9FE870] transition-colors focus-visible:outline-[#9FE870]">
                  Compare Alternatives
                </Link>
              </li>
              <li>
                <Link href="/answers" className="inline-flex items-center min-h-[28px] py-1 hover:text-[#9FE870] transition-colors focus-visible:outline-[#9FE870]">
                  Buyer Answers &amp; FAQs
                </Link>
              </li>
              <li>
                <Link href="/login" className="inline-flex items-center min-h-[28px] py-1 hover:text-[#9FE870] transition-colors focus-visible:outline-[#9FE870]">
                  Sign In
                </Link>
              </li>
              <li>
                <Link href="/sign-up" className="inline-flex items-center min-h-[28px] py-1 hover:text-[#9FE870] transition-colors focus-visible:outline-[#9FE870]">
                  Create Free Account
                </Link>
              </li>
              {onShowPrivacy && (
                <li>
                  <button
                    type="button"
                    onClick={onShowPrivacy}
                    className="inline-flex items-center gap-1.5 min-h-[28px] py-1 text-[#CBE0D2] hover:text-[#9FE870] transition-colors cursor-pointer text-left focus-visible:outline-[#9FE870]"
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
            <ul className="space-y-0.5 text-xs text-[#CBE0D2]">
              <li>
                <Link href="/privacy" className="inline-flex items-center min-h-[28px] py-1 hover:text-[#9FE870] transition-colors focus-visible:outline-[#9FE870]">
                  {t('footerPrivacyPolicy')}
                </Link>
              </li>
              <li>
                <Link href="/dpa" className="inline-flex items-center min-h-[28px] py-1 hover:text-[#9FE870] transition-colors focus-visible:outline-[#9FE870]">
                  DPA &amp; Security
                </Link>
              </li>
              <li>
                <Link href="/terms" className="inline-flex items-center min-h-[28px] py-1 hover:text-[#9FE870] transition-colors focus-visible:outline-[#9FE870]">
                  Terms of Service
                </Link>
              </li>
              <li>
                <Link href="/refund-policy" className="inline-flex items-center min-h-[28px] py-1 hover:text-[#9FE870] transition-colors focus-visible:outline-[#9FE870]">
                  Refund Policy
                </Link>
              </li>
              <li>
                <Link href="/accessibility" className="inline-flex items-center min-h-[28px] py-1 hover:text-[#9FE870] transition-colors focus-visible:outline-[#9FE870]">
                  Accessibility Statement
                </Link>
              </li>
              <li>
                <Link href="/cookies" className="inline-flex items-center min-h-[28px] py-1 hover:text-[#9FE870] transition-colors focus-visible:outline-[#9FE870]">
                  Cookie Policy
                </Link>
              </li>
              <li>
                <Link href="/security" className="inline-flex items-center min-h-[28px] py-1 hover:text-[#9FE870] transition-colors focus-visible:outline-[#9FE870]">
                  Security
                </Link>
              </li>
              <li>
                <Link href="/dmca" className="inline-flex items-center min-h-[28px] py-1 hover:text-[#9FE870] transition-colors focus-visible:outline-[#9FE870]">
                  DMCA &amp; Acceptable Use
                </Link>
              </li>
              <li>
                <Link href="/imprint" className="inline-flex items-center min-h-[28px] py-1 hover:text-[#9FE870] transition-colors focus-visible:outline-[#9FE870]">
                  Imprint
                </Link>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => {
                    if (typeof window !== 'undefined') {
                      window.dispatchEvent(new Event('fi:open-cookie-consent'));
                    }
                  }}
                  className="inline-flex items-center min-h-[28px] py-1 hover:text-[#9FE870] transition-colors cursor-pointer text-left focus-visible:outline-[#9FE870]"
                >
                  Your Privacy Choices / Cookie preferences
                </button>
              </li>
              <li className="pt-1">
                <a
                  href={`mailto:${SUPPORT_EMAIL}`}
                  className="inline-flex items-center gap-1.5 min-h-[28px] py-1 text-white hover:text-[#9FE870] font-medium transition-colors focus-visible:outline-[#9FE870]"
                >
                  <Mail className="w-3.5 h-3.5 text-[#9FE870] shrink-0" />
                  <span>{SUPPORT_EMAIL}</span>
                </a>
              </li>
              <li>
                <a
                  href="https://www.linkedin.com/company/egretbill/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 min-h-[28px] py-1 hover:text-[#9FE870] transition-colors focus-visible:outline-[#9FE870]"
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
            <span>© {new Date().getFullYear()} EgretBill</span>
            <span className="hidden sm:inline text-[rgba(203,224,210,0.3)]" aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 text-[#CBE0D2]">
              <Lock className="w-3 h-3 text-[#9FE870] shrink-0" />
              TLS encrypted · Free CSV &amp; JSON export
            </span>
          </div>
          <p className="text-[11px] text-[#8EB29C] font-mono">
            0% EgretBill Fee · Billing via Dodo Payments · 18 ISO Currencies
          </p>
        </div>
      </div>
    </footer>
  );
}
