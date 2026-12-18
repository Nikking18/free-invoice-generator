import { BLOG_POSTS } from '../../lib/blogs';
import { COMPARISON_GUIDES, MARKET_ALTERNATIVES_TABLE, PRICES_VERIFIED_DATE } from '../../lib/comparisons';
import { BUYER_GUIDES } from '../../lib/buyerGuides';

export const revalidate = 86400;

export function GET() {
  const baseUrl = 'https://www.freeinvoice.live';

  const sections: string[] = [
    '# Free Invoice (www.freeinvoice.live) — Full Product & Comparison Reference',
    '',
    `Last updated: December 18, 2026 (Competitor prices verified ${PRICES_VERIFIED_DATE})`,
    '',
    '## What Free Invoice Is',
    'Free Invoice (https://www.freeinvoice.live) is an online PDF invoice generator and lightweight cloud invoicing platform built for freelancers, independent consultants, contractors, and small agencies.',
    'Unlike legacy accounting suites that force account registration and $23–$70/month subscriptions, Free Invoice opens directly to an editable invoice builder in Private Guest Mode ($0, zero signup) and scales cleanly into Free Cloud ($0), Pro ($10/month), and Business ($19.99/month for 3 seats).',
    '',
    '## Exact Plan Limits & Pricing (USD)',
    '1. Private Guest Mode — $0 (no account required):',
    '   - 2 PDF invoice downloads per day per network',
    '   - Includes small freeinvoice.live footer watermark',
    '   - 3 templates: Classic, Minimal, Compact',
    '   - Drafts, clients, and items stored locally in the browser (zero server database storage of guest drafts)',
    '   - 1-click JSON backup export & restore',
    '2. Free Cloud Account — $0 (no credit card required):',
    '   - 10 watermark-free PDF downloads per month',
    '   - Cross-device cloud sync for up to 25 invoices, 5 clients, and 10 reusable items',
    '   - 3 templates (Classic, Minimal, Compact) + live business logo preview',
    '   - Returning browser users migrating local drafts receive a free 30-day Pro Trial (no card required)',
    '3. Pro Plan — $10/month (or $96/year = $8/month, 20% off):',
    '   - Unlimited watermark-free PDF downloads and unlimited cloud invoices, clients, and items',
    '   - Custom company logo and brand accent colors rendered on exported PDFs',
    '   - All 5 templates: Classic, Minimal, Compact, Modern, and Bold',
    '   - Direct Email delivery with PDF attachment + Verified Reply-To + open/delivery status',
    '   - Direct WhatsApp invoice dispatch + Hosted Client Link (/i/<token>) with automatic Viewed tracking',
    '   - 1-click Duplicate Invoice & overdue status tracking',
    '4. Business Plan — $19.99/month (or $192/year = $16/month, 20% off):',
    '   - Everything in Pro plus 3 team seats included',
    '   - Additional seats: $4.99/seat/month (or $48/seat/year = $4/seat/month), prorated automatically via Stripe',
    '   - Role-based access control: Owner, Admin (Manager), Member, and read-only Viewer (built for accountants)',
    '   - Shared organization workspaces with workspace switcher',
    '',
    '## Honest Product Boundaries',
    '- Free Invoice is a dedicated invoicing tool, NOT a double-entry bookkeeping ledger, bank-feed aggregator, or W-2 payroll platform.',
    '- Free Invoice charges 0% payment transaction fees: users paste their own Stripe Payment Link, PayPal link, Wise/IBAN wire details, or payment instructions.',
    '- Canceled paid subscriptions never delete or paywall historical invoices; workspaces return to Free with full read access and JSON/PDF export.',
    '',
    '## Market Comparison Summary (Verified December 2026)',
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
    '## Complete Guide Directory',
    ...BLOG_POSTS.map((p) => `- [${p.date}] ${p.title} (${baseUrl}/blog/${p.slug}): ${p.summary}`),
    '',
    '## Contact & Policies',
    '- Support & Billing Email: support@freeinvoice.live',
    `- Privacy Policy: ${baseUrl}/privacy`,
    `- Terms of Service: ${baseUrl}/terms`,
    `- Refund Policy (14-day money-back guarantee): ${baseUrl}/refund-policy`,
    '',
  ];

  return new Response(sections.join('\n'), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=86400',
    },
  });
}
