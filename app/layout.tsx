import type { Metadata } from 'next';
import { ClerkProvider } from '@clerk/nextjs';
import { Bricolage_Grotesque, Figtree, Instrument_Serif, Martian_Mono } from 'next/font/google';
import './globals.css';
import { LanguageProvider } from '../lib/i18n/LanguageContext';
import { AuthBridgeProvider } from '../components/AuthBridgeProvider';
import { PromoCapture } from '../components/PromoCapture';
import { GoogleAnalytics } from '../components/GoogleAnalytics';
import { ConsentBanner } from '../components/ConsentBanner';
import { safeJsonLd } from '../lib/safeJsonLd';

const bricolageGrotesque = Bricolage_Grotesque({
  subsets: ['latin'],
  weight: ['600', '700', '800'],
  display: 'swap',
  variable: '--font-display',
});

const figtree = Figtree({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  display: 'swap',
  variable: '--font-sans',
});

const instrumentSerif = Instrument_Serif({
  weight: ['400'],
  style: ['normal', 'italic'],
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-serif',
});

const martianMono = Martian_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  display: 'swap',
  variable: '--font-mono',
});

const DESCRIPTION =
  'Free PDF invoice generator for small businesses & freelancers. 2/day free with no signup, 10/mo watermark-free, or $10/mo Pro w/ WhatsApp & 0% fees.';

export const metadata: Metadata = {
  metadataBase: new URL('https://www.freeinvoice.live'),
  title: 'Free Invoice Generator — No-Signup PDF Maker (0% Fees)',
  description: DESCRIPTION,
  keywords: [
    'free invoice generator',
    'invoice for small business',
    'free invoice maker',
    'free invoice generator no signup',
    'free invoice generator without watermark',
    'free invoice template pdf download',
    'small business invoice with payment link',
    'contractor invoice maker',
    'pdf invoice maker online',
    'whatsapp invoice generator',
    'freelancer invoice generator',
    'best free invoicing software for small business',
    'invoice generator with tax calculation',
    'google docs invoice template alternative',
    'wave invoicing alternative',
    'invoice simple alternative',
    'square invoices alternative',
    'xero invoicing alternative',
    'tax invoice generator free',
    'gst vat invoice generator',
  ],
  authors: [{ name: 'Free Invoice', url: 'https://www.freeinvoice.live' }],
  creator: 'Free Invoice',
  publisher: 'Free Invoice',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/favicon.png', type: 'image/png' },
      { url: '/icon.png', type: 'image/png' },
    ],
    shortcut: ['/favicon.ico'],
    apple: [{ url: '/favicon.png' }],
  },
  openGraph: {
    title: 'Free Invoice Generator for Small Business — No-Signup PDF Invoice Maker',
    description:
      'Create and download crisp PDF invoices in 60 seconds with no login required. Free Cloud Account removes watermarks (10 PDFs/mo); Pro ($10/mo) unlocks unlimited PDFs, custom logos, payment links, Email & WhatsApp.',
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
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
  alternates: {
    canonical: 'https://www.freeinvoice.live',
  },
  verification: {
    google: 'rjwcAI5BxBAP2_FSZhm98CBFA_NH-p1mbQM2azpEjxs',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const structuredDataGraph = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': 'https://www.freeinvoice.live/#organization',
        name: 'Free Invoice',
        alternateName: 'Free Invoice Generator',
        url: 'https://www.freeinvoice.live',
        logo: {
          '@type': 'ImageObject',
          url: 'https://www.freeinvoice.live/favicon.png',
        },
        email: 'support@freeinvoice.live',
        contactPoint: {
          '@type': 'ContactPoint',
          contactType: 'customer support',
          email: 'support@freeinvoice.live',
          url: 'https://www.freeinvoice.live/refund-policy',
        },
        sameAs: [
          'https://www.linkedin.com/company/freeinvoice-live/',
          'https://www.producthunt.com/products/free-invoice-generator-23',
        ],
      },
      {
        '@type': 'WebSite',
        '@id': 'https://www.freeinvoice.live/#website',
        url: 'https://www.freeinvoice.live',
        name: 'Free Invoice',
        publisher: { '@id': 'https://www.freeinvoice.live/#organization' },
        inLanguage: 'en',
      },
      {
        '@type': 'SoftwareApplication',
        '@id': 'https://www.freeinvoice.live/#software',
        name: 'Free Invoice',
        alternateName: 'Free Invoice Generator',
        url: 'https://www.freeinvoice.live',
        description: DESCRIPTION,
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Any Web Browser',
        inLanguage: 'en',
        publisher: { '@id': 'https://www.freeinvoice.live/#organization' },
        featureList: [
          'Private Guest Mode with zero account signup (2 PDFs/day stored in browser)',
          'Free Cloud Account with 10 watermark-free PDFs/month and 25 cloud invoices',
          'Pro Plan ($10/mo or $96/yr) with unlimited PDFs, custom logos, all 5 templates, estimates with client e-signatures, deposits, payable client statements, auto-receipts, automated reminders, recurring invoices, attachments, credit notes, and 0%-fee Payment Links',
          'Direct Email delivery with PDF attachment and Hosted Client Links with live Viewed tracking',
          'Direct WhatsApp invoice sharing',
          'Business Plan ($19.99/mo or $192/yr) with 3 paid seats included plus up to 5 free Accountant & Approver seats across 6 roles (Owner, Admin, Member, Viewer, Accountant, and Approver), approval workflows, and audit logs',
          '1-click 15-column CSV Invoice Ledger Export (Excel, QuickBooks, and Xero ready) and 1-click JSON backup portability',
          'Interactive 30-second guided product tour (https://www.freeinvoice.live/builder?tour=1) across desktop and mobile Edit/Preview views',
          'Multi-currency support (18 ISO currencies), clean English invoice PDFs, and dual, inclusive, or withholding tax calculations',
        ],
        offers: [
          {
            '@type': 'Offer',
            name: 'Private Guest Mode',
            price: '0',
            priceCurrency: 'USD',
            description: 'Zero signup, drafts saved locally in browser, 2 watermarked PDFs per day.',
          },
          {
            '@type': 'Offer',
            name: 'Free Cloud Account',
            price: '0',
            priceCurrency: 'USD',
            description:
              'No credit card required. 10 watermark-free PDFs per month, cloud sync up to 25 invoices, 5 clients, and 10 items.',
          },
          {
            '@type': 'Offer',
            name: 'Pro Plan',
            price: '10.00',
            priceCurrency: 'USD',
            description:
              'Unlimited watermark-free PDFs, custom logo exports, all 5 templates, e-signed estimates, deposits, recurring invoices, automated reminders, payable client statements, auto-receipts, credit notes, attachments, Hosted Client Links, Direct Email & WhatsApp, and 0%-fee Payment Links ($96/year billed annually).',
          },
          {
            '@type': 'Offer',
            name: 'Business Plan',
            price: '19.99',
            priceCurrency: 'USD',
            description:
              'Everything in Pro plus 3 paid team seats included (+$4.99/extra paid seat/month; $192/year billed annually), up to 5 free Accountant & Approver seats across 6 roles (Owner, Admin, Member, Viewer, Accountant, Approver), approval workflows, and audit logs.',
          },
        ],
      },
    ],
  };

  return (
    <html
      lang="en"
      className={`${bricolageGrotesque.variable} ${figtree.variable} ${instrumentSerif.variable} ${martianMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <link rel="icon" href="/favicon.ico" sizes="any" />
        <link rel="icon" href="/favicon.png" type="image/png" />
        <link rel="apple-touch-icon" href="/favicon.png" />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLd(structuredDataGraph) }}
        />
      </head>
      <body
        suppressHydrationWarning
        className="bg-[var(--bg-canvas)] text-[var(--ink-primary)] antialiased selection:bg-[#9FE870]/40 selection:text-[#0B1F16]"
      >
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:px-4 focus:py-2 focus:rounded-full focus:bg-[#112A1F] focus:text-[#9FE870] focus:text-sm focus:font-bold focus:shadow-lg"
        >
          Skip to main content
        </a>
        <GoogleAnalytics />
        <ConsentBanner />
        {process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ? (
          <ClerkProvider
            signInUrl="/login"
            signUpUrl="/sign-up"
            signInFallbackRedirectUrl="/"
            signUpFallbackRedirectUrl="/"
          >
            <AuthBridgeProvider useClerkAuth>
              <LanguageProvider>
                <PromoCapture />
                {children}
              </LanguageProvider>
            </AuthBridgeProvider>
          </ClerkProvider>
        ) : (
          <AuthBridgeProvider useClerkAuth={false}>
            <LanguageProvider>
              <PromoCapture />
              {children}
            </LanguageProvider>
          </AuthBridgeProvider>
        )}
      </body>
    </html>
  );
}
