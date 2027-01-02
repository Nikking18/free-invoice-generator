import Link from 'next/link';
import { ArrowRight, CheckCircle2, Lock, Mail, Users } from 'lucide-react';

export const HOME_FAQS = [
  {
    q: 'Is EgretBill really free without creating an account?',
    a: 'Yes. Private Guest Mode requires zero registration and zero credit card. You can build and download up to 2 PDF invoices per day per network (with a small egretbill.com footer watermark) while all drafts stay saved locally in your browser.',
  },
  {
    q: 'How do I remove the watermark from my PDF invoices?',
    a: 'Create a $0 Free Cloud Account (no credit card required) to unlock 10 watermark-free PDF downloads per month plus cloud sync for up to 25 invoices, 5 clients, and 10 reusable items. Need unlimited volume and custom logo exports? Upgrade to Pro ($15/month or $144/year).',
  },
  {
    q: 'Can I send invoices directly to clients by Email or WhatsApp?',
    a: 'Yes. On the Pro ($15/month or $12/month yearly) and Business ($35/month or $28/month yearly) plans, you can email invoices with the PDF attached from your verified Reply-To address or dispatch a pre-filled WhatsApp message linking to a Hosted Client Invoice page with automatic Viewed tracking.',
  },
  {
    q: 'Is my financial data stored on your servers?',
    a: 'In Private Guest Mode, your drafts, clients, and business settings never leave your browser storage — the PDF engine renders your download and discards it immediately. When you sign into a Cloud Workspace, data is isolated per organization in Postgres and exportable via 1-click CSV ledger or JSON backup anytime.',
  },
  {
    q: 'How much does team invoicing cost for agencies and accountants?',
    a: 'The Business plan costs $35/month (or $336/year) and includes 3 paid seats right away plus up to 5 free Accountant & Approver seats, with extra paid seats at $7/seat/month ($5/seat/month billed yearly). It includes 6 roles: Owner, Admin, Member, Viewer, Accountant, and Approver.',
  },
  {
    q: 'Why use EgretBill instead of a Google Docs, Google Sheets, or Excel invoice template?',
    a: 'Unlike manual Docs or spreadsheet templates where formulas and page breaks easily snap, EgretBill automatically calculates line items, discounts, and GST/VAT/Sales Tax across 18 currencies, lets you add a 0%-fee Payment Link (PayPal, Wise, Square, or bank transfer), outputs a print-ready PDF in 60 seconds, and exports a 1-click 20-column CSV spreadsheet for Excel, Google Sheets, QuickBooks, or Xero.',
  },
  {
    q: 'How do EgretBill Autopilot and 2026 IRS / CRA tax prep work?',
    a: 'EgretBill Autopilot runs in Co-Pilot mode by default: forward client emails or paste rough job notes into instant invoice drafts with Zero Data Retention AI (never trains on your invoices), hold autonomous sends for a 10-minute Cancel-Before-Send window, and auto-pause reminders immediately whenever a client replies. Log off-platform Interac e-Transfer, Zelle, or Check payments in one tap, and track the 2026 US IRS $2,000 1099-NEC threshold and Canada CRA $30,000 CAD single-quarter and rolling 4-quarter GST/HST small-supplier cliff in the Tax Prep Center.',
  },
];

export function HomeSeoOverview({
  headingLevel = 'h1',
}: {
  headingLevel?: 'h1' | 'h2';
} = {}) {
  const HeadingTag = headingLevel;
  return (
    <section
      aria-label="About EgretBill"
      className="no-print border-t border-slate-200 bg-slate-50/70 text-slate-800"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 space-y-12">
        {/* Summary + 4-Tier Plain-Text Overview */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-5 space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
              EgretBill · www.egretbill.com
            </p>
            <HeadingTag className="text-2xl font-bold text-slate-950 tracking-tight leading-snug">
              EgretBill — Online Invoice Generator &amp; PDF Maker for Small Businesses and Freelancers
            </HeadingTag>
            <p className="text-sm text-slate-600 leading-relaxed">
              Build and download a PDF invoice in under a minute — no account needed and 0% platform
              fees on Payment Links &amp; bank transfers (no platform markup). Start free in Guest
              Mode (2 PDFs/day) or create a $0 account for 10 watermark-free PDFs a month and
              1-click CSV exports.
            </p>
            <div className="flex flex-wrap gap-x-3 gap-y-1 pt-1 text-xs font-semibold">
              <Link
                href="/pricing"
                className="inline-flex items-center gap-1.5 min-h-[28px] text-emerald-800 hover:text-emerald-950 underline underline-offset-4"
              >
                <span>Compare all 4 plans</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
              <Link
                href="/builder?tour=1"
                className="inline-flex items-center gap-1.5 min-h-[28px] text-emerald-800 hover:text-emerald-950 underline underline-offset-4"
              >
                <span>30-second interactive guide</span>
              </Link>
              <Link
                href="/alternatives"
                className="inline-flex items-center gap-1.5 min-h-[28px] text-slate-700 hover:text-slate-950 underline underline-offset-4"
              >
                <span>Compare vs Wave, Square, Xero, PayPal, QuickBooks &amp; more</span>
              </Link>
              <Link
                href="/answers"
                className="inline-flex items-center gap-1.5 min-h-[28px] text-slate-700 hover:text-slate-950 underline underline-offset-4"
              >
                <span>Buyer Answers &amp; FAQs</span>
              </Link>
            </div>
          </div>

          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <h2 className="sr-only">Plans &amp; Capabilities Overview</h2>
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-slate-950 text-sm">Private Guest Mode</h3>
                <span className="font-bold text-emerald-700">$0 · No Signup</span>
              </div>
              <p className="text-slate-600 leading-relaxed">
                2 PDF downloads per day per network (small footer watermark), 3 templates (Classic,
                Minimal, Compact), and 18 ISO currency options in clean English formatting. Drafts
                stay private in your browser.
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-slate-950 text-sm">Free Cloud Account</h3>
                <span className="font-bold text-emerald-700">$0 · No Card</span>
              </div>
              <p className="text-slate-600 leading-relaxed">
                10 watermark-free PDFs per month, cross-device cloud sync up to 25 invoices, 5
                clients, and 10 reusable items, live logo preview, and 1-click CSV &amp; JSON
                exports.
              </p>
            </div>

            <div className="bg-white border border-emerald-200 rounded-xl p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-slate-950 text-sm">Pro Plan</h3>
                <span className="font-bold text-emerald-800">$15/mo ($12/mo yearly)</span>
              </div>
              <p className="text-slate-600 leading-relaxed">
                Unlimited clean PDFs, custom logo &amp; brand colors, all 5 templates, e-signed
                estimates, deposits, recurring schedules, automated reminders, payable client
                statements, auto-receipts, credit notes, file attachments, 0%-fee Payment Links (no
                platform markup),
                and direct Email &amp; WhatsApp send.
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-bold text-slate-950 text-sm">Business Plan</h3>
                <span className="font-bold text-slate-900">$35/mo ($28/mo yearly · 3 seats)</span>
              </div>
              <p className="text-slate-600 leading-relaxed">
                Everything in Pro plus 3 paid team seats included ($336/year billed annually), extra
                paid seats at $7/seat/mo, up to 5 free Accountant &amp; Approver seats across 6
                roles (Owner, Admin, Member, Viewer, Accountant, and Approver), approval workflows,
                and workspace audit logs.
              </p>
            </div>
          </div>
        </div>

        {/* Key Advantages Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div className="flex items-start gap-3 bg-white border border-slate-200 rounded-xl p-4">
            <Lock className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-bold text-slate-900">Zero Lock-In &amp; 0% Platform Fee</h3>
              <p className="text-slate-600 mt-0.5 leading-relaxed">
                Paste your PayPal, Wise, Square, or bank checkout link in the Payment Link field
                (0% EgretBill fee on Payment Links &amp; bank transfers, no platform markup) and
                export a 1-click 20-column CSV spreadsheet (Excel, QuickBooks, or Xero ready) or
                JSON backup anytime.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3 bg-white border border-slate-200 rounded-xl p-4">
            <Mail className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-bold text-slate-900">Email + WhatsApp Delivery</h3>
              <p className="text-slate-600 mt-0.5 leading-relaxed">
                Send PDF invoices straight from your verified Reply-To address or WhatsApp and see
                when clients open them.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3 bg-white border border-slate-200 rounded-xl p-4">
            <Users className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-bold text-slate-900">Built for Small Businesses &amp; Teams</h3>
              <p className="text-slate-600 mt-0.5 leading-relaxed">
                Built for small businesses across the US, Canada, UK, Australia, New Zealand, and
                Ireland with 18 ISO currencies, split dual taxes (GST + QST/PST), automated
                reminders, recurring invoices, and local browser PDF printing. Code EARLY25 takes
                25% off Pro ($11.25/mo) or Business ($26.25/mo).
              </p>
            </div>
          </div>
        </div>

        {/* Visible FAQs matching Homepage FAQPage JSON-LD */}
        <div className="space-y-4">
          <h2 className="text-lg font-bold text-slate-950 tracking-tight">
            Frequently Asked Questions
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {HOME_FAQS.map((item) => (
              <div
                key={item.q}
                className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5"
              >
                <h3 className="text-sm font-bold text-slate-900 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <span>{item.q}</span>
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed pl-6">{item.a}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Popular Comparisons & Guides */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200 text-xs">
          <span className="font-semibold text-slate-700 mr-1">Popular resources:</span>
          <Link
            href="/alternatives"
            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-emerald-300 text-slate-700 font-medium"
          >
            Best Invoice Alternatives (2026)
          </Link>
          <Link
            href="/answers"
            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-emerald-300 text-slate-700 font-medium"
          >
            Buyer Answers &amp; FAQs
          </Link>
          <Link
            href="/compare/invoice2go-alternative"
            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-emerald-300 text-slate-700 font-medium"
          >
            EgretBill vs Invoice2go
          </Link>
          <Link
            href="/compare/bill-com-alternative"
            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-emerald-300 text-slate-700 font-medium"
          >
            EgretBill vs BILL
          </Link>
          <Link
            href="/compare/wave-alternative"
            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-emerald-300 text-slate-700 font-medium"
          >
            EgretBill vs Wave
          </Link>
          <Link
            href="/compare/invoice-simple-alternative"
            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-emerald-300 text-slate-700 font-medium"
          >
            EgretBill vs Invoice Simple
          </Link>
          <Link
            href="/compare/zoho-invoice-alternative"
            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-emerald-300 text-slate-700 font-medium"
          >
            EgretBill vs Zoho Invoice
          </Link>
          <Link
            href="/compare/freshbooks-alternative"
            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-emerald-300 text-slate-700 font-medium"
          >
            EgretBill vs FreshBooks
          </Link>
          <Link
            href="/compare/paypal-invoicing-alternative"
            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-emerald-300 text-slate-700 font-medium"
          >
            EgretBill vs PayPal Invoicing
          </Link>
          <Link
            href="/compare/quickbooks-invoicing-alternative"
            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-emerald-300 text-slate-700 font-medium"
          >
            EgretBill vs QuickBooks Online
          </Link>
          <Link
            href="/compare/square-invoices-alternative"
            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-emerald-300 text-slate-700 font-medium"
          >
            EgretBill vs Square Invoices
          </Link>
          <Link
            href="/compare/xero-invoicing-alternative"
            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-emerald-300 text-slate-700 font-medium"
          >
            EgretBill vs Xero
          </Link>
          <Link
            href="/answers/export-invoices-csv-for-accountant"
            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-emerald-300 text-slate-700 font-medium"
          >
            Export Invoices to CSV
          </Link>
          <Link
            href="/answers/invoice-generator-global-tax-vat-gst"
            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-emerald-300 text-slate-700 font-medium"
          >
            Global VAT &amp; GST Invoices
          </Link>
          <Link
            href="/answers/quebec-gst-qst-invoice-generator"
            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-emerald-300 text-slate-700 font-medium"
          >
            Quebec GST + QST Invoices
          </Link>
          <Link
            href="/answers/freelance-invoice-template-pdf-no-signup"
            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-emerald-300 text-slate-700 font-medium"
          >
            Freelance PDF Templates (No Signup)
          </Link>
          <Link
            href="/answers/whatsapp-invoice-generator-small-business"
            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-emerald-300 text-slate-700 font-medium"
          >
            WhatsApp Small-Business Invoicing
          </Link>
          <Link
            href="/answers/small-business-invoice-generator-free-guide"
            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-emerald-300 text-slate-700 font-medium"
          >
            Small Business Invoicing Guide
          </Link>
          <Link
            href="/blog"
            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-emerald-300 text-slate-700 font-medium"
          >
            Invoicing &amp; Tax Guides
          </Link>
        </div>
      </div>
    </section>
  );
}
