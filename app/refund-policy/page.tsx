import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import { SiteFooter } from '../../components/SiteFooter';

export const metadata: Metadata = {
  title: 'Refund Policy | Free Invoice Generator',
  description:
    'Clear 14-day refund policy, cancellation terms, and prorated seat billing details for freeinvoice.live Pro and Business plans.',
  alternates: { canonical: 'https://www.freeinvoice.live/refund-policy' },
};

const LAST_UPDATED = 'December 17, 2026';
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

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-10">
        <article className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-10 space-y-8 shadow-2xs">
          <header className="space-y-3 border-b border-slate-100 pb-6">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>14-Day Money-Back Guarantee</span>
            </div>
            <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-slate-900">
              Refund Policy
            </h1>
            <p className="text-xs font-mono text-slate-500">Last updated: {LAST_UPDATED}</p>
            <p className="text-sm text-slate-700 leading-relaxed">
              We want you to feel confident upgrading to Pro or Business on freeinvoice.live. If a paid plan isn&apos;t
              the right fit, our refund and cancellation terms are straightforward and transparent.
            </p>
          </header>

          <Section title="1. 14-day money-back guarantee">
            <p>
              All first-time Pro and Business subscriptions (monthly or annual) are eligible for a{' '}
              <strong>full refund within 14 calendar days</strong> of your initial charge — no hoops to jump through.
            </p>
          </Section>

          <Section title="2. Renewals & mid-cycle cancellations">
            <p>
              You can cancel your subscription at any time in one click from{' '}
              <Link href="/settings/billing" className="text-emerald-700 underline font-medium">
                Billing &amp; Plan Settings
              </Link>
              . Cancellation stops all future renewals immediately while keeping your paid features active through the end
              of your current paid period.
            </p>
            <p>
              If an annual renewal charged accidentally and you have not used paid features since renewal, reach out
              within 7 days of the renewal date and we will gladly refund the charge.
            </p>
          </Section>

          <Section title="3. Business team seat adjustments">
            <p>
              When you add or reduce extra seats on a Business workspace, Stripe automatically calculates a fair
              proration for the remaining days in your billing period. Credits from seat reductions are applied
              automatically toward your next invoice.
            </p>
          </Section>

          <Section title="4. What happens to your data after a refund or cancellation">
            <p>
              Your workspace returns to the Free plan. We never delete your saved invoices, clients, or reusable items on
              downgrade, and you can export a full JSON backup at any time.
            </p>
          </Section>

          <Section title="5. How to request a refund">
            <p>
              Submit your workspace email address and invoice or receipt date through our{' '}
              <a
                href={FEEDBACK_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-emerald-700 underline font-medium"
              >
                support &amp; refund request form
              </a>
              . Approved refunds are processed back to your original payment method via Stripe within 5–10 business days
              depending on your bank.
            </p>
          </Section>
        </article>
      </main>

      <SiteFooter />
    </div>
  );
}
