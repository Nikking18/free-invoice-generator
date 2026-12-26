import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { HOME_FAQS } from '../components/HomeSeoOverview';
import { LandingPage } from '../components/LandingPage';
import { safeJsonLd } from '../lib/safeJsonLd';

export const metadata: Metadata = {
  title: 'Free Invoice Generator — 0% Fees, No Signup PDF (2026)',
  description:
    'Make crisp PDF invoices in 60 seconds with 0% platform fees. 2 PDFs/day free with no signup, 10 clean PDFs/mo free, or $8/mo Pro billed yearly.',
  alternates: {
    canonical: 'https://www.freeinvoice.live',
  },
  openGraph: {
    title: 'Free Invoice Generator for Small Business — No-Signup PDF Invoice Maker',
    description:
      'Create and download crisp PDF invoices in 60 seconds with zero signup. $0 Free Account removes watermarks (10/mo); Pro ($10/mo) unlocks unlimited PDFs, custom logos, Email & WhatsApp.',
    url: 'https://www.freeinvoice.live',
    siteName: 'Free Invoice',
    locale: 'en_US',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Free Invoice Generator for Small Business — No-Signup PDF Maker',
    description:
      'Build and download small-business PDF invoices in 60s. $0 no-signup Guest Mode, $0 Free Account (10 watermark-free PDFs/mo), $10/mo Pro unlimited + Email & WhatsApp.',
  },
};

const WORKSPACE_QUERY_KEYS = [
  'tour',
  'edit',
  'tab',
  'email_verify',
  'invoice',
  'sp_source',
  'sp_client',
  'sp_desc',
  'sp_rate',
] as const;

interface HomePageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const resolved = await searchParams;
  const hasWorkspaceParam = WORKSPACE_QUERY_KEYS.some((key) => {
    const val = resolved[key];
    if (Array.isArray(val)) return val.some((item) => item.trim().length > 0);
    return typeof val === 'string' && val.trim().length > 0;
  });

  if (hasWorkspaceParam) {
    const qs = new URLSearchParams();
    for (const [key, val] of Object.entries(resolved)) {
      if (Array.isArray(val)) {
        for (const item of val) {
          qs.append(key, item);
        }
      } else if (typeof val === 'string') {
        qs.set(key, val);
      }
    }
    const queryString = qs.toString();
    redirect(queryString ? `/builder?${queryString}` : '/builder');
  }

  const homeFaqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: HOME_FAQS.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.a,
      },
    })),
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(homeFaqJsonLd) }}
      />
      <LandingPage />
    </>
  );
}
