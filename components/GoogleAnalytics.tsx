'use client';

import { Suspense, useEffect, useRef } from 'react';
import Script from 'next/script';
import { usePathname, useSearchParams } from 'next/navigation';
import {
  captureAiReferralOnce,
  getAnalyticsConfig,
  trackPageView,
} from '../lib/analytics';

function AnalyticsRouteObserver() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const lastTrackedRef = useRef<string>('');

  useEffect(() => {
    const qs = searchParams?.toString() || '';
    const fullPath = qs ? `${pathname}?${qs}` : pathname || '/';
    if (lastTrackedRef.current === fullPath) return;
    lastTrackedRef.current = fullPath;

    captureAiReferralOnce(
      typeof document !== 'undefined' ? document.referrer : '',
      qs ? `?${qs}` : '',
      pathname || '/'
    );
    trackPageView(fullPath);
  }, [pathname, searchParams]);

  return null;
}

export function GoogleAnalytics() {
  const cfg = getAnalyticsConfig();
  if (!cfg.enabled || !cfg.primaryScriptId) {
    return null;
  }

  const initLines = [
    'window.dataLayer = window.dataLayer || [];',
    'function gtag(){window.dataLayer.push(arguments);}',
    'window.gtag = gtag;',
    "gtag('js', new Date());",
  ];
  if (cfg.ga4Id) {
    initLines.push(`gtag('config', '${cfg.ga4Id}', { send_page_view: false, anonymize_ip: true });`);
  }
  if (cfg.googleAdsId) {
    initLines.push(`gtag('config', '${cfg.googleAdsId}');`);
  }

  return (
    <>
      <Script
        id="google-gtag-src"
        src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(cfg.primaryScriptId)}`}
        strategy="afterInteractive"
      />
      <Script id="google-gtag-init" strategy="afterInteractive">
        {initLines.join('\n')}
      </Script>
      <Suspense fallback={null}>
        <AnalyticsRouteObserver />
      </Suspense>
    </>
  );
}
