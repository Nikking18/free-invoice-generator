import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2, Mail } from 'lucide-react';
import { SiteFooter } from '../../components/SiteFooter';

export const metadata: Metadata = {
  title: 'Trial, Cancellation & Refund Policy | Free Invoice',
  description:
    '7-day free trial before first charge, cancel anytime before Day 7 to pay $0, period-end cancellation terms, and support@freeinvoice.live help for freeinvoice.live Pro and Business plans.',
  alternates: { canonical: 'https://www.freeinvoice.live/refund-policy' },
};

const LAST_UPDATED = 'December 21, 2026';
const SUPPORT_EMAIL = 'support@freeinvoice.live';
const FEEDBACK_URL =
  'https://docs.google.com/forms/d/e/1FAIpQLScUP7c8Av1NXwCB5oKcO51P0cdisGfSnpc8kVa6osjpa37jZQ/viewform?usp=header';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2.5">
      <h2 className="text-base sm:text-lg font-bold text-slate-900">{title}</h2>
      <div className="space-y-2.5 text-sm text-slate-700 leading-relaxed">{children}</div>
    </section>
  );
}

export default function RefundPolicyPage() {
  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-slate-900">
      <header className="bg-white/95 backdrop-blur-xs border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-800 hover:text-slate-950 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Invoice Generator</span>
          </Link>
          <div className="flex items-center gap-3 text-xs font-semibold text-slate-600">
            <Link href="/pricing" className="hover:text-slate-900 transition-colors">
              Pricing
            </Link>
            <Link href="/terms" className="hover:text-slate-900 transition-colors">
              Terms
            </Link>
          </div>
        </div>
      </header>

      <main id="main-content" className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-10">
        <article className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-10 space-y-8 shadow-2xs">
          <header className="space-y-3 border-b border-slate-100 pb-6">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>7-Day Free Trial · Cancel Anytime</span>
            </div>
            <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-slate-900">
              Trial, Cancellation &amp; Refund Policy
            </h1>
            <p className="text-xs font-mono text-slate-500">Last updated: {LAST_UPDATED}</p>
            <p className="text-sm text-slate-700 leading-relaxed">
              We want you to test Pro or Business risk-free on Free Invoice (
              <strong>freeinvoice.live</strong>) before paying a cent. Every eligible first-time subscriber gets a full{' '}
              <strong>7-day free trial</strong> before their first billing charge.
            </p>
          </header>

          <Section title="1. 7-day free trial (pay $0 if you cancel before Day 7)">
            <p>
              Eligible first-time Pro ($10/mo or $96/yr) and Business ($19.99/mo or $192/yr) subscribers receive a{' '}
              <strong>7-day free trial</strong> (card verified upfront by Dodo Payments, $0 charged today). Cancel
              anytime before Day 7 inside{' '}
              <Link href="/settings/billing" className="text-emerald-700 underline font-medium">
                Billing &amp; Plan Settings
              </Link>{' '}
              and you will not be charged.
            </p>
            <p>
              To prevent trial abuse, free trials are limited to <strong>one per user account and one per network</strong>.
              If you share an office Wi-Fi network and believe you were mistakenly blocked, email{' '}
              <a
                href={`mailto:${SUPPORT_EMAIL}?subject=Shared%20Network%20Trial%20Request`}
                className="text-emerald-700 underline font-medium"
              >
                {SUPPORT_EMAIL}
              </a>
              .
            </p>
          </Section>

          <Section title="2. Cancellations &amp; paid billing periods">
            <p>
              You can cancel renewal anytime from{' '}
              <Link href="/settings/billing" className="text-emerald-700 underline font-medium">
                Billing &amp; Plan Settings
              </Link>
              . Cancellation stops all future renewals immediately while keeping your Pro or Business features active
              through the end of your current trial or paid billing period.
            </p>
            <p>
              Because every eligible customer can try Pro or Business free for 7 days before the first charge, paid
              billing periods are generally <strong>non-refundable</strong> once billed. No self-serve partial refunds
              are issued automatically.
            </p>
          </Section>

          <Section title="3. Business team seat adjustments">
            <p>
              Business subscriptions include 3 team seats in the base plan. When you add or reduce extra seats ($4.99/mo
              or $48/yr per seat), Dodo Payments automatically calculates a fair proration for the remaining days in your billing
              period. Credits from seat reductions are applied automatically toward your next invoice.
            </p>
          </Section>

          <Section title="4. What happens to your data after cancellation">
            <p>
              Your workspace returns automatically to the Free plan at the end of your trial or paid period. We never
              delete your saved invoices, clients, or reusable items on downgrade, and you can export a 1-click CSV Ledger
              or full JSON backup at any time.
            </p>
          </Section>

          <Section title="5. Billing errors &amp; goodwill requests">
            <p>
              If you experienced a technical billing error, duplicate charge, or accidental annual renewal, email{' '}
              <a
                href={`mailto:${SUPPORT_EMAIL}?subject=Billing%20Support%20Request`}
                className="text-emerald-700 underline font-semibold"
              >
                {SUPPORT_EMAIL}
              </a>{' '}
              within <strong>7 calendar days</strong> with your account email and Dodo Payments receipt ID. Approved
              exception refunds are processed within <strong>1–2 business days</strong> and return in{' '}
              <strong>5–10 business days via Dodo Payments</strong>.
            </p>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-900">
                  Direct Billing &amp; Refund Support
                </p>
                <p className="text-sm font-semibold text-slate-900">
                  <a
                    href={`mailto:${SUPPORT_EMAIL}?subject=Refund%20Request`}
                    className="text-emerald-800 underline underline-offset-2 hover:text-emerald-950"
                  >
                    {SUPPORT_EMAIL}
                  </a>
                </p>
                <p className="text-xs text-slate-600">
                  Include your account email &amp; Dodo Payments receipt/invoice ID · Approved in 1–2 business days
                </p>
              </div>
              <a
                href={`mailto:${SUPPORT_EMAIL}?subject=Refund%20Request`}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold transition-colors shrink-0"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Request Refund</span>
              </a>
            </div>
            <p className="text-xs text-slate-500">
              Want to share general product ideas or feature feedback instead? Use our optional{' '}
              <a
                href={FEEDBACK_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-slate-700 underline font-medium hover:text-slate-900"
              >
                Product Feedback Form
              </a>
              .
            </p>
          </Section>
        </article>
      </main>

      <SiteFooter />
    </div>
  );
}
