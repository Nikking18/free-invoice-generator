import type { NextConfig } from 'next';

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://*.clerk.accounts.dev https://clerk.freeinvoice.live https://accounts.freeinvoice.live https://*.protect.clerk.com https://accounts.google.com https://challenges.cloudflare.com https://www.googletagmanager.com https://www.googleadservices.com https://googleads.g.doubleclick.net",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https://img.clerk.com https://images.clerk.dev https://*.clerk.accounts.dev https://clerk.freeinvoice.live https://accounts.freeinvoice.live https://accounts.google.com https://*.googleusercontent.com https://api.producthunt.com https://www.google-analytics.com https://*.google-analytics.com https://analytics.google.com https://*.analytics.google.com https://www.googletagmanager.com https://*.doubleclick.net https://www.googleadservices.com https://www.google.com https://*.google.com https://www.google.co.in",
  "connect-src 'self' https://*.clerk.accounts.dev https://clerk.freeinvoice.live https://accounts.freeinvoice.live https://*.protect.clerk.com https://*.client.protect.clerk.com:* https://clerk-telemetry.com https://accounts.google.com https://live.dodopayments.com https://test.dodopayments.com https://challenges.cloudflare.com https://www.googletagmanager.com https://www.google-analytics.com https://*.google-analytics.com https://analytics.google.com https://*.analytics.google.com https://*.doubleclick.net https://www.googleadservices.com https://www.google.com https://*.google.com",
  "frame-src 'self' https://*.clerk.accounts.dev https://clerk.freeinvoice.live https://accounts.freeinvoice.live https://accounts.google.com https://challenges.cloudflare.com https://checkout.dodopayments.com https://test.checkout.dodopayments.com https://www.googletagmanager.com https://*.doubleclick.net",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self' https://*.clerk.accounts.dev https://clerk.freeinvoice.live https://accounts.freeinvoice.live https://accounts.google.com https://checkout.dodopayments.com https://test.checkout.dodopayments.com https://customer.dodopayments.com https://app.dodopayments.com",
].join('; ');

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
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
    '/api/webhooks/stripe-connect': [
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
    // Old Vercel preview host -> canonical domain (server-side 308 instead of a client-side JS redirect)
    return [
      {
        source: '/:path*',
        has: [{ type: 'host', value: 'free-invoice-generator-two.vercel.app' }],
        destination: 'https://www.freeinvoice.live/:path*',
        permanent: true,
      },
      {
        source: '/tools/freelance-invoice-generator',
        destination: '/tools/invoice-generator-freelancer',
        permanent: true,
      },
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
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
      },
      {
        // Preserve strict sandbox CSP on private user-uploaded logo endpoint (overrides global /:path* CSP)
        source: '/api/v1/logo',
        headers: [
          { key: 'Content-Security-Policy', value: "default-src 'none'; sandbox" },
        ],
      },
      {
        source: '/_next/static/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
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
