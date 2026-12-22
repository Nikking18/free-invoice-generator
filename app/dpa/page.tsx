import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, Mail, Printer, ShieldCheck } from 'lucide-react';
import { SiteFooter } from '../../components/SiteFooter';

export const metadata: Metadata = {
  title: 'GDPR DPA & Security Overview | Free Invoice Generator',
  description:
    'GDPR Art. 28 Data Processing Addendum, sub-processor list, security controls, zero-DB Guest Mode, and EU/UK SCC safeguards for freeinvoice.live.',
  alternates: { canonical: 'https://www.freeinvoice.live/dpa' },
};

const LAST_UPDATED = 'December 22, 2026';
const SUPPORT_EMAIL = 'support@freeinvoice.live';
const SIGNED_DPA_MAILTO = `mailto:${SUPPORT_EMAIL}?subject=Signed%20DPA%20Request`;

const SUB_PROCESSORS = [
  {
    name: 'Clerk',
    purpose: 'Passwordless email authentication, session cookies, and SSO management.',
    data: 'Email address, display name, auth metadata, session tokens.',
    location: 'United States / Global edge (clerk.freeinvoice.live)',
  },
  {
    name: 'Dodo Payments',
    purpose: 'Merchant of Record subscription billing, global VAT/GST/sales tax, and billing portal.',
    data: 'Billing contact, plan/interval, tax receipts (card data never touches our servers).',
    location: 'United States / Global',
  },
  {
    name: 'Neon / Postgres',
    purpose: 'Managed relational database for optional signed-in cloud workspaces.',
    data: 'Workspace profiles, invoices, line items, clients, delivery timestamps, team roles.',
    location: 'United States / EU-compatible cloud region',
  },
  {
    name: 'Vercel',
    purpose: 'Application hosting, edge routing, and ephemeral HTTPS PDF rendering.',
    data: 'HTTP request metadata and transient invoice payload bytes during PDF generation.',
    location: 'Global edge / United States',
  },
  {
    name: 'Vercel Blob / Cloudflare R2',
    purpose: 'Private object storage for optional sanitized business logos and cached PDF assets.',
    data: 'Re-encoded, EXIF-stripped logo images and workspace-scoped private objects.',
    location: 'Global cloud storage',
  },
  {
    name: 'Resend',
    purpose: 'Transactional delivery for client invoice emails, Reply-To verification, and team invites.',
    data: 'Recipient email, Reply-To email, email subject/note, attached PDF invoice.',
    location: 'United States / Global',
  },
  {
    name: 'Upstash Redis',
    purpose: 'Ephemeral rate limits, webhook replay deduplication, and daily guest download counters.',
    data: 'Daily-rotating keyed HMAC-SHA256 IP hashes and short-lived TTL counters (no raw IPs).',
    location: 'Global cloud region',
  },
  {
    name: 'Cloudflare Turnstile',
    purpose: 'Bot and abuse protection on anonymous guest PDF exports and sign-in requests.',
    data: 'Transient browser signals and IP metadata processed by Cloudflare.',
    location: 'Global edge',
  },
] as const;

const GDPR_RIGHTS = [
  {
    right: 'Art. 15 — Access',
    action: 'View workspace records directly in-app or request a full account summary via support@freeinvoice.live (completed within 7 business days; statutory max 30 days).',
  },
  {
    right: 'Art. 16 — Rectification',
    action: 'Edit business profile, clients, line items, and draft/saved invoices anytime directly in the builder, or email support@freeinvoice.live for account metadata updates.',
  },
  {
    right: 'Art. 17 — Erasure',
    action: 'Guest Mode: click Clear Local Data in the Privacy modal (opened from the header/footer privacy link) or clear browser storage. Cloud Mode: delete individual records in-app or email support@freeinvoice.live for full account & logo deletion (within 7 business days; statutory max 30 days).',
  },
  {
    right: 'Art. 18 — Restriction',
    action: 'Switch to Local-Only mode (no cloud sync) or email support@freeinvoice.live to request temporary processing restriction while a request is reviewed.',
  },
  {
    right: 'Art. 20 — Portability',
    action: 'Self-serve 1-click Backup & Restore -> Export JSON (full workspace) or Export CSV (RFC-4180 ledger) plus client-side XRechnung 3.0 XML draft export on all tiers.',
  },
  {
    right: 'Art. 21 — Objection',
    action: 'Click Decline optional (or press Escape) in the Cookie Preferences banner, reopen preferences via footer anytime, or email support@freeinvoice.live to object to legitimate-interest processing.',
  },
  {
    right: 'Art. 77 — Complaint',
    action: 'You have the right to lodge a complaint with your local EU/EEA supervisory authority (e.g., BfDI or state Datenschutzbehörde in Germany), the UK ICO, or the Swiss FDPIC.',
  },
] as const;

const RETENTION_SCHEDULE = [
  {
    category: 'Guest Mode browser storage (localStorage / IndexedDB)',
    period: 'Until you clear browser site data or click Clear Local Data.',
  },
  {
    category: 'Guest quota HMAC-SHA256 IP hash (Upstash Redis)',
    period: '24-hour TTL (daily-rotating secret key; auto-expires automatically).',
  },
  {
    category: 'Optional Cloud Account & workspace records',
    period: 'Retained until you delete records or request account deletion (7 business days SLA; max 30 days).',
  },
  {
    category: 'Billing & tax receipts (Dodo Payments MoR)',
    period: 'Statutory tax-law retention required for Merchant of Record accounting (typically 7–10 years).',
  },
  {
    category: 'Abuse, security & rate-limit logs',
    period: '<= 30–90 days (operational security and anti-abuse diagnostics only).',
  },
] as const;

function Section({ id, title, children }: { id?: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="space-y-3 scroll-mt-24">
      <h2 className="text-base sm:text-lg font-bold text-slate-900">{title}</h2>
      <div className="space-y-2.5 text-sm text-slate-700 leading-relaxed">{children}</div>
    </section>
  );
}

export default function DpaSecurityPage() {
  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-slate-900">
      <header className="print:hidden bg-white/95 backdrop-blur-xs border-b border-slate-200 sticky top-0 z-20">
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
              Privacy
            </Link>
            <Link href="/terms" className="hover:text-slate-900 transition-colors">
              Terms
            </Link>
          </div>
        </div>
      </header>

      <main id="main-content" className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-10 print:max-w-none print:px-0 print:py-0">
        <article className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-10 space-y-8 shadow-2xs print:border-0 print:rounded-none print:shadow-none print:p-0">
          <header className="space-y-3 border-b border-slate-100 pb-6">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>GDPR Art. 28 &amp; Security Overview</span>
            </div>
            <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-slate-900">
              Data Processing Addendum &amp; Security Overview
            </h1>
            <p className="text-xs font-mono text-slate-500">
              Effective / Last updated: {LAST_UPDATED} · Applies to freeinvoice.live
            </p>
            <p className="text-sm text-slate-700 leading-relaxed">
              This printable addendum summarizes how Free Invoice (<strong>freeinvoice.live</strong>, operated as an
              independent web SaaS from India) processes personal data on behalf of business customers using optional
              Cloud Accounts, and documents the technical and organizational security controls protecting your workspace.
            </p>
            <div className="print:hidden flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-600">
              <Printer className="w-3.5 h-3.5 text-slate-700 shrink-0" aria-hidden="true" />
              <span>
                Need a PDF copy for procurement? Press <kbd className="font-mono font-semibold text-slate-900">Ctrl+P</kbd>{' '}
                (<kbd className="font-mono font-semibold text-slate-900">Cmd+P</kbd> on Mac) and select{' '}
                <strong>Save as PDF</strong>.
              </span>
            </div>
          </header>

          <Section id="guest-mode" title="1. Local-Only / Zero-Server Mode &amp; Guest PDF rendering">
            <p>
              Without signing in, your business profile, clients, line items, and drafts remain strictly in your
              browser&apos;s local storage (<code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">localStorage</code>{' '}
              and IndexedDB) — zero bytes are persisted in our Postgres database.
            </p>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>
                <strong>Print / Local PDF (<code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">window.print()</code>):</strong>{' '}
                Generates a PDF straight inside your browser with <strong>zero server request</strong> and zero Turnstile
                check — invoice data never leaves your device.
              </li>
              <li>
                <strong>XRechnung 3.0 / EN 16931 XML export (beta draft):</strong> Generated purely client-side in
                TypeScript via browser Blob download — zero network upload. Validate exported XML before statutory filing.
              </li>
              <li>
                <strong>Optional server PDF Download:</strong> If a guest clicks the server <strong>Download PDF</strong>{' '}
                button, the payload is validated, rendered transiently into PDF bytes in memory, and streamed back with{' '}
                <strong>zero Postgres persistence</strong> (only a daily-rotating HMAC-SHA256 IP hash and short-lived
                content hash enforce the 2 PDFs/day fair-use quota).
              </li>
            </ul>
            <p>
              Zero bytes of your invoice content touch our servers unless you explicitly click server PDF download,
              send via email/WhatsApp, or sign in to an optional Cloud Workspace.
            </p>
          </Section>

          <Section id="no-ai-training" title="2. Zero AI model training on customer data">
            <p>
              We <strong>do not</strong> use customer invoices, line items, pricing, business profiles, logos, or client
              records to train, fine-tune, or evaluate any AI or machine-learning model, and we do not sell or share
              invoice contents with third-party data brokers, advertisers, or analytics platforms.
            </p>
          </Section>

          <Section id="scope" title="3. GDPR Article 28 processing details &amp; roles">
            <ul className="list-disc pl-5 space-y-1.5">
              <li>
                <strong>Roles:</strong> For optional Cloud Workspaces, you (the customer) act as the{' '}
                <strong>Data Controller</strong> and Free Invoice acts as the <strong>Data Processor</strong> for the
                client and invoice records you upload. In Guest Mode, Free Invoice does not store your drafts on its
                servers.
              </li>
              <li>
                <strong>Subject matter &amp; duration:</strong> Generating, storing (in Cloud Mode), and optionally
                delivering invoices, quotes, estimates, and receipts for the duration of your active workspace until you
                delete records or close your account.
              </li>
              <li>
                <strong>Categories of data &amp; data subjects:</strong> Business contact details, client names/emails/
                addresses/tax IDs, invoice line items, payment instructions, and delivery/view timestamps entered by the
                customer for their own customers, contractors, or team members.
              </li>
              <li>
                <strong>Documented instructions &amp; confidentiality:</strong> We process personal data solely to provide
                and secure the Service, enforce anti-abuse controls, or comply with applicable law.
              </li>
            </ul>
          </Section>

          <Section id="sub-processors" title="4. Authorized sub-processor register">
            <p>
              We engage the following vetted infrastructure sub-processors under written data-protection commitments to
              operate <strong>freeinvoice.live</strong>:
            </p>
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-700">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Sub-processor</th>
                    <th className="py-2.5 px-3 font-semibold">Purpose</th>
                    <th className="py-2.5 px-3 font-semibold">Data processed</th>
                    <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Region</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700 align-top">
                  {SUB_PROCESSORS.map((sp) => (
                    <tr key={sp.name}>
                      <td className="py-2.5 px-3 font-semibold text-slate-900 whitespace-nowrap">{sp.name}</td>
                      <td className="py-2.5 px-3">{sp.purpose}</td>
                      <td className="py-2.5 px-3">{sp.data}</td>
                      <td className="py-2.5 px-3 whitespace-nowrap">{sp.location}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-slate-500">
              We update this register and the &quot;Last updated&quot; date above before introducing a new material
              sub-processor handling customer workspace records.
            </p>
          </Section>

          <Section id="toms" title="5. Technical &amp; Organizational Measures (TOMs)">
            <ul className="list-disc pl-5 space-y-1.5">
              <li>
                <strong>Transport &amp; browser hardening:</strong> TLS 1.2+ encryption in transit with HSTS (
                <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">
                  max-age=63072000; includeSubDomains; preload
                </code>
                ), strict <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">Content-Security-Policy</code>{' '}
                (<code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">object-src &apos;none&apos;</code>,{' '}
                <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">frame-ancestors &apos;none&apos;</code>
                ), <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">X-Frame-Options: DENY</code>,
                and <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">X-Content-Type-Options: nosniff</code>.
              </li>
              <li>
                <strong>Tenant isolation &amp; RBAC:</strong> Cloud database queries and mutations are scoped by{' '}
                <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">organizationId</code> with
                role-based permissions (<code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">owner</code>,{' '}
                <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">admin</code>,{' '}
                <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">member</code>, and read-only{' '}
                <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">viewer</code>).
              </li>
              <li>
                <strong>Token &amp; webhook security:</strong> Hosted share links and team invitations use 160-bit
                cryptographic tokens; public share pages carry <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">noindex, nofollow</code>{' '}
                and <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">no-store</code> headers.
                Billing and email webhooks enforce HMAC signature verification (<code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">standardwebhooks</code>{' '}
                / Svix, 300-second replay tolerance) and idempotency guards.
              </li>
              <li>
                <strong>Fail-closed administration &amp; auth:</strong> Internal admin pages and APIs (
                <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">/admin</code>,{' '}
                <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">/api/admin/*</code>) fail
                closed with HTTP <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">401</code> /{' '}
                <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">403</code> and require verified
                email identity. Mutating APIs enforce same-origin checks and rate limiting.
              </li>
              <li>
                <strong>Data minimization on uploads:</strong> Uploaded business logos are re-encoded server-side to
                strip EXIF and location metadata and stored privately; free/guest plans do not embed logos on exported
                PDFs.
              </li>
              <li>
                <strong>Analytics &amp; consent truthfulness (Google Consent Mode v2):</strong> In the 30 EEA countries,
                the United Kingdom, and Switzerland, <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">analytics_storage</code>,{' '}
                <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">ad_storage</code>,{' '}
                <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">ad_user_data</code>, and{' '}
                <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">ad_personalization</code>{' '}
                default to <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">&apos;denied&apos;</code>{' '}
                until you opt in via our equal-weight Accept / Decline banner (Escape declines). When denied, no
                measurement cookies (such as <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">_ga</code>)
                are set, though Advanced Consent Mode <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">gtag.js</code>{' '}
                may send cookieless, non-identifying consent-state pings; zero invoice contents are ever sent.
              </li>
            </ul>
          </Section>

          <Section id="rights-retention" title="6. GDPR rights matrix, retention &amp; international transfers">
            <p>
              <strong>EU / UK international transfers &amp; SCCs:</strong> Free Invoice is an independent solo web SaaS
              operated from <strong>India</strong>, and our sub-processors operate cloud infrastructure across regions
              including the United States and European Union. Cross-border transfers outside the EEA, UK, or Switzerland
              rely on applicable transfer mechanisms provided by our sub-processors, including EU Standard Contractual
              Clauses (SCCs) and the UK International Data Transfer Addendum where applicable.
            </p>
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-700">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold whitespace-nowrap">GDPR Right</th>
                    <th className="py-2.5 px-3 font-semibold">How to exercise (self-serve &amp; support SLA)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700 align-top">
                  {GDPR_RIGHTS.map((item) => (
                    <tr key={item.right}>
                      <td className="py-2 px-3 font-semibold text-slate-900 whitespace-nowrap">{item.right}</td>
                      <td className="py-2 px-3">{item.action}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-700">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold">Data category</th>
                    <th className="py-2.5 px-3 font-semibold">Retention period</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700 align-top">
                  {RETENTION_SCHEDULE.map((row) => (
                    <tr key={row.category}>
                      <td className="py-2 px-3 font-semibold text-slate-900">{row.category}</td>
                      <td className="py-2 px-3">{row.period}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              <strong>Personal data breach notification:</strong> In the event of a confirmed personal data breach
              affecting your Cloud Workspace records, Free Invoice will notify affected Workspace Owners without undue
              delay (and no later than 72 hours after confirmation where feasible) with available details of scope,
              mitigation, and next steps.
            </p>
            <p>
              <strong>Vulnerability disclosure:</strong> See{' '}
              <a
                href="/.well-known/security.txt"
                className="font-mono text-xs text-emerald-700 font-semibold underline underline-offset-2"
              >
                /.well-known/security.txt
              </a>{' '}
              (RFC 9116) for security contact details (<code className="font-mono text-xs">en, de</code>).
            </p>
          </Section>

          <Section id="signed-dpa" title="7. Operator &amp; statutory / DPA inquiries">
            <p>
              <strong>Operator:</strong> Free Invoice (<strong>freeinvoice.live</strong>) is an independent solo web
              software service operated from <strong>India</strong>. We do not list a fake entity or placeholder street
              address. Formal legal, operator, statutory/Impressum, security, privacy, and countersigned DPA inquiries
              are answered directly via{' '}
              <a
                href={SIGNED_DPA_MAILTO}
                className="text-emerald-700 font-semibold underline underline-offset-2"
              >
                {SUPPORT_EMAIL}
              </a>{' '}
              within <strong>24–48 hours</strong>.
            </p>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-900">
                  Countersigned DPA &amp; Security Inquiries
                </p>
                <p className="text-sm font-semibold text-slate-900">
                  Free Invoice (freeinvoice.live) ·{' '}
                  <a
                    href={SIGNED_DPA_MAILTO}
                    className="text-emerald-800 underline underline-offset-2 hover:text-emerald-950"
                  >
                    {SUPPORT_EMAIL}
                  </a>
                </p>
                <p className="text-xs text-slate-600">
                  Include your legal entity name and workspace email to receive a countersigned copy within 1–2 business days.
                </p>
              </div>
              <a
                href={SIGNED_DPA_MAILTO}
                className="print:hidden inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold transition-colors shrink-0"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Request Signed DPA</span>
              </a>
            </div>
            <p className="text-xs text-slate-500">
              Related policies:{' '}
              <Link href="/privacy" className="text-slate-700 font-medium underline underline-offset-2 hover:text-slate-900">
                Privacy Policy
              </Link>
              {' · '}
              <Link href="/terms" className="text-slate-700 font-medium underline underline-offset-2 hover:text-slate-900">
                Terms of Service
              </Link>
              {' · '}
              <Link href="/refund-policy" className="text-slate-700 font-medium underline underline-offset-2 hover:text-slate-900">
                Refund Policy
              </Link>
            </p>
          </Section>
        </article>
      </main>

      <SiteFooter />
    </div>
  );
}
