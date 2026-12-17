import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Privacy Policy | Free Invoice Generator',
  description:
    'How freeinvoice.live handles your invoice data in Private Guest Mode and optional Cloud Accounts, PDF generation, and fair-use limits.',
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
            &quot;us&quot;). In Private Guest Mode, your invoices stay in your browser and PDFs are created ephemerally
            without being stored. If you optionally sign in with Google or an email magic link, we store your workspace
            data securely so it syncs across devices.
          </p>
        </header>

        <Section title="1. Guest mode: data saved in your browser">
          <p>
            Without an account, your business profile, logo, clients, reusable items, and invoices are saved only in
            your browser&apos;s local storage (IndexedDB and LocalStorage) on your device. We do not receive or keep a
            copy of this data. Clearing your browser&apos;s site data deletes it, so use the Backup tab to export a JSON
            backup regularly.
          </p>
        </Section>

        <Section title="2. PDF generation">
          <p>
            When you click &quot;Download PDF&quot;, the invoice content (and business details shown on it) is sent over
            an encrypted connection (HTTPS) to our server, converted into a PDF, and returned to your browser. We do
            not store generated PDF files. For signed-in accounts whose plan includes logos on exported PDFs, our server
            fetches your workspace&apos;s sanitized logo directly from private storage during rendering; custom logos are
            never exported on plans that do not include logo export.
          </p>
        </Section>

        <Section title="3. Fair-use limits and anonymous network fingerprint">
          <p>
            Guest users can download a limited number of PDFs per day (2/day). To enforce this across browsers without
            requiring an account, our server computes a one-way, keyed fingerprint (HMAC-SHA256) of your network (IP)
            address. The secret key changes every day, so fingerprints from different days cannot be linked to each
            other. We never store your raw IP address for this purpose, and each daily counter is deleted automatically
            within 24 hours.
          </p>
          <p>
            Signed-in Free accounts track a monthly PDF counter per workspace (10 watermark-free PDFs per month) rather
            than using IP fingerprints.
          </p>
          <p>
            We process fair-use counters on the basis of our legitimate interest in preventing abuse and keeping a free
            service available to everyone (GDPR Article 6(1)(f)).
          </p>
        </Section>

        <Section title="4. Bot protection">
          <p>
            To stop automated abuse, we use Cloudflare Turnstile on guest PDF downloads and email sign-in link requests.
            Signed-in PDF downloads do not run Turnstile checks. Turnstile may process technical signals such as your IP
            address and browser characteristics to distinguish humans from bots. See{' '}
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
            <li>Vercel: website hosting, API routes, and PDF generation servers.</li>
            <li>Neon: managed Postgres database storing cloud workspaces for signed-in accounts.</li>
            <li>Cloudflare R2 / Vercel Blob: private storage for sanitized business logo images.</li>
            <li>Resend: transactional email delivery for passwordless magic sign-in links and team invitations.</li>
            <li>Stripe: payment processing, subscription billing, and customer billing portal for paid plans. We never store your credit card numbers.</li>
            <li>Google: optional OAuth sign-in when you choose &quot;Continue with Google&quot;.</li>
            <li>Upstash: short-lived counters for daily guest download limits (anonymous fingerprints only).</li>
            <li>Cloudflare Turnstile: bot protection for guest PDF exports and sign-in link requests.</li>
            <li>Google Fonts: web fonts loaded with the website.</li>
          </ul>
          <p>
            Optional links on the site (Product Hunt, GitHub, LinkedIn, X/Twitter, and our Google Forms feedback form)
            are operated by those companies under their own privacy policies.
          </p>
        </Section>

        <Section title="6. Cookies">
          <p>
            We do not use advertising, analytics, or third-party tracking cookies. In Guest Mode, freeinvoice.live sets
            zero cookies and uses browser storage only for your local invoice data and preferences (such as language and
            whether you have seen the privacy notice).
          </p>
          <p>
            When you sign in to a cloud account, we set a single strictly necessary authentication session cookie
            configured with <code className="font-mono text-xs">HttpOnly</code>,{' '}
            <code className="font-mono text-xs">Secure</code>, and{' '}
            <code className="font-mono text-xs">SameSite=Lax</code> to keep you signed in securely. Signing out
            clears this cookie immediately.
          </p>
        </Section>

        <Section title="7. Accounts and cloud storage">
          <p>
            Creating an account is completely optional. When you sign in with Google or an email magic link, we store:
          </p>
          <ul className="list-disc pl-5 space-y-1">
            <li>
              <strong>Account details:</strong> your email address, display name, optional Google profile image URL, and
              sign-in method.
            </li>
            <li>
              <strong>Workspace data:</strong> your business profile, sanitized logo image (re-encoded on upload to strip
              EXIF and location metadata), saved clients, reusable items, invoices, line items, and monthly PDF usage
              counter.
            </li>
          </ul>
          <p>
            All cloud data is isolated per workspace so only your authenticated session can read or modify your records
            or fetch your private logo. If you choose to import previous browser data into your cloud workspace, we copy
            those records without automatically deleting your local browser data.
          </p>
        </Section>

        <Section title="8. Your rights">
          <p>
            In both Guest Mode and Cloud Mode, you can export all of your invoices, clients, items, business profile,
            and logo as a portable JSON file at any time from the Backup tab, and delete individual invoices, clients,
            items, or logos directly in the app.
          </p>
          <p>
            To request complete deletion of your cloud account and all associated database and logo records, or for any
            other privacy question or GDPR/CCPA request, contact us through our{' '}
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

        <footer className="pt-6 border-t border-gray-200 flex flex-wrap gap-4 text-xs text-gray-600">
          <Link href="/pricing" className="hover:text-black hover:underline">
            Pricing
          </Link>
          <Link href="/terms" className="hover:text-black hover:underline">
            Terms of Service
          </Link>
          <Link href="/refund-policy" className="hover:text-black hover:underline">
            Refund Policy
          </Link>
        </footer>
      </div>
    </main>
  );
}
