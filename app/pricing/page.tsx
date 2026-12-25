import type { Metadata } from 'next';
import { PricingPageClient } from '../../components/PricingPageClient';
import { PRICING_FAQS } from '../../lib/pricingFaqs';
import { safeJsonLd } from '../../lib/safeJsonLd';

export const metadata: Metadata = {
  title: 'Free Invoice Pricing — $0 Free, $10 Pro, $19.99 Business',
  description:
    'Transparent pricing for small businesses in the US, Canada, UK, Australia, New Zealand, and Ireland: $0 Guest, $0 Free Cloud (10/mo), $10/mo Pro, $19.99/mo Business.',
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
    mainEntity: PRICING_FAQS.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.a,
      },
    })),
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
