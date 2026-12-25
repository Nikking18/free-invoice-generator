export interface PricingFaqItem {
  q: string;
  /** Plain-text answer used in FAQPage JSON-LD (exact 1-to-1 parity with visible copy). */
  a: string;
  /** Optional policy link phrase inside `a` that PricingPageClient turns into an inline Link. */
  linkText?: string;
  linkHref?: string;
}

export const PRICING_FAQS: readonly PricingFaqItem[] = [
  {
    q: 'Can I keep using FreeInvoice without creating an account?',
    a: 'Yes. Private Guest Mode requires zero sign-up. You can create and download up to 2 watermarked PDFs per day with drafts saved locally in your browser.',
  },
  {
    q: 'What happens to my data if I cancel or downgrade?',
    a: 'We never delete your invoices, clients, or items. When a paid plan ends, your workspace returns to Free, all existing records remain viewable and exportable as a 1-click CSV Ledger or JSON backup, and you can upgrade again anytime.',
  },
  {
    q: 'What payment methods and tax receipts are supported?',
    a: 'Subscriptions are billed by Dodo Payments as our Merchant of Record. Pay with global cards, Apple Pay, Google Pay, PayPal, or UPI with automatic VAT, GST, and sales-tax receipts. For the invoices you send to clients, paste your own checkout URL into the Payment Link field — FreeInvoice charges 0% fees and never holds your funds.',
  },
  {
    q: 'How does Business team seat pricing work?',
    a: 'Business starts at $19.99/month (or $192/year) and includes 3 paid seats right away, plus up to 5 free Accountant & Approver seats across 6 roles (Owner, Admin, Member, Viewer, Accountant, and Approver). Need more paid teammates? Add extra seats anytime for $4.99/seat/month (or $48/seat/year) — Dodo Payments automatically prorates mid-cycle changes.',
  },
  {
    q: 'Do you offer a free trial or refunds?',
    a: 'Eligible first-time Pro and Business subscribers get a 7-day free trial (card verified upfront, $0 charged today). Cancel anytime before Day 7 in Billing Settings to pay nothing. Paid periods are non-refundable once billed — access continues through the end of the cycle. See our Trial & Cancellation Policy for details.',
    linkText: 'Trial & Cancellation Policy',
    linkHref: '/refund-policy',
  },
];
