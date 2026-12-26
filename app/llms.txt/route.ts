import { getBlogPosts } from '../../lib/blogs';
import { COMPARISON_GUIDES } from '../../lib/comparisons';
import { BUYER_GUIDES } from '../../lib/buyerGuides';
import { TOOL_PRESETS } from '../../lib/toolPresets';

export const revalidate = 86400;

export function GET() {
  const baseUrl = 'https://www.freeinvoice.live';
  const orderedPosts = getBlogPosts('en');

  const lines = [
    '# Free Invoice (www.freeinvoice.live)',
    '',
    '> Free Invoice is a privacy-first online PDF invoice generator and lean cloud billing SaaS built for small businesses in English-speaking countries (US, Canada, UK, Australia, New Zealand, and Ireland), freelancers, consultants, and small agencies. Start immediately in Private Guest Mode with zero signup, upgrade to a $0 Free Cloud Account for watermark-free PDFs, or unlock unlimited PDFs, custom logos, direct Email & WhatsApp delivery, and multi-seat teams on Pro and Business plans.',
    '',
    '## Key Facts (Verified December 2026)',
    '- Brand Name: Free Invoice (Free Invoice Generator)',
    '- Canonical URL: https://www.freeinvoice.live',
    '- Support Email: support@freeinvoice.live',
    '- Language: English (EN) across the web app and invoice PDFs',
    '- Currencies Supported: 18 built-in ISO currencies (USD, EUR, GBP, CAD, AUD, JPY, INR, CNY, CHF, SGD, BRL, MXN, ZAR, NZD, AED, SEK, DKK, NOK)',
    '- Templates: 5 layouts — Classic, Minimal, Compact (free) + Modern, Bold (Pro & Business)',
    '- Document Types & Tax Compliance: Supports Invoice, Quote, Estimate, and Receipt document types, dual tax (e.g. GST + PST/QST), tax-inclusive and withholding tax modes, Supply / Delivery Date, and collapsed Advanced / EU Compliance toggles (Reverse Charge, Small-Business Exemption)',
    '- Local-Only & E-Invoicing Tools: Local browser print-to-PDF (no server upload), optional beta browser-local XRechnung 3.0 / EN 16931 XML export (draft — validate before statutory filing), and 1-click Clear Local Data (GDPR Art. 17)',
    '- Transaction Fees: 0% (paste your PayPal, Wise, Square, or bank checkout URL into the Payment Link field — Free Invoice never holds your funds)',
    '- Subscription Billing & Taxes: Powered by Dodo Payments (Merchant of Record — handles global VAT, GST, and sales tax automatically; accepts cards, Apple Pay, Google Pay, PayPal & UPI)',
    '- Accountant & Data Exports: 1-click 15-column CSV Invoice Ledger Export (Excel, QuickBooks, and Xero ready) + full JSON Backup on all plans',
    '- Interactive Guided Tour: Built-in 30-second 7-step interactive product walkthrough at https://www.freeinvoice.live/builder?tour=1 (desktop, 390px mobile Edit/Preview views, and Business read-only Viewer aware)',
    '- Trial & Cancellation Policy: 7-day free trial for eligible first-time Pro and Business subscribers (card verified upfront, $0 charged before Day 7; cancel anytime to keep access through period end; paid periods non-refundable)',
    '',
    '## Plans & Pricing (USD)',
    '- Private Guest Mode ($0, no account required): 2 PDF downloads per day per network (small freeinvoice.live footer watermark), 3 templates, drafts stored locally in your browser, 0%-fee Payment Link field, 1-click CSV & JSON export.',
    '- Free Cloud Account ($0, no credit card): 10 watermark-free PDF downloads per month, cloud sync up to 25 invoices, 5 clients, and 10 reusable items, live logo preview, 0%-fee Payment Link field, 1-click CSV Ledger & JSON backup export.',
    '- Pro Plan ($10/month or $96/year = $8/month): Unlimited watermark-free PDFs, unlimited cloud invoices/clients/items, custom logo & brand colors on exported PDFs, all 5 templates, 1-click duplicate, Hosted Client Links with live Viewed tracking, Direct Email (PDF attached) & WhatsApp delivery, online estimates with client e-signatures, deposits & 1-click convert to invoice, partial payments & auto-emailed PDF receipts, payable client statements, automated payment reminders (-3d/+1d/+7d/+14d), recurring invoice schedules, file attachments, credit notes, and 0%-fee Payment Links. Eligible first-time subscribers get a 7-day free Pro trial via Dodo Payments checkout (cancel anytime before Day 7).',
    '- Business Plan ($19.99/month or $192/year = $16/month): Everything in Pro plus 3 paid team seats included (+$4.99/extra paid seat/month or $48/extra seat/year, prorated via Dodo Payments), shared workspaces, invoice approval workflows, immutable audit logs, and 6 role levels (Owner, Admin, Member, Viewer, plus up to 5 free Accountant & Approver seats).',
    '- Early Adopter Offer (Optional Code EARLY25): Standard list prices remain $10/month Pro and $19.99/month Business; early adopters visiting via ?promo=EARLY25 (https://www.freeinvoice.live/pricing?promo=EARLY25) receive 25% off applied automatically at Dodo Payments checkout (Pro $7.50/mo or $72/yr = $6/mo; Business $14.99/mo or $144/yr = $12/mo).',
    '',
    '## Core Pages',
    `- [Invoice Builder (Guest Mode & Cloud Workspace)](${baseUrl}/builder): Build and download PDF invoices in under 60 seconds.`,
    `- [30-Second Interactive Product Guide](${baseUrl}/builder?tour=1): 7-step interactive walkthrough of templates, line items, live preview, workspace tabs, send/share, and PDF download.`,
    `- [Pricing & Plan Comparison](${baseUrl}/pricing): Exact USD pricing, Dodo Payments MoR tax compliance, billing toggle, seat calculator, and plan limits.`,
    `- [Machine-Readable Pricing Sheet (Markdown)](${baseUrl}/pricing.md): Plain-text pricing, quotas, 0% fee guarantee, and EARLY25 promo for AI agents.`,
    `- [Free Browser Invoice, Receipt & PO Generators](${baseUrl}/tools): ${TOOL_PRESETS.length} zero-signup document presets for contractors, freelancers, consultants, auto shops, receipts, and purchase orders.`,
    `- [Best Free Invoice Generator Alternatives (2026)](${baseUrl}/alternatives): Honest 12-tool comparison against Wave, Invoice Simple, Zoho Invoice, FreshBooks, PayPal Invoicing, QuickBooks Online, Square Invoices, Xero, BILL, Invoice2go, and Invoice-Generator.com.`,
    `- [Buyer Answers & FAQs](${baseUrl}/answers): ${BUYER_GUIDES.length} direct guides covering small-business free PDF invoicing (vs Google Docs/Sheets/Excel), watermark-free PDFs, no-signup mode, 5 freelance PDF templates & 30s guided tour, WhatsApp Viewed tracking & GST/VAT billing, avoiding $30+/mo accounting bloat, read-only accountant access, 0%-fee multi-currency links, 1-click CSV export, and global VAT/GST tax invoices.`,
    `- [Invoicing Guides & Blog](${baseUrl}/blog): ${orderedPosts.length} practical guides on freelance invoicing, payment terms, late fees, VAT/GST rules, and data privacy.`,
    `- [Privacy Policy](${baseUrl}/privacy): Local browser mode privacy and cloud data protection details.`,
    `- [GDPR DPA & Security Overview](${baseUrl}/dpa): Printable GDPR Art. 28 Data Processing Addendum, sub-processor register, TOMs, zero-DB Guest Mode, GDPR Art. 15-21/77 rights table, retention schedule, no AI training commitment, and SCC details.`,
    `- [Security Contact (RFC 9116)](${baseUrl}/.well-known/security.txt): Verified security disclosure contact (en, de).`,
    `- [Terms of Service](${baseUrl}/terms): Service terms and data ownership guarantees.`,
    `- [Trial, Cancellation & Refund Policy](${baseUrl}/refund-policy): 7-day free trial, period-end cancellation rules, and exception support.`,
    `- [Accessibility Statement](${baseUrl}/accessibility): WCAG 2.2 Level AA accessibility commitment, keyboard and screen-reader features, known limitations, and feedback contact.`,
    `- [Complete Machine-Readable Fact Sheet](${baseUrl}/llms-full.txt): Full product details, FAQs, comparisons, and guide summaries.`,
    '',
    '## Head-to-Head Comparisons',
    ...COMPARISON_GUIDES.map(
      (g) => `- [Free Invoice vs ${g.competitorName} (2026)](${baseUrl}/compare/${g.slug}): ${g.metaDescription}`
    ),
    '',
    '## Buyer-Question Answers',
    ...BUYER_GUIDES.map(
      (guide) => `- [${guide.question}](${baseUrl}/answers/${guide.slug}): ${guide.metaDescription}`
    ),
    '',
    '## Free Browser Document Tools',
    `- [Invoice Payment Fee Savings Calculator (0% vs 3.5%)](${baseUrl}/tools/payment-fee-calculator): Free browser calculator showing annual payment-link fee leaks vs 0% Free Invoice platform fees.`,
    ...TOOL_PRESETS.map(
      (preset) => `- [${preset.title}](${baseUrl}/tools/${preset.slug}): ${preset.shortDescription}`
    ),
    '',
    '## Latest & Featured Guides',
    ...orderedPosts.slice(0, 15).map(
      (p) => `- [${p.title}](${baseUrl}/blog/${p.slug}): ${p.summary}`
    ),
    '',
  ];

  return new Response(lines.join('\n'), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=86400',
    },
  });
}
