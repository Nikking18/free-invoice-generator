import { BLOG_POSTS } from '../../lib/blogs';
import { COMPARISON_GUIDES } from '../../lib/comparisons';
import { BUYER_GUIDES } from '../../lib/buyerGuides';

export const revalidate = 86400;

export function GET() {
  const baseUrl = 'https://www.freeinvoice.live';

  const lines = [
    '# Free Invoice (www.freeinvoice.live)',
    '',
    '> Free Invoice is a privacy-first online PDF invoice generator and lean cloud billing SaaS for freelancers, consultants, and small agencies. Start immediately in Private Guest Mode with zero signup, upgrade to a $0 Free Cloud Account for watermark-free PDFs, or unlock unlimited PDFs, custom logos, direct Email & WhatsApp delivery, and multi-seat teams on Pro and Business plans.',
    '',
    '## Key Facts (Verified December 2026)',
    '- Brand Name: Free Invoice (Free Invoice Generator)',
    '- Canonical URL: https://www.freeinvoice.live',
    '- Support Email: support@freeinvoice.live',
    '- Languages Supported: English (EN), Spanish (ES), French (FR), German (DE)',
    '- Currencies Supported: Multi-currency (USD, EUR, GBP, CAD, AUD, INR, JPY, and more)',
    '- Templates: 5 layouts — Classic, Minimal, Compact (free) + Modern, Bold (Pro & Business)',
    '- Transaction Fees: 0% (bring your own Stripe Payment Link, PayPal, Wise, IBAN, or wire instructions)',
    '- Refund Policy: 14-day money-back guarantee on first-time Pro and Business subscriptions',
    '',
    '## Plans & Pricing (USD)',
    '- Private Guest Mode ($0, no account required): 2 PDF downloads per day per network (small freeinvoice.live footer watermark), 3 templates, drafts stored locally in your browser.',
    '- Free Cloud Account ($0, no credit card): 10 watermark-free PDF downloads per month, cloud sync up to 25 invoices, 5 clients, and 10 reusable items, live logo preview, JSON backup export.',
    '- Pro Plan ($10/month or $96/year = $8/month): Unlimited watermark-free PDFs, unlimited cloud invoices/clients/items, custom logo & brand colors on exported PDFs, all 5 templates, 1-click duplicate, Hosted Client Links with live Viewed tracking, Direct Email (PDF attached) & WhatsApp delivery. Returning local-draft users get a 30-day free Pro Trial.',
    '- Business Plan ($19.99/month or $192/year = $16/month): Everything in Pro plus 3 team seats included (+$4.99/extra seat/month or $48/extra seat/year), shared workspaces, and 4 role levels (Owner, Admin, Member, and read-only Accountant Viewer).',
    '',
    '## Core Pages',
    `- [Invoice Builder (Guest Mode & Cloud Workspace)](${baseUrl}/): Build and download PDF invoices in under 60 seconds.`,
    `- [Pricing & Plan Comparison](${baseUrl}/pricing): Exact USD pricing, billing toggle, seat calculator, and plan limits.`,
    `- [Best Free Invoice Generator Alternatives (2026)](${baseUrl}/alternatives): Honest 6-tool comparison against Wave, Invoice Simple, Zoho Invoice, FreshBooks, and Invoice-Generator.com.`,
    `- [Buyer Answers & FAQs](${baseUrl}/answers): Direct answers on watermark-free PDFs, no-signup mode, WhatsApp Viewed tracking, avoiding $30+/mo accounting bloat, read-only accountant access, and 0%-fee multi-currency links.`,
    `- [Invoicing Guides & Blog](${baseUrl}/blog): ${BLOG_POSTS.length} practical guides on freelance invoicing, payment terms, late fees, VAT, and data privacy.`,
    `- [Privacy Policy](${baseUrl}/privacy): Local browser mode privacy and cloud data protection details.`,
    `- [Terms of Service](${baseUrl}/terms): Service terms and data ownership guarantees.`,
    `- [Refund Policy](${baseUrl}/refund-policy): 14-day money-back guarantee and cancellation rules.`,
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
    '## Featured Guides',
    ...BLOG_POSTS.slice(0, 10).map(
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
