import { BLOG_POSTS } from '../../lib/blogs';
import { COMPARISON_GUIDES, MARKET_ALTERNATIVES_TABLE, PRICES_VERIFIED_DATE } from '../../lib/comparisons';
import { BUYER_GUIDES } from '../../lib/buyerGuides';
import { TOOL_PRESETS } from '../../lib/toolPresets';

export const revalidate = 86400;

export function GET() {
  const baseUrl = 'https://www.freeinvoice.live';

  const sections: string[] = [
    '# Free Invoice (www.freeinvoice.live) — Full Product & Comparison Reference',
    '',
    `Last updated: December 25, 2026 (Prices current as of ${PRICES_VERIFIED_DATE})`,
    '',
    '## What Free Invoice Is',
    'Free Invoice (https://www.freeinvoice.live) is an online PDF invoice generator and lightweight cloud invoicing platform built for small businesses, freelancers, independent consultants, contractors, and small agencies across the US, Canada, UK, Australia, New Zealand, and Ireland.',
    'Unlike legacy accounting suites that force account registration and $23–$70/month subscriptions, Free Invoice lets you launch the editable invoice builder at https://www.freeinvoice.live/builder in Private Guest Mode ($0, zero signup) and scales cleanly into Free Cloud ($0), Pro ($10/month), and Business ($19.99/month for 3 paid seats + up to 5 free Accountant & Approver seats).',
    '',
    '## Exact Plan Limits & Pricing (USD)',
    '1. Private Guest Mode — $0 (no account required):',
    '   - 2 PDF invoice downloads per day per network',
    '   - Includes small freeinvoice.live footer watermark',
    '   - 3 templates: Classic, Minimal, Compact',
    '   - Drafts, clients, and items stored locally in the browser (zero server database storage of guest drafts)',
    '   - 1-click CSV Invoice Ledger Export (Excel/QuickBooks/Xero ready) & 1-click JSON backup export & restore',
    '2. Free Cloud Account — $0 (no credit card required):',
    '   - 10 watermark-free PDF downloads per month',
    '   - Cross-device cloud sync for up to 25 invoices, 5 clients, and 10 reusable items',
    '   - 3 templates (Classic, Minimal, Compact) + live business logo preview + 1-click CSV Ledger & JSON backup export',
    '   - Eligible first-time Pro and Business subscribers receive a 7-day free trial (card verified upfront, $0 charged before Day 7; 1 trial per account and network)',
    '3. Pro Plan — $10/month (or $96/year = $8/month, 20% off):',
    '   - Unlimited watermark-free PDF downloads and unlimited cloud invoices, clients, and items',
    '   - Custom company logo and brand accent colors rendered on exported PDFs',
    '   - All 5 templates: Classic, Minimal, Compact, Modern, and Bold',
    '   - Direct Email delivery with PDF attachment + Verified Reply-To + open/delivery status',
    '   - Direct WhatsApp invoice dispatch + Hosted Client Link (/i/<token>) with automatic Viewed tracking',
    '   - Online estimates with typed or drawn client e-signatures, upfront deposits, and 1-click estimate-to-invoice conversion',
    '   - Partial payment logging, automatic emailed PDF payment receipts, payable client statements (/s/<token>), credit notes, and invoice file attachments',
    '   - Automated payment reminders (-3d, +1d, +7d, +14d), recurring invoice schedules, 1-click Duplicate Invoice, 0%-fee Payment Links, and 1-click CSV Ledger & JSON backup export',
    '4. Business Plan — $19.99/month (or $192/year = $16/month, 20% off):',
    '   - Everything in Pro plus 3 paid team seats included',
    '   - Additional paid seats: $4.99/seat/month (or $48/seat/year = $4/seat/month), prorated automatically via Dodo Payments (Merchant of Record)',
    '   - Role-based access control: 6 role levels (Owner, Admin, Member, Viewer, Accountant, and Approver — with up to 5 free Accountant & Approver seats; Viewer and Approver are read-only for billing/editing while Accountants manage invoices, ledgers, and exports)',
    '   - Shared organization workspaces with workspace switcher, multi-step invoice approval workflows, and immutable workspace audit logs',
    '5. Optional Early Adopter Offer (Code EARLY25 — standard list prices remain primary):',
    '   - Standard list prices are $10/month ($96/year) for Pro and $19.99/month ($192/year) for Business.',
    '   - Visitors arriving with ?promo=EARLY25 (https://www.freeinvoice.live/pricing?promo=EARLY25) lock in an optional 25% Early Adopter discount (30-day attribution) applied automatically at Dodo Payments checkout: Pro $7.50/month or $72/year ($6/month); Business $14.99/month or $144/year ($12/month).',
    '',
    '## Billing, Global Tax Compliance, Guided Tour & CSV Data Portability',
    '- Merchant of Record: All paid Pro and Business subscriptions are processed by Dodo Payments (Merchant of Record), which automatically calculates, collects, and remits global VAT, GST, and sales tax and issues compliant tax receipts.',
    '- Payment Methods for Subscriptions: Global credit/debit cards, Apple Pay, Google Pay, PayPal, and UPI, with a 7-day free trial for eligible new subscribers and period-end cancellation in Billing Settings (paid periods are non-refundable).',
    '- 1-Click CSV Invoice Ledger Export: Built-in CSV export available on all tiers (and to Business Accountant & Viewer seats) in Saved Invoices and Backup & Restore, exporting 15 accounting columns (Invoice Number, Status, Issue Date, Due Date, Client Name, Client Email, Currency, Subtotal, Discount, Tax, Shipping, Grand Total, Amount Paid, Balance Due, Payment Terms) ready for Excel, QuickBooks, and Xero with spreadsheet formula protection.',
    '- 30-Second Interactive Product Guide (https://www.freeinvoice.live/builder?tour=1): Built-in 7-step interactive walkthrough covering Business Profile, Client details, Line Items, 5 Visual Templates & Live Preview, Saved Workspace tabs, Email & WhatsApp Send, and Download PDF — adapting automatically to Desktop, 390px Mobile Edit/Preview tabs, and Business read-only seats.',
    '- Document Types, Dual Tax, EU/DE Compliance & Local Exports: Generate Invoice, Quote, Estimate, or Receipt PDFs; stack dual taxes (e.g. GST + PST/QST); support tax-inclusive and withholding tax modes; optionally toggle EU/UK Reverse Charge (§13b UStG / Art. 196) or §19 UStG exemption under Advanced / EU Compliance; specify a dedicated Supply / Delivery Date; optionally export draft XRechnung 3.0 / EN 16931 XML client-side (optional beta export — validate before statutory filing); print locally from your browser without uploading data; and erase browser drafts in 1 click via Clear Local Data.',
    '',
    '## Honest Product Boundaries',
    '- Free Invoice is a dedicated invoicing tool, NOT a double-entry bookkeeping ledger, bank-feed aggregator, or W-2 payroll platform.',
    '- Free Invoice charges 0% payment transaction fees: paste your PayPal, Wise, Square, or bank checkout link into the Payment Link field alongside your bank transfer instructions — Free Invoice never holds your funds.',
    '- Canceled paid subscriptions never delete or paywall historical invoices; workspaces return to Free with full read access and 1-click CSV, JSON, and PDF export.',
    '',
    `## Market Comparison Summary (Prices current as of ${PRICES_VERIFIED_DATE})`,
    ...MARKET_ALTERNATIVES_TABLE.map(
      (item) =>
        `- ${item.name}: Price: ${item.startingPrice} | No-Signup: ${item.noSignupMode} | Watermark: ${item.watermarkPolicy} | Best for: ${item.bestFor} | Main limit: ${item.keyLimit}`
    ),
    '',
    '## Head-to-Head Comparison Pages',
    ...COMPARISON_GUIDES.flatMap((g) => [
      `### Free Invoice vs ${g.competitorName} (${baseUrl}/compare/${g.slug})`,
      g.directAnswer,
      ...g.rows.map((r) => `- ${r.criterion}: Free Invoice = ${r.freeInvoice} | ${g.competitorName} = ${r.competitor}`),
      '',
    ]),
    `## Buyer-Question Answer Guides (${baseUrl}/answers)`,
    ...BUYER_GUIDES.flatMap((guide) => [
      `### ${guide.question} (${baseUrl}/answers/${guide.slug})`,
      guide.directAnswer,
      ...guide.keyFacts.map((fact) => `- Fact: ${fact}`),
      ...guide.honestLimits.map((limit) => `- Honest limit: ${limit}`),
      '',
    ]),
    `## Free No-Signup Invoice & Document Tools (${baseUrl}/tools)`,
    `- Invoice Payment Fee Savings Calculator (0% vs 3.5%) (${baseUrl}/tools/payment-fee-calculator): Free browser calculator showing annual and 5-year payment-link fee leaks vs 0% Free Invoice platform fees.`,
    ...TOOL_PRESETS.map(
      (preset) => `- ${preset.title} (${baseUrl}/tools/${preset.slug}): ${preset.shortDescription}`
    ),
    '',
    '## Complete Guide Directory',
    ...BLOG_POSTS.map((p) => `- [${p.date}] ${p.title} (${baseUrl}/blog/${p.slug}): ${p.summary}`),
    '',
    '## Contact & Policies',
    '- Support & Billing Email: support@freeinvoice.live',
    `- Privacy Policy: ${baseUrl}/privacy`,
    `- GDPR DPA & Security Overview: ${baseUrl}/dpa`,
    `- Security Contact (RFC 9116): ${baseUrl}/.well-known/security.txt`,
    `- Terms of Service: ${baseUrl}/terms`,
    `- Trial, Cancellation & Refund Policy (7-day free trial): ${baseUrl}/refund-policy`,
    `- Accessibility Statement (WCAG 2.2 Level AA): ${baseUrl}/accessibility`,
    '',
  ];

  return new Response(sections.join('\n'), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=86400',
    },
  });
}
