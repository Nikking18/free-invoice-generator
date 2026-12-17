import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Founder Admin Console | FreeInvoice',
  robots: {
    index: false,
    follow: false,
    googleBot: {
      index: false,
      follow: false,
    },
  },
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return children;
}
