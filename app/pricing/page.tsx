import type { Metadata } from 'next';
import { PricingPageClient } from '../../components/PricingPageClient';
import { safeJsonLd } from '../../lib/safeJsonLd';

export const metadata: Metadata = {
  title: 'Free Invoice Pricing — $0 Free, $10 Pro, $19.99 Business',
  description:
    'Transparent pricing for English-speaking SMBs (US, Canada, UK, Australia, EU): $0 Guest (2 PDFs/day), $0 Free Cloud (10/mo clean), $10/mo Pro, $19.99/mo Business (3 seats).',
  keywords: [
    'free invoice generator pricing',
    'cheap invoice software for freelancers',
    'unlimited pdf invoice maker pricing',
    'team invoice software per seat pricing',
    'invoice generator without watermark free',
  ],
  openGraph: {
    title: 'Free Invoice Pricing — $0 Free, $10/mo Pro, $19.99/mo Business (3 Seats)',
    description:
      'Compare Private Guest Mode ($0), Free Cloud Account ($0, 10 clean PDFs/mo), Pro ($10/mo unlimited + Email & WhatsApp), and Business ($19.99/mo incl. 3 team seats).',
    url: 'https://www.freeinvoice.live/pricing',
    siteName: 'Free Invoice',
    type: 'website',
    images: [
      {
        url: 'https://www.freeinvoice.live/opengraph-image',
        width: 1200,
        height: 630,
        alt: 'Free Invoice — Private No-Signup PDF Invoice Generator & Cloud Billing',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Free Invoice Pricing — $0 Free, $10/mo Pro, $19.99/mo Business',
    description:
      'Transparent invoicing plans with zero transaction fees, 7-day free trial for eligible new users, and full JSON portability.',
    images: ['https://www.freeinvoice.live/twitter-image'],
  },
  alternates: {
    canonical: 'https://www.freeinvoice.live/pricing',
  },
};

export default function PricingPage() {
  const pricingFaqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
      {
        '@type': 'Question',
        name: 'Can I keep using FreeInvoice without creating an account?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Yes. Private Guest Mode requires zero sign-up. You can create and download up to 2 watermarked PDFs per day with drafts saved locally in your browser.',
        },
      },
      {
        '@type': 'Question',
        name: 'What happens to my data if I cancel or downgrade?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'We never delete your invoices, clients, or items. When a paid plan ends, your workspace returns to Free, all existing records remain viewable and exportable as JSON, and you can upgrade again anytime.',
        },
      },
      {
        '@type': 'Question',
        name: 'How does Business team seat pricing work?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Business starts at $19.99/month (or $192/year) and includes 3 paid seats right away, plus up to 5 free Accountant & Approver seats across 6 roles (Owner, Admin, Member, Viewer, Accountant, and Approver). Need more paid teammates? Add extra seats anytime for $4.99/seat/month (or $48/seat/year) — Dodo Payments automatically prorates mid-cycle changes.',
        },
      },
      {
        '@type': 'Question',
        name: 'Do you offer a free trial or refunds?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Eligible first-time Pro and Business subscribers get a 7-day free trial (card verified upfront, $0 charged today). Cancel anytime before Day 7 to pay nothing. Paid periods are non-refundable once billed — access continues through the end of the cycle. See our Trial & Cancellation Policy for full details.',
        },
      },
      {
        '@type': 'Question',
        name: 'Which currencies, tax regimes, local exports, and promos are supported?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'All plans feature a clean English (EN) interface built for small businesses in English-speaking markets (US, Canada, UK, Australia, New Zealand, and Ireland), supporting 18 ISO currencies (including USD, CAD, GBP, AUD, NZD, EUR, SEK, DKK, and NOK), dual taxes (such as Quebec GST 5% + QST 9.975%), zero-server Print / Local PDF, optional Advanced / EU compliance toggles (Reverse Charge and Small-Business Exemption), and optional beta browser-local XRechnung 3.0 XML export (draft — validate before statutory filing). Standard prices are $10/mo Pro and $19.99/mo Business; optional Early Adopter code EARLY25 gives 25% off ($7.50/mo Pro or $14.99/mo Business) via ?promo=EARLY25.',
        },
      },
    ],
  };

  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://www.freeinvoice.live' },
      {
        '@type': 'ListItem',
        position: 2,
        name: 'Pricing & Plans',
        item: 'https://www.freeinvoice.live/pricing',
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(pricingFaqJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }}
      />
      <PricingPageClient />
    </>
  );
}
