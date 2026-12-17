import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Privacy Policy | Free Invoice Generator',
  description: 'How freeinvoice.live handles your invoice data, PDF generation, and fair-use limits.',
  alternates: { canonical: 'https://www.freeinvoice.live/privacy' },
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

export default function PrivacyPolicyPage() {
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
          <h1 className="text-3xl font-extrabold tracking-tight">Privacy Policy</h1>
          <p className="text-sm text-gray-600">Last updated: {LAST_UPDATED}</p>
          <p className="text-sm text-gray-800 leading-relaxed">
            This policy explains what happens to your information when you use freeinvoice.live (&quot;we&quot;,
            &quot;us&quot;). In short: in guest mode your invoices stay in your browser, PDFs are created on our server
            and are not stored, and we use a short-lived anonymous network fingerprint to keep free downloads fair.
          </p>
        </header>

        <Section title="1. Guest mode: data saved in your browser">
          <p>
            Without an account, your business profile, logo, clients, reusable items and invoices are saved only in
            your browser&apos;s local storage (IndexedDB and LocalStorage) on your device. We do not receive or keep a
            copy of this data. Clearing your browser&apos;s site data deletes it, so use the Backup tab to export a JSON
            backup regularly.
          </p>
        </Section>

        <Section title="2. PDF generation">
          <p>
            When you click &quot;Download PDF&quot;, the invoice content (and business details shown on it) is sent over
            an encrypted connection (HTTPS) to our server, converted into a PDF, and returned to your browser. We do
            not store the invoice or the PDF. Custom logos are not sent for plans that don&apos;t include logos on
            exported PDFs.
          </p>
        </Section>

        <Section title="3. Fair-use limits and anonymous network fingerprint">
          <p>
            Guest users can download a limited number of PDFs per day. To enforce this across browsers, our server
            computes a one-way, keyed fingerprint (HMAC-SHA256) of your network (IP) address. The secret key changes
            every day, so fingerprints from different days cannot be linked to each other. We never store your raw IP
            address for this purpose, and each daily counter is deleted automatically within 24 hours.
          </p>
          <p>
            We process this information on the basis of our legitimate interest in preventing abuse and keeping a free
            service available to everyone (GDPR Article 6(1)(f)).
          </p>
        </Section>

        <Section title="4. Bot protection">
          <p>
            To stop automated abuse, we use Cloudflare Turnstile when you download a PDF. Turnstile may process
            technical signals such as your IP address and browser characteristics to tell humans from bots. See{' '}
            <a
              className="underline underline-offset-2"
              href="https://www.cloudflare.com/privacypolicy/"
              target="_blank"
              rel="noopener noreferrer"
            >
              Cloudflare&apos;s privacy policy
            </a>
            .
          </p>
        </Section>

        <Section title="5. Service providers">
          <p>We use the following providers to run the service:</p>
          <ul className="list-disc pl-5 space-y-1">
            <li>Vercel: website hosting and PDF generation servers.</li>
            <li>Upstash: short-lived counters for daily guest download limits (anonymous fingerprints only).</li>
            <li>Cloudflare: bot protection (Turnstile).</li>
            <li>Google Fonts: web fonts loaded with the website.</li>
          </ul>
          <p>
            Optional links on the site (Product Hunt, GitHub, LinkedIn, X/Twitter, and our Google Forms feedback form)
            are operated by those companies under their own privacy policies.
          </p>
        </Section>

        <Section title="6. Cookies">
          <p>
            We do not use advertising or tracking cookies. Your browser storage is used only to save your own invoice
            data and preferences (such as language and whether you have seen the privacy notice).
          </p>
        </Section>

        <Section title="7. Accounts (coming soon)">
          <p>
            We are adding optional accounts with cloud storage. When they launch, this policy will be updated to
            explain what account data we store, where, and for how long, before you are asked to sign up.
          </p>
        </Section>

        <Section title="8. Your rights">
          <p>
            Because guest data lives in your browser, you can view, export, or delete it at any time from the app
            (Backup tab → Export or Clear All Local Data). For any privacy question or request, contact us through our{' '}
            <a className="underline underline-offset-2" href={FEEDBACK_URL} target="_blank" rel="noopener noreferrer">
              contact form
            </a>
            .
          </p>
        </Section>

        <Section title="9. Changes to this policy">
          <p>
            If we change this policy, we will update the date at the top of this page. Significant changes will be
            highlighted in the app.
          </p>
        </Section>
      </div>
    </main>
  );
}
