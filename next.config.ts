import type { NextConfig } from 'next';
import { getClerkCspOrigins } from './lib/clerkCsp';

const vercelEnv = process.env.VERCEL_ENV?.trim().toLowerCase();
const isProdRuntime = process.env.NODE_ENV === 'production';
const isStrictProductionCsp =
  vercelEnv === 'production' ||
  (isProdRuntime && vercelEnv !== 'preview' && vercelEnv !== 'development');

const CLERK_CSP_ORIGINS = getClerkCspOrigins(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY, {
  includeDevOrigins: !isStrictProductionCsp,
}).join(' ');

const DODO_CONNECT_ORIGINS = isStrictProductionCsp
  ? 'https://live.dodopayments.com'
  : 'https://live.dodopayments.com https://test.dodopayments.com';

const DODO_FRAME_ORIGINS = isStrictProductionCsp
  ? 'https://checkout.dodopayments.com'
  : 'https://checkout.dodopayments.com https://test.checkout.dodopayments.com';

const DODO_FORM_ACTION_ORIGINS = isStrictProductionCsp
  ? 'https://checkout.dodopayments.com https://customer.dodopayments.com https://app.dodopayments.com'
  : 'https://checkout.dodopayments.com https://test.checkout.dodopayments.com https://customer.dodopayments.com https://app.dodopayments.com';

const SCRIPT_SRC =
  process.env.NODE_ENV === 'production'
    ? `script-src 'self' 'unsafe-inline' ${CLERK_CSP_ORIGINS} https://*.protect.clerk.com https://accounts.google.com https://challenges.cloudflare.com https://www.googletagmanager.com`
    : `script-src 'self' 'unsafe-inline' 'unsafe-eval' ${CLERK_CSP_ORIGINS} https://*.protect.clerk.com https://accounts.google.com https://challenges.cloudflare.com https://www.googletagmanager.com`;

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  SCRIPT_SRC,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  `img-src 'self' data: blob: https://img.clerk.com https://images.clerk.dev ${CLERK_CSP_ORIGINS} https://accounts.google.com https://*.googleusercontent.com https://api.producthunt.com https://www.google-analytics.com https://*.google-analytics.com https://analytics.google.com https://*.analytics.google.com https://www.googletagmanager.com https://www.google.com`,
  // Clerk bot/fraud probes use non-443 ports; the any-port wildcard is scoped to this one Clerk-owned host only.
  `connect-src 'self' ${CLERK_CSP_ORIGINS} https://*.protect.clerk.com https://*.client.protect.clerk.com:* https://clerk-telemetry.com https://accounts.google.com ${DODO_CONNECT_ORIGINS} https://challenges.cloudflare.com https://www.googletagmanager.com https://www.google-analytics.com https://*.google-analytics.com https://analytics.google.com https://*.analytics.google.com https://www.google.com`,
  `frame-src 'self' ${CLERK_CSP_ORIGINS} https://accounts.google.com https://challenges.cloudflare.com ${DODO_FRAME_ORIGINS} https://www.googletagmanager.com`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  `form-action 'self' ${CLERK_CSP_ORIGINS} https://accounts.google.com ${DODO_FORM_ACTION_ORIGINS}`,
].join('; ');

const PUBLIC_CACHE_HEADERS = [
  { key: 'Cache-Control', value: 'public, s-maxage=300, stale-while-revalidate=60' },
];

const PUBLIC_CACHED_ROUTES = [
  '/pricing',
  '/tools/:path*',
  '/compare/:path*',
  '/blog/:path*',
  '/alternatives',
  '/answers/:path*',
  '/privacy',
  '/terms',
  '/dpa',
  '/refund-policy',
  '/accessibility',
  '/cookies',
  '/security',
  '/dmca',
  '/imprint',
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  compiler: {
    // Keep error, warn, and info so structured server logs like [admin-audit] persist in Vercel logs
    removeConsole:
      process.env.NODE_ENV === 'production' ? { exclude: ['error', 'warn', 'info'] } : false,
  },
  // Keep native/Node/WASM server packages out of Next.js webpack bundles
  serverExternalPackages: ['@react-pdf/renderer', 'pdfkit', 'sharp', '@electric-sql/pglite'],
  // Make sure bundled Unicode fonts and pdfkit standard font metrics ship with every PDF-rendering route
  outputFileTracingIncludes: {
    '/api/pdf': [
      './assets/fonts/**/*',
      './node_modules/pdfkit/js/standard-fonts/**/*',
      './node_modules/pdfkit/js/data/**/*',
    ],
    '/i/[token]/pdf': [
      './assets/fonts/**/*',
      './node_modules/pdfkit/js/standard-fonts/**/*',
      './node_modules/pdfkit/js/data/**/*',
    ],
    '/s/[token]/pdf': [
      './assets/fonts/**/*',
      './node_modules/pdfkit/js/standard-fonts/**/*',
      './node_modules/pdfkit/js/data/**/*',
    ],
    '/api/v1/invoices/[id]/send-email': [
      './assets/fonts/**/*',
      './node_modules/pdfkit/js/standard-fonts/**/*',
      './node_modules/pdfkit/js/data/**/*',
    ],
    '/api/v1/invoices/[id]/pdf': [
      './assets/fonts/**/*',
      './node_modules/pdfkit/js/standard-fonts/**/*',
      './node_modules/pdfkit/js/data/**/*',
    ],
    '/api/v1/invoices/[id]/payments': [
      './assets/fonts/**/*',
      './node_modules/pdfkit/js/standard-fonts/**/*',
      './node_modules/pdfkit/js/data/**/*',
    ],
    '/api/v1/exports/pack': [
      './assets/fonts/**/*',
      './node_modules/pdfkit/js/standard-fonts/**/*',
      './node_modules/pdfkit/js/data/**/*',
    ],
    '/api/v1/reports/tax-summary/pdf': [
      './assets/fonts/**/*',
      './node_modules/pdfkit/js/standard-fonts/**/*',
      './node_modules/pdfkit/js/data/**/*',
    ],
    '/api/v1/invoices/batch': [
      './assets/fonts/**/*',
      './node_modules/pdfkit/js/standard-fonts/**/*',
      './node_modules/pdfkit/js/data/**/*',
    ],
    '/api/cron/ar-automation': [
      './assets/fonts/**/*',
      './node_modules/pdfkit/js/standard-fonts/**/*',
      './node_modules/pdfkit/js/data/**/*',
    ],
    '/api/webhooks/qstash/autopilot-worker': [
      './assets/fonts/**/*',
      './node_modules/pdfkit/js/standard-fonts/**/*',
      './node_modules/pdfkit/js/data/**/*',
    ],
  },
  experimental: {
    authInterrupts: true,
    optimizePackageImports: ['lucide-react', 'clsx', 'tailwind-merge'],
  },
  eslint: {
    ignoreDuringBuilds: false,
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  output: 'standalone',
  async redirects() {
    return [
      {
        source: '/tools/freelance-invoice-generator',
        destination: '/tools/invoice-generator-freelancer',
        permanent: true,
      },
      { source: '/signup', destination: '/sign-up', permanent: true },
    ];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: CONTENT_SECURITY_POLICY },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
          { key: 'X-DNS-Prefetch-Control', value: 'off' },
        ],
      },
      {
        source: '/admin/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
      {
        source: '/dashboard/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
      {
        source: '/autopilot',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
      {
        source: '/autopilot/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
      {
        source: '/tax-prep',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
      {
        source: '/tax-prep/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
      {
        source: '/expenses',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
      {
        source: '/expenses/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
      {
        source: '/time',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
      {
        source: '/time/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
      {
        source: '/workspaces',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
      {
        source: '/workspaces/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
      {
        source: '/settings/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
      {
        source: '/invite/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
      {
        source: '/i/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
      {
        source: '/s/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
      {
        source: '/api/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
      {
        // Preserve strict sandbox CSP on private user-uploaded logo endpoint (overrides global /:path* CSP)
        source: '/api/v1/logo',
        headers: [
          { key: 'Content-Security-Policy', value: "default-src 'none'; sandbox" },
        ],
      },
      {
        // Preserve strict sandbox CSP on private invoice attachment download endpoint (overrides global /:path* CSP)
        source: '/api/v1/invoices/:id/attachments/:attachmentId',
        headers: [
          { key: 'Content-Security-Policy', value: "default-src 'none'; sandbox" },
        ],
      },
      {
        // Preserve strict sandbox CSP on public portal invoice attachment download endpoint (overrides global /:path* CSP)
        source: '/api/i/:token/attachments/:attachmentId',
        headers: [
          { key: 'Content-Security-Policy', value: "default-src 'none'; sandbox" },
        ],
      },
      {
        // Preserve strict sandbox CSP on private expense receipt endpoint (overrides global /:path* CSP)
        source: '/api/v1/expenses/:id/receipt',
        headers: [
          { key: 'Content-Security-Policy', value: "default-src 'none'; sandbox" },
        ],
      },
      {
        // Preserve strict sandbox CSP on PDF and ZIP download endpoints (overrides global /:path* CSP)
        source: '/api/pdf',
        headers: [
          { key: 'Content-Security-Policy', value: "default-src 'none'; sandbox" },
        ],
      },
      {
        source: '/api/v1/invoices/:id/pdf',
        headers: [
          { key: 'Content-Security-Policy', value: "default-src 'none'; sandbox" },
        ],
      },
      {
        source: '/api/v1/reports/tax-summary/pdf',
        headers: [
          { key: 'Content-Security-Policy', value: "default-src 'none'; sandbox" },
        ],
      },
      {
        source: '/api/v1/exports/pack',
        headers: [
          { key: 'Content-Security-Policy', value: "default-src 'none'; sandbox" },
        ],
      },
      {
        source: '/api/v1/invoices/batch',
        headers: [
          { key: 'Content-Security-Policy', value: "default-src 'none'; sandbox" },
        ],
      },
      {
        source: '/i/:token/pdf',
        headers: [
          { key: 'Content-Security-Policy', value: "default-src 'none'; sandbox" },
        ],
      },
      {
        source: '/s/:token/pdf',
        headers: [
          { key: 'Content-Security-Policy', value: "default-src 'none'; sandbox" },
        ],
      },
      {
        source: '/_next/static/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      ...PUBLIC_CACHED_ROUTES.map((source) => ({
        source,
        headers: PUBLIC_CACHE_HEADERS,
      })),
    ];
  },
  webpack: (config, { dev }) => {
    if (dev && process.env.DISABLE_HMR === 'true') {
      config.watchOptions = {
        ignored: /.*/,
      };
    }
    return config;
  },
};

export default nextConfig;
