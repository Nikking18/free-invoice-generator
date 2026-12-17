import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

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
    <section className="space-y-2">
      <h2 className="text-lg font-bold text-black">{title}</h2>
      <div className="space-y-2 text-sm text-gray-800 leading-relaxed">{children}</div>
    </section>
  );
}

export default function RefundPolicyPage() {
  return (
    <main className="min-h-screen bg-white text-black">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-8">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-sm font-semibold text-black bg-gray-100 hover:bg-gray-200 px-3 py-1.5 rounded-md"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to the invoice generator
        </Link>

        <header className="space-y-2">
          <h1 className="text-3xl font-extrabold tracking-tight">Refund Policy</h1>
          <p className="text-sm text-gray-600">Last updated: {LAST_UPDATED}</p>
          <p className="text-sm text-gray-800 leading-relaxed">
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

        <Section title="2. Renewals &amp; mid-cycle cancellations">
          <p>
            You can cancel your subscription at any time in one click from{' '}
            <Link href="/settings/billing" className="underline font-medium">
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
            <a href={FEEDBACK_URL} target="_blank" rel="noopener noreferrer" className="underline font-medium">
              support &amp; refund request form
            </a>
            . Approved refunds are processed back to your original payment method via Stripe within 5–10 business days
            depending on your bank.
          </p>
        </Section>

        <footer className="pt-6 border-t border-gray-200 flex flex-wrap gap-4 text-xs text-gray-600">
          <Link href="/pricing" className="hover:text-black hover:underline">
            Pricing
          </Link>
          <Link href="/terms" className="hover:text-black hover:underline">
            Terms of Service
          </Link>
          <Link href="/privacy" className="hover:text-black hover:underline">
            Privacy Policy
          </Link>
        </footer>
      </div>
    </main>
  );
}
