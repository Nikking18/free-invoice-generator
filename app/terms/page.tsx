import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, FileText } from 'lucide-react';
import { SiteFooter } from '../../components/SiteFooter';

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
    <section className="space-y-2.5">
      <h2 className="text-base sm:text-lg font-bold text-slate-900">{title}</h2>
      <div className="space-y-2.5 text-sm text-slate-700 leading-relaxed">{children}</div>
    </section>
  );
}

export default function TermsOfServicePage() {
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
            <Link href="/privacy" className="hover:text-slate-900 transition-colors">
              Privacy Policy
            </Link>
            <Link href="/refund-policy" className="hover:text-slate-900 transition-colors">
              Refund Policy
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-10">
        <article className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-10 space-y-8 shadow-2xs">
          <header className="space-y-3 border-b border-slate-100 pb-6">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold">
              <FileText className="w-3.5 h-3.5" />
              <span>Legal Agreement</span>
            </div>
            <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-slate-900">
              Terms of Service
            </h1>
            <p className="text-xs font-mono text-slate-500">Last updated: {LAST_UPDATED}</p>
            <p className="text-sm text-slate-700 leading-relaxed">
              Welcome to freeinvoice.live (&quot;Service&quot;, &quot;we&quot;, &quot;us&quot;). By accessing or using our
              website, PDF invoice generator, cloud workspace, or paid subscriptions, you agree to these Terms of Service.
            </p>
          </header>

          <Section title="1. Service tiers & fair use">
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

          <Section title="2. Billing, renewals & cancellations">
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
              <Link href="/refund-policy" className="text-emerald-700 underline font-medium">
                Refund Policy
              </Link>{' '}
              for refund eligibility.
            </p>
          </Section>

          <Section title="3. Your content & legal responsibility">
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

          <Section title="6. Disclaimers & limitation of liability">
            <p>
              The Service is provided &quot;as is&quot; and &quot;as available&quot; without warranties of any kind. We
              recommend keeping periodic JSON backups of critical records. To the maximum extent permitted by law, our
              aggregate liability for any claim arising out of or relating to the Service is limited to the fees you paid
              us in the 12 months preceding the claim.
            </p>
          </Section>

          <Section title="7. Changes & contact">
            <p>
              We may update these Terms from time to time. Material changes will be reflected by the &quot;Last
              updated&quot; date above. Questions or support inquiries can be submitted via our{' '}
              <a
                href={FEEDBACK_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-emerald-700 underline font-medium"
              >
                contact &amp; support form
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
