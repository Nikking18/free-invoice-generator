import type { Metadata } from 'next';
import { ClerkProvider } from '@clerk/nextjs';
import { Plus_Jakarta_Sans, Instrument_Serif, JetBrains_Mono } from 'next/font/google';
import './globals.css';
import { LanguageProvider } from '../lib/i18n/LanguageContext';
import { AuthBridgeProvider } from '../components/AuthBridgeProvider';

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-sans',
});

const instrumentSerif = Instrument_Serif({
  weight: ['400'],
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-serif',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-mono',
});

const DESCRIPTION =
  'Create and download professional PDF invoices in seconds. No signup needed: private guest mode keeps your drafts in your browser. Multi-currency, 4 languages, 5 templates.';

export const metadata: Metadata = {
  metadataBase: new URL('https://www.freeinvoice.live'),
  title: 'Free Invoice Generator - Private Guest Mode, No Signup PDF Invoices',
  description: DESCRIPTION,
  keywords: [
    'free invoice generator',
    'invoice generator no signup',
    'privacy focused invoice maker',
    'pdf invoice maker online',
    'free invoice template',
    'freelancer invoice generator',
    'business invoice builder',
    'download invoice pdf',
    'tax invoice generator free',
    'gst invoice generator',
  ],
  authors: [{ name: 'Nikhil Khanpara', url: 'https://github.com/Nikking18' }],
  creator: 'Nikhil Khanpara',
  publisher: 'Nikhil Khanpara',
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
    title: 'Free Invoice Generator - Private, No Signup PDF Invoices',
    description:
      'Build professional invoices in seconds without signing up. Drafts stay private in your browser; download crisp PDF invoices instantly.',
    url: 'https://www.freeinvoice.live',
    siteName: 'Free Invoice Generator',
    images: [
      {
        url: '/favicon.png',
        width: 512,
        height: 512,
        alt: 'Free Invoice Generator Logo',
      },
    ],
    locale: 'en_US',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Free Invoice Generator - Private, No Signup',
    description: 'Create and download PDF invoices instantly. No signup needed; drafts stay in your browser.',
    images: ['/favicon.png'],
    creator: '@nikhilkhanpara',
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
  const webAppJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: 'Free Invoice Generator',
    url: 'https://www.freeinvoice.live',
    description: 'Invoice generator for freelancers, agencies and small businesses, with a private no-signup guest mode.',
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Any Web Browser',
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'USD',
    },
    author: {
      '@type': 'Person',
      name: 'Nikhil Khanpara',
      url: 'https://github.com/Nikking18',
    },
  };

  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
      {
        '@type': 'Question',
        name: 'Is this invoice generator free?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Yes. You can create invoices for free without an account. Guests can download 2 PDF invoices per day, which include a small freeinvoice.live watermark.',
        },
      },
      {
        '@type': 'Question',
        name: 'Is my financial data stored on your servers?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'In guest mode, your invoices, clients and settings are saved only in your browser. When you download a PDF, the invoice is sent securely to our server to create the file and is not stored.',
        },
      },
      {
        '@type': 'Question',
        name: 'Do I need to register or create an account?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'No registration is required. Private Guest Mode lets you create and download 2 PDFs per day with drafts saved in your browser. You can optionally sign in with Google or an email magic link for a free account with 10 watermark-free PDFs per month and cloud sync.',
        },
      },
      {
        '@type': 'Question',
        name: 'Can I export a backup of my invoices and clients?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Yes. You can export all your data as a single JSON file at any time and restore it on any browser or computer.',
        },
      },
    ],
  };

  return (
    <html
      lang="en"
      className={`${plusJakartaSans.variable} ${instrumentSerif.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <meta name="google-site-verification" content="rjwcAI5BxBAP2_FSZhm98CBFA_NH-p1mbQM2azpEjxs" />
        <link rel="icon" href="/favicon.ico" sizes="any" />
        <link rel="icon" href="/favicon.png" type="image/png" />
        <link rel="apple-touch-icon" href="/favicon.png" />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(webAppJsonLd) }} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }} />
      </head>
      <body
        suppressHydrationWarning
        className="bg-[var(--bg-canvas)] text-[var(--ink-primary)] antialiased selection:bg-emerald-100 selection:text-emerald-950"
      >
        {process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ? (
          <ClerkProvider
            signInUrl="/login"
            signUpUrl="/sign-up"
            signInFallbackRedirectUrl="/"
            signUpFallbackRedirectUrl="/"
          >
            <AuthBridgeProvider useClerkAuth>
              <LanguageProvider>{children}</LanguageProvider>
            </AuthBridgeProvider>
          </ClerkProvider>
        ) : (
          <AuthBridgeProvider useClerkAuth={false}>
            <LanguageProvider>{children}</LanguageProvider>
          </AuthBridgeProvider>
        )}
      </body>
    </html>
  );
}
