import type { Metadata } from 'next';
import { HomeWorkspaceClient } from '../../components/HomeWorkspaceClient';
import { HomeSeoOverview } from '../../components/HomeSeoOverview';

export const metadata: Metadata = {
  title: 'Free Invoice Builder — Create & Download PDF Invoices | Free Invoice',
  description:
    'Create and download crisp PDF invoices in 60 seconds with zero signup. Private Guest Mode (2 PDFs/day) or Free Cloud Account (10 watermark-free PDFs/mo) with 0% fees.',
  openGraph: {
    title: 'Free Invoice Builder — Create & Download PDF Invoices | Free Invoice',
    description:
      'Build and download small-business PDF invoices in 60s with zero signup. Supports 18 ISO currencies, 5 templates, Email & WhatsApp delivery, and 0% platform fees.',
    url: 'https://www.freeinvoice.live/builder',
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
    title: 'Free Invoice Builder — Create & Download PDF Invoices | Free Invoice',
    description:
      'Create and download crisp PDF invoices in 60 seconds with no login required. 0% FreeInvoice platform fee.',
    images: ['https://www.freeinvoice.live/twitter-image'],
  },
  alternates: {
    canonical: 'https://www.freeinvoice.live/builder',
  },
};

export default function BuilderPage() {
  return <HomeWorkspaceClient seoOverview={<HomeSeoOverview />} />;
}
