import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Terms of Service | Free Invoice Generator',
  description:
    'Terms of Service for using freeinvoice.live — covering Guest Mode, Free accounts, Pro and Business subscriptions, team seats, and acceptable use.',
  alternates: { canonical: 'https://www.freeinvoice.live/terms' },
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

export default function TermsOfServicePage() {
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
          <h1 className="text-3xl font-extrabold tracking-tight">Terms of Service</h1>
          <p className="text-sm text-gray-600">Last updated: {LAST_UPDATED}</p>
          <p className="text-sm text-gray-800 leading-relaxed">
            Welcome to freeinvoice.live (&quot;Service&quot;, &quot;we&quot;, &quot;us&quot;). By accessing or using our
            website, PDF invoice generator, cloud workspace, or paid subscriptions, you agree to these Terms of Service.
          </p>
        </header>

        <Section title="1. Service tiers &amp; fair use">
          <p>
            <strong>Guest Mode (No Account):</strong> Guests may generate up to 2 watermarked PDF invoices per UTC day
            per network, with drafts stored locally in their browser. Attempting to circumvent fair-use limits through
            automated bots or scripts is prohibited.
          </p>
          <p>
            <strong>Free Account:</strong> Registered Free accounts include up to 10 watermark-free PDF exports per
            calendar month and cloud storage up to 25 invoices, 5 clients, and 10 reusable items. Custom logos may be
            previewed in-app, while logo rendering on exported PDFs requires a paid plan.
          </p>
          <p>
            <strong>Pro &amp; Business Subscriptions:</strong> Paid subscriptions unlock unlimited PDF generation,
            unlimited cloud storage, custom logos on PDF exports, all invoice templates, and (on Business) multi-user
            team workspaces with role-based permissions.
          </p>
        </Section>

        <Section title="2. Billing, renewals &amp; cancellations">
          <p>
            Paid plans are billed in advance on a monthly or annual basis via our payment processor, Stripe. Business
            plans include 3 team seats in the base subscription; additional seats are billed at the listed per-seat rate
            and prorated automatically when added or removed mid-cycle.
          </p>
          <p>
            Subscriptions renew automatically unless canceled before the end of the current billing period via the
            Billing Portal in your workspace settings. When you cancel, you retain paid access until the end of your
            paid period, after which your workspace returns to the Free plan. We never delete your invoices, clients, or
            items upon downgrade.
          </p>
          <p>
            If a renewal payment fails, your workspace enters a 7-day grace period so you can update your payment method
            without losing uninterrupted access. See our{' '}
            <Link href="/refund-policy" className="underline font-medium">
              Refund Policy
            </Link>{' '}
            for refund eligibility.
          </p>
        </Section>

        <Section title="3. Your content &amp; legal responsibility">
          <p>
            You retain full ownership of all business details, client records, logos, and invoices you create using
            freeinvoice.live. You are solely responsible for the accuracy of your tax rates, currency figures, legal
            disclosures, and compliance with accounting or tax laws in your jurisdiction.
          </p>
        </Section>

        <Section title="4. Acceptable use">
          <p>
            You agree not to use the Service to generate fraudulent or deceptive invoices, conduct phishing, upload
            malicious files, impersonate another business without authorization, or disrupt the platform&apos;s
            infrastructure. We reserve the right to suspend or terminate accounts that violate these rules.
          </p>
        </Section>

        <Section title="5. Team workspaces">
          <p>
            Workspace Owners on the Business plan are responsible for managing team members, assigning appropriate roles
            (Owner, Admin, Member, Viewer), and maintaining paid seat counts. Removing a team member revokes their
            access immediately.
          </p>
        </Section>

        <Section title="6. Disclaimers &amp; limitation of liability">
          <p>
            The Service is provided &quot;as is&quot; and &quot;as available&quot; without warranties of any kind. We
            recommend keeping periodic JSON backups of critical records. To the maximum extent permitted by law, our
            aggregate liability for any claim arising out of or relating to the Service is limited to the fees you paid
            us in the 12 months preceding the claim.
          </p>
        </Section>

        <Section title="7. Changes &amp; contact">
          <p>
            We may update these Terms from time to time. Material changes will be reflected by the &quot;Last
            updated&quot; date above. Questions or support inquiries can be submitted via our{' '}
            <a href={FEEDBACK_URL} target="_blank" rel="noopener noreferrer" className="underline font-medium">
              contact &amp; support form
            </a>
            .
          </p>
        </Section>

        <footer className="pt-6 border-t border-gray-200 flex flex-wrap gap-4 text-xs text-gray-600">
          <Link href="/pricing" className="hover:text-black hover:underline">
            Pricing
          </Link>
          <Link href="/privacy" className="hover:text-black hover:underline">
            Privacy Policy
          </Link>
          <Link href="/refund-policy" className="hover:text-black hover:underline">
            Refund Policy
          </Link>
        </footer>
      </div>
    </main>
  );
}
