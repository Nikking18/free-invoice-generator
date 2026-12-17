import type { Metadata } from 'next';
import React from 'react';

export const metadata: Metadata = {
  title: 'Pricing | Free Invoice Generator',
  description:
    'Start free with Guest Mode or a Free Account (10 clean PDFs/month). Upgrade to Pro ($10/mo) or Business ($19.99/mo for 3 seats) for unlimited PDFs, custom logos, and direct sending.',
  alternates: { canonical: 'https://www.freeinvoice.live/pricing' },
};

export default function PricingLayout({ children }: { children: React.ReactNode }) {
  return children;
}
