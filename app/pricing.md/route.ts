import { NextResponse } from 'next/server';

export const revalidate = 86400;

export function GET() {
  const markdown = `# Pricing — Free Invoice (www.freeinvoice.live)

> Last verified: December 25, 2026 · Currency: USD · Transaction fees charged by Free Invoice: 0%

Free Invoice is an English-first online PDF invoice generator and lean cloud billing SaaS for small businesses, contractors, and freelancers across the US, Canada, UK, Australia, New Zealand, and Ireland.

## Private Guest Mode
- Price: $0 forever (no account or signup required)
- PDF Downloads: 2 PDF downloads per day per network (includes subtle freeinvoice.live footer watermark)
- Storage: Local browser storage only (drafts never stored in cloud DB)
- Templates: 3 (Classic, Minimal, Compact)
- Currencies: 18 ISO currencies (USD, CAD, GBP, AUD, NZD, EUR, INR, JPY, CNY, CHF, SGD, BRL, MXN, ZAR, AED, SEK, DKK, NOK)
- Exports: 1-click 15-column CSV Ledger & full JSON backup
- Platform payment fees: 0% (paste your PayPal, Wise, Square, or bank checkout link in the Payment Link field — Free Invoice never holds your funds)

## Free Cloud Account
- Price: $0/month (no credit card required)
- PDF Downloads: 10 watermark-free PDFs per month
- Cloud Limits: Up to 25 saved invoices, 5 clients, 10 reusable items
- Branding: Live logo preview in editor
- Templates: 3 (Classic, Minimal, Compact)
- Exports: 1-click CSV Ledger & JSON backup
- Platform payment fees: 0%

## Pro
- Price: $10/month billed monthly | $96/year billed annually ($8/month — save 20%)
- Early Adopter Promo (optional code EARLY25): $7.50/month | $72/year ($6/month)
- Free Trial: 7-day free trial for eligible first-time subscribers (card verified upfront, $0 charged before Day 7)
- PDF Downloads: Unlimited watermark-free PDFs
- Cloud Limits: Unlimited invoices, clients, and reusable items
- Branding: Custom business logo and brand accent color on exported PDFs
- Templates: All 5 (Classic, Minimal, Compact, Modern, Bold)
- Delivery & Automation: Direct Email with PDF attachment, WhatsApp sharing, Hosted Client Links with live Viewed tracking, estimates & client e-signatures, deposits, partial payments, auto-emailed PDF receipts, automated reminders, recurring invoices, file attachments, credit notes, and payable client statements
- Platform payment fees: 0%

## Business
- Price: $19.99/month billed monthly | $192/year billed annually ($16/month — save 20%)
- Early Adopter Promo (optional code EARLY25): $14.99/month | $144/year ($12/month)
- Included Paid Seats: 3 paid team seats
- Extra Paid Seats: +$4.99/seat/month | +$48/seat/year ($4/seat/month), automatically prorated
- Free Collaboration Seats: Up to 5 free Accountant and Approver seats
- Roles (6 total): Owner, Admin, Member, Viewer, Accountant, Approver
- Governance: Multi-step invoice approval workflow, immutable workspace audit logs, soft-void protections
- Free Trial: 7-day free trial for eligible first-time subscribers
- Platform payment fees: 0%

## Billing, Taxes & Cancellation
- Merchant of Record: Dodo Payments (handles global VAT, GST, and sales tax receipts automatically; accepts cards, Apple Pay, Google Pay, PayPal, and UPI)
- Downgrade & Data Portability: Free Invoice never deletes user records upon cancellation; all invoices remain viewable and exportable via 1-click CSV and JSON forever
- Support: support@freeinvoice.live
- Human-readable Pricing Page: https://www.freeinvoice.live/pricing
`;

  return new NextResponse(markdown, {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=86400',
    },
  });
}
