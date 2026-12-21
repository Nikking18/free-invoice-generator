import type { Metadata } from 'next';
import Link from 'next/link';
import { Accessibility, ArrowLeft, Mail } from 'lucide-react';
import { SiteFooter } from '../../components/SiteFooter';

export const metadata: Metadata = {
  title: 'Accessibility Statement | Free Invoice Generator',
  description:
    'Free Invoice WCAG 2.2 Level AA accessibility commitment, keyboard and screen-reader features, known limitations, and support@freeinvoice.live feedback contact.',
  alternates: { canonical: 'https://www.freeinvoice.live/accessibility' },
};

const LAST_UPDATED = 'December 21, 2026';
const SUPPORT_EMAIL = 'support@freeinvoice.live';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2.5">
      <h2 className="text-base sm:text-lg font-bold text-slate-900">{title}</h2>
      <div className="space-y-2.5 text-sm text-slate-700 leading-relaxed">{children}</div>
    </section>
  );
}

export default function AccessibilityPage() {
  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-slate-900">
      <header className="bg-white/95 backdrop-blur-xs border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-800 hover:text-slate-950 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back to Invoice Generator</span>
          </Link>
          <div className="flex items-center gap-3 text-xs font-semibold text-slate-600">
            <Link href="/privacy" className="hover:text-slate-900 transition-colors">
              Privacy Policy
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
              <Accessibility className="w-3.5 h-3.5" aria-hidden="true" />
              <span>WCAG 2.2 Level AA</span>
            </div>
            <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-slate-900">
              Accessibility Statement
            </h1>
            <p className="text-xs font-mono text-slate-500">Last updated: {LAST_UPDATED}</p>
            <p className="text-sm text-slate-700 leading-relaxed">
              Free Invoice (<strong>freeinvoice.live</strong>) is committed to ensuring digital accessibility for
              people with disabilities, aligned with the <strong>Web Content Accessibility Guidelines (WCAG) 2.2
              Level AA</strong>, ADA Title III best practices, and EN 301 549 / European Accessibility Act principles.
            </p>
          </header>

          <Section title="1. Measures we take">
            <ul className="list-disc pl-5 space-y-1.5">
              <li>Semantic HTML landmarks, single primary H1 headings, and logical heading hierarchy across pages.</li>
              <li>A keyboard-accessible &quot;Skip to main content&quot; link and visible high-contrast emerald focus outlines on interactive controls.</li>
              <li>Minimum 24×24 CSS pixel touch targets for icon buttons and footer controls.</li>
              <li>Respect for <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">prefers-reduced-motion</code> preferences to reduce scrolling and animation motion.</li>
              <li>Descriptive labels and <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">aria-label</code> attributes on icon-only controls, plus <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded-xs">aria-hidden</code> on decorative icons.</li>
              <li>High-contrast typography using slate ink on light canvas backgrounds and responsive layouts tested across desktop and mobile viewports.</li>
            </ul>
          </Section>

          <Section title="2. Known limitations">
            <p>
              While we strive for full WCAG 2.2 Level AA conformance, some areas may present limitations:
            </p>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>
                <strong>User-supplied PDFs and logos:</strong> Users control their own uploaded logos, brand accent
                colors, and line-item descriptions, which can affect contrast inside exported invoices.
              </li>
              <li>
                <strong>Third-party widgets:</strong> Authentication flows (Clerk), bot verification (Cloudflare
                Turnstile), and subscription checkout (Dodo Payments) are rendered by third-party providers under
                their respective accessibility programs.
              </li>
              <li>
                <strong>Generated PDF documents:</strong> Exported PDFs are designed for crisp visual printing and
                sharing; CSV ledger and JSON exports are always available as structured, screen-reader-friendly
                alternatives.
              </li>
            </ul>
          </Section>

          <Section title="3. Feedback &amp; assistance">
            <p>
              If you encounter an accessibility barrier on freeinvoice.live or need an invoice workflow accommodation,
              please contact us directly. We acknowledge accessibility requests within <strong>1–2 business days</strong>{' '}
              and prioritize fixes for blocking issues.
            </p>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-900">
                  Accessibility Support Desk
                </p>
                <p className="text-sm font-semibold text-slate-900">
                  <a
                    href={`mailto:${SUPPORT_EMAIL}?subject=Accessibility%20Feedback`}
                    className="text-emerald-800 underline underline-offset-2 hover:text-emerald-950"
                  >
                    {SUPPORT_EMAIL}
                  </a>
                </p>
                <p className="text-xs text-slate-600">
                  Please include the page URL and assistive technology used (e.g., NVDA, VoiceOver, keyboard only).
                </p>
              </div>
              <a
                href={`mailto:${SUPPORT_EMAIL}?subject=Accessibility%20Feedback`}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold transition-colors shrink-0"
              >
                <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Report Issue</span>
              </a>
            </div>
          </Section>
        </article>
      </main>

      <SiteFooter />
    </div>
  );
}
