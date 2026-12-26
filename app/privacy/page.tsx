import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, Mail, ShieldCheck } from 'lucide-react';
import { SiteFooter } from '../../components/SiteFooter';

export const metadata: Metadata = {
  title: 'Privacy Policy | Free Invoice Generator',
  description:
    'How freeinvoice.live handles your invoice data in Private Guest Mode and optional Cloud Accounts, PDF generation, service providers, and GDPR/CCPA rights.',
  alternates: { canonical: 'https://www.freeinvoice.live/privacy' },
};

const LAST_UPDATED = 'December 26, 2026';
const SUPPORT_EMAIL = 'support@freeinvoice.live';
const FEEDBACK_URL =
  'https://docs.google.com/forms/d/e/1FAIpQLScUP7c8Av1NXwCB5oKcO51P0cdisGfSnpc8kVa6osjpa37jZQ/viewform?usp=header';

function Section({ id, title, children }: { id?: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="space-y-2.5 scroll-mt-24">
      <h2 className="text-base sm:text-lg font-bold text-slate-900">{title}</h2>
      <div className="space-y-2.5 text-sm text-slate-700 leading-relaxed">{children}</div>
    </section>
  );
}

export default function PrivacyPolicyPage() {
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
            <Link href="/terms" className="hover:text-slate-900 transition-colors">
              Terms
            </Link>
            <Link href="/refund-policy" className="hover:text-slate-900 transition-colors">
              Refund Policy
            </Link>
          </div>
        </div>
      </header>

      <main id="main-content" className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-10">
        <article className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-10 space-y-8 shadow-2xs">
          <header className="space-y-3 border-b border-slate-100 pb-6">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Privacy &amp; Data Protection</span>
            </div>
            <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-slate-900">
              Privacy Policy
            </h1>
            <p className="text-xs font-mono text-slate-500">Last updated: {LAST_UPDATED}</p>
            <p className="text-sm text-slate-700 leading-relaxed">
              This policy explains how Free Invoice (<strong>freeinvoice.live</strong>, &quot;we&quot;, &quot;us&quot;)
              handles your information. In Private Guest Mode, your invoices stay in your browser and PDFs are created
              ephemerally without being stored. If you optionally sign in with a passwordless email verification code, we
              store your workspace data securely so it syncs across devices.
            </p>
          </header>

          <Section title="1. Local-only / zero-server mode &amp; Guest Mode">
            <p>
              Without an account, your business profile, logo, clients, reusable items, and invoices are saved only in
              your browser&apos;s local storage (IndexedDB and LocalStorage) on your device. We do not receive or keep a
              copy of this data. You can erase all local browser data in 1 click via{' '}
              <strong>Privacy modal → Clear Local Data</strong> (opened from the header/footer privacy link), or export a portable JSON backup anytime from Backup &amp; Restore.
            </p>
            <p>
              <strong>Print / Local PDF</strong> (<code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">window.print()</code>)
              and draft <strong>XRechnung 3.0 / EN 16931 XML export</strong> run strictly in your browser with zero
              bytes sent to our servers.
            </p>
          </Section>

          <Section title="2. PDF generation">
            <p>
              When you click &quot;Download PDF&quot;, the invoice content (and business details shown on it) is sent over
              an encrypted connection (HTTPS) to our server, converted into a vector PDF, and returned to your browser. We
              do not store generated PDF files. For signed-in accounts whose plan includes logos on exported PDFs, our
              server fetches your workspace&apos;s sanitized logo directly from private storage during rendering; custom
              logos are never exported on plans that do not include logo export.
            </p>
          </Section>

          <Section title="3. Fair-use limits and anonymous network fingerprint">
            <p>
              Guest users can download up to 2 watermarked PDFs per UTC day. To enforce this fairly without requiring an
              account, our server computes a one-way, keyed fingerprint (HMAC-SHA256) of your network (IP) address. The
              secret key rotates every day, so fingerprints from different days cannot be linked to each other. We never
              store your raw IP address for this purpose, and each daily counter is deleted automatically within 24 hours.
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
              To stop automated abuse, we use Cloudflare Turnstile on guest PDF downloads and email sign-in requests.
              Signed-in PDF downloads do not run Turnstile checks. Turnstile may process technical signals such as your IP
              address and browser characteristics to distinguish humans from bots. See{' '}
              <a
                className="text-emerald-700 font-medium underline underline-offset-2"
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
            <p>We rely on vetted infrastructure providers to operate freeinvoice.live:</p>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>
                <strong>Clerk:</strong> passwordless email authentication and secure session management (served via{' '}
                <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">clerk.freeinvoice.live</code>).
              </li>
              <li>
                <strong>Dodo Payments (Merchant of Record):</strong> payment processing, global sales tax/VAT/GST
                compliance, subscription billing, prorated seat billing, and customer billing portal for Pro and
                Business plans. We never store your credit card numbers.
              </li>
              <li>
                <strong>Neon:</strong> managed Postgres database storing cloud workspaces for signed-in accounts.
              </li>
              <li>
                <strong>Vercel:</strong> website hosting, API routes, and ephemeral HTTPS PDF generation servers.
              </li>
              <li>
                <strong>Vercel Blob / Cloudflare R2:</strong> private object storage for sanitized, EXIF-stripped business
                logo images.
              </li>
              <li>
                <strong>Resend:</strong> transactional email delivery for direct client invoice emails and team
                invitations.
              </li>
              <li>
                <strong>Upstash:</strong> short-lived counters for daily guest download limits (daily-rotating anonymous
                HMAC-SHA256 fingerprints only).
              </li>
              <li>
                <strong>Cloudflare Turnstile:</strong> bot protection for guest PDF exports and sign-in requests.
              </li>
              <li>
                <strong>Self-hosted fonts:</strong> Fonts are self-hosted at build time — zero runtime requests to
                Google Fonts.
              </li>
              <li>
                <strong>Google Analytics 4 &amp; Google Ads (when enabled):</strong> privacy-respecting aggregate
                website traffic measurement and paid-search conversion attribution (such as page views, account sign-ups,
                and subscription upgrades). We <strong>never</strong> send invoice contents, client names, line items,
                or client invoice totals to Google Analytics or Google Ads.
              </li>
            </ul>
            <p>
              Optional external links on the site (Product Hunt, the Free Invoice LinkedIn Company Page, and our
              optional Product Feedback Form on Google Forms) are operated by those third parties under their own
              privacy policies.
            </p>
          </Section>

          <Section title="6. Cookies &amp; analytics">
            <p>
              In Guest Mode, your invoice data stays strictly in browser storage (IndexedDB and LocalStorage). Our
              authentication provider (Clerk) sets a strictly necessary signed-out state marker (
              <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">__client_uat=0</code>) so the app
              knows you are browsing as a guest. If you arrive via a promotional link (such as{' '}
              <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">?promo=EARLY25</code>), a
              first-party cookie remembers your discount code for 30 days.
            </p>
            <p>
              When Google Analytics 4 or Google Ads conversion tags are configured, Google may set first-party
              measurement cookies (such as{' '}
              <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">_ga</code>) to measure aggregate
              site visits, AI/search referrals, and subscription conversion effectiveness. Your private invoice data,
              client directory, and line items are never shared with analytics or advertising tags, and you can block
              analytics cookies anytime using your browser privacy controls or ad blocker without affecting core
              invoicing features. For visitors in the 30 EEA countries, United Kingdom, and Switzerland, Google Consent
              Mode v2 (Advanced mode) keeps{' '}
              <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">analytics_storage</code>,{' '}
              <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">ad_storage</code>,{' '}
              <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">ad_user_data</code>, and{' '}
              <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">ad_personalization</code>{' '}
              denied until you opt in via our equal-weight <strong>Decline optional / Accept analytics</strong> banner
              (press <kbd className="font-mono text-xs font-semibold text-slate-900">Esc</kbd> to decline). While denied,
              no measurement cookies (such as <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">_ga</code>)
              are set, though <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">gtag.js</code>{' '}
              may send cookieless, non-identifying consent-state pings to Google. Anyone can change or withdraw consent
              anytime using the &quot;Cookie preferences&quot; link in the footer.
            </p>
            <p>
              When you sign in to a cloud account, Clerk sets a strictly necessary authentication session cookie
              configured with <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">HttpOnly</code>,{' '}
              <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">Secure</code>, and{' '}
              <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">SameSite=Lax</code> to keep your
              workspace session secure. Signing out clears this session cookie immediately.
            </p>
          </Section>

          <Section title="7. Accounts and cloud storage">
            <p>
              Creating an account is completely optional. When you sign in with a passwordless email verification code, we
              store:
            </p>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>
                <strong>Account details:</strong> your email address, display name, and authentication metadata.
              </li>
              <li>
                <strong>Workspace data:</strong> your business profile, sanitized logo image (re-encoded on upload to
                strip EXIF and location metadata), saved clients, reusable items, invoices, line items, delivery/view
                status timestamps, and monthly PDF usage counter.
              </li>
            </ul>
            <p>
              All cloud data is isolated per workspace so only authenticated workspace members with the appropriate role
              can read or modify your records or fetch your private logo. If you choose to import previous browser data
              into your cloud workspace, we copy those records without automatically deleting your local browser data.
            </p>
          </Section>

          <Section title="8. Your GDPR rights &amp; privacy contact">
            <p>
              In both Guest Mode and Cloud Mode, you can export all of your invoices, clients, items, business profile,
              and logo as JSON or CSV at any time from Backup &amp; Restore, and erase local browser drafts in 1 click
              using <strong>Clear Local Data</strong>.
            </p>
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-700">
                  <tr>
                    <th className="py-2 px-3 font-semibold whitespace-nowrap">Right</th>
                    <th className="py-2 px-3 font-semibold">Action / SLA</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700 align-top">
                  <tr>
                    <td className="py-2 px-3 font-semibold text-slate-900 whitespace-nowrap">Art. 15 Access</td>
                    <td className="py-2 px-3">View in-app or email {SUPPORT_EMAIL} (7 business days; max 30 days).</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-semibold text-slate-900 whitespace-nowrap">Art. 16 Rectification</td>
                    <td className="py-2 px-3">Edit profiles, clients, items &amp; invoices directly in-app or email {SUPPORT_EMAIL}.</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-semibold text-slate-900 whitespace-nowrap">Art. 17 Erasure</td>
                    <td className="py-2 px-3">1-click Clear Local Data (Guest) or request full cloud/logo deletion via {SUPPORT_EMAIL}.</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-semibold text-slate-900 whitespace-nowrap">Art. 18 Restriction</td>
                    <td className="py-2 px-3">Use Local-Only mode or email {SUPPORT_EMAIL} to restrict cloud processing.</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-semibold text-slate-900 whitespace-nowrap">Art. 20 Portability</td>
                    <td className="py-2 px-3">Self-serve Export JSON, Export CSV, and draft XRechnung 3.0 XML download.</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-semibold text-slate-900 whitespace-nowrap">Art. 21 Objection</td>
                    <td className="py-2 px-3">Decline optional cookies in banner/footer or email {SUPPORT_EMAIL}.</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-semibold text-slate-900 whitespace-nowrap">Art. 77 Complaint</td>
                    <td className="py-2 px-3">Lodge a complaint with your EU/EEA supervisory authority, UK ICO, or Swiss FDPIC.</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p>
              To request a GDPR, UK GDPR, CCPA/CPRA, or India DPDP Act 2023 data export, correction, withdrawal of
              consent, or permanent deletion of your cloud account and all associated database and logo records — or to
              contact our Grievance &amp; Privacy Desk — email us directly at{' '}
              <a
                className="text-emerald-700 font-semibold underline underline-offset-2"
                href={`mailto:${SUPPORT_EMAIL}?subject=Privacy%20%2F%20GDPR%20Request`}
              >
                {SUPPORT_EMAIL}
              </a>
              . We acknowledge all privacy and support requests within <strong>24–48 hours</strong> and complete
              verified GDPR/CCPA data export and account deletion requests <strong>within 7 business days</strong>{' '}
              (statutory max 30 days).
            </p>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-900">
                  Official Privacy &amp; Support Contact
                </p>
                <p className="text-sm font-semibold text-slate-900">
                  Free Invoice (freeinvoice.live) ·{' '}
                  <a
                    href={`mailto:${SUPPORT_EMAIL}`}
                    className="text-emerald-800 underline underline-offset-2 hover:text-emerald-950"
                  >
                    {SUPPORT_EMAIL}
                  </a>
                </p>
                <p className="text-xs text-slate-600">
                  Response SLA: 1–2 business days · GDPR/CCPA export &amp; deletion completed within 7 business days
                </p>
              </div>
              <a
                href={`mailto:${SUPPORT_EMAIL}?subject=Privacy%20%2F%20Data%20Request`}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold transition-colors shrink-0"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Email Support</span>
              </a>
            </div>
            <p className="text-xs text-slate-500">
              For general feature ideas or optional product suggestions (not privacy or deletion requests), you may also
              use our optional{' '}
              <a
                className="text-slate-700 font-medium underline underline-offset-2 hover:text-slate-900"
                href={FEEDBACK_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                Product Feedback Form
              </a>
              .
            </p>
          </Section>

          <Section id="data-processing" title="9. Data processing &amp; international transfers (GDPR / UK GDPR)">
            <p>
              When you use optional Cloud Accounts or paid subscriptions, Free Invoice acts as a data processor for
              your client and invoice records and relies on vetted sub-processors including{' '}
              <strong>Clerk</strong> (authentication), <strong>Dodo Payments</strong> (Merchant of Record billing and
              global tax compliance), <strong>Neon</strong> (cloud Postgres), <strong>Vercel</strong> (hosting and
              ephemeral PDF rendering), <strong>Vercel Blob / Cloudflare R2</strong> (sanitized logo storage),{' '}
              <strong>Resend</strong> (transactional email), <strong>Upstash</strong> (short-lived HMAC counters), and{' '}
              <strong>Cloudflare Turnstile</strong> (bot protection). Private Guest Mode invoices remain in your
              browser, and ephemeral PDF rendering discards invoice payloads immediately after returning your file.
            </p>
            <p>
              For visitors in the EEA, United Kingdom, and Switzerland, Google Consent Mode v2 keeps optional analytics
              and advertising storage denied until you opt in via the Cookie Preferences banner. Because our cloud
              infrastructure providers operate across multiple regions (including the United States and EU), any
              international transfers rely on those providers&apos; applicable safeguards (such as EU Standard
              Contractual Clauses (SCCs) or equivalent frameworks). Review our printable{' '}
              <Link href="/dpa" className="text-emerald-700 font-semibold underline underline-offset-2">
                DPA &amp; Security Overview
              </Link>{' '}
              for the full sub-processor register and TOMs, or email{' '}
              <a
                href={`mailto:${SUPPORT_EMAIL}?subject=DPA%20%2F%20SCC%20Request`}
                className="text-emerald-700 font-semibold underline underline-offset-2"
              >
                {SUPPORT_EMAIL}
              </a>
              .
            </p>
          </Section>

          <Section id="chrome-extension" title="10. Chrome browser extension (Quick Invoice)">
            <p>
              Our optional Chrome browser extension,{' '}
              <strong>Free Invoice — Quick Invoice &amp; Tax Calculator</strong>, runs entirely on your device. It
              performs <strong>zero automatic data collection</strong>, includes no analytics or tracking scripts, never
              reads your browsing history, never reads webpages in the background, and requests zero host permissions.
            </p>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>
                <strong>storage:</strong> saves your preferred currency, tax preset, default hourly rate, and active
                billable timer state locally on your device via{' '}
                <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">chrome.storage.local</code>{' '}
                so your progress stays intact when you reopen the popup.
              </li>
              <li>
                <strong>contextMenus:</strong> adds the right-click <em>Send to Free Invoice</em> menu item so only
                text you explicitly highlight is parsed in-memory on your device.
              </li>
              <li>
                <strong>alarms:</strong> clears the brief &quot;OK&quot; confirmation badge on the toolbar icon
                roughly 30 seconds after you trigger <em>Send to Free Invoice</em>.
              </li>
            </ul>
            <p>
              Calculated totals, timer entries, or highlighted text are passed via URL parameters to{' '}
              <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">
                https://www.freeinvoice.live/builder
              </code>{' '}
              <strong>only</strong> when you explicitly click a button inside the popup or select{' '}
              <em>Send to Free Invoice</em> from the right-click menu.
            </p>
          </Section>

          <Section title="11. Retention, children&apos;s privacy &amp; policy updates">
            <p>
              <strong>Data Retention:</strong> Guest Mode localStorage/IndexedDB persists until you clear your browser
              or click <strong>Clear Local Data</strong>. Daily guest fair-use HMAC IP hashes expire automatically via
              24-hour TTL. Cloud workspace records remain stored until you delete them or request account erasure
              (completed within 7 business days; statutory max 30 days). Abuse, security, and rate-limit logs are kept
              for &lt;= 30–90 days. Billing/tax receipts processed by Dodo Payments (Merchant of Record) are retained
              per statutory tax-law requirements (typically 7–10 years). See{' '}
              <a href="/.well-known/security.txt" className="font-mono text-xs text-emerald-700 underline font-medium">
                /.well-known/security.txt
              </a>{' '}
              for security reporting.
            </p>
            <p>
              <strong>Children&apos;s Privacy:</strong> Free Invoice is intended for adults (18+) and business users.
              We do not knowingly collect personal information from anyone under 18. If you believe a minor has created
              an account, email{' '}
              <a href={`mailto:${SUPPORT_EMAIL}`} className="text-emerald-700 underline font-medium">
                {SUPPORT_EMAIL}
              </a>{' '}
              and we will remove it promptly.
            </p>
            <p>
              <strong>Changes to this policy:</strong> If we change this policy, we will update the &quot;Last
              updated&quot; date at the top of this page. Significant changes will be highlighted in the app.
            </p>
          </Section>
        </article>
      </main>

      <SiteFooter />
    </div>
  );
}
