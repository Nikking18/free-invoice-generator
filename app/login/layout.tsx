import type { Metadata } from 'next';
import React from 'react';

export const metadata: Metadata = {
  title: 'Sign In | Free Invoice Generator',
  description:
    'Sign in to your FreeInvoice cloud workspace to access watermark-free PDF exports, synced invoices, saved clients, and Pro or Business team features.',
  alternates: { canonical: 'https://www.freeinvoice.live/login' },
  robots: { index: false, follow: true },
};

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children;
}
