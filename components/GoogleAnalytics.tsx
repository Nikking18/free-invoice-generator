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

const EEA_UK_CH_REGIONS = [
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR',
  'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL',
  'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'LI', 'NO',
  'GB', 'CH',
];

export function GoogleAnalytics() {
  const cfg = getAnalyticsConfig();
  if (!cfg.enabled || !cfg.primaryScriptId) {
    return null;
  }

  const initLines = [
    'window.dataLayer = window.dataLayer || [];',
    'function gtag(){window.dataLayer.push(arguments);}',
    'window.gtag = gtag;',
    // Google Consent Mode v2: deny analytics/ad cookies by default in EEA/UK/CH until opt-in.
    `gtag('consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied', wait_for_update: 500, region: ${JSON.stringify(EEA_UK_CH_REGIONS)} });`,
    "gtag('consent', 'default', { ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted', analytics_storage: 'granted' });",
    "try { var saved = window.localStorage.getItem('fi_cookie_consent'); if (saved === 'granted' || saved === 'denied') { gtag('consent', 'update', { ad_storage: saved, ad_user_data: saved, ad_personalization: saved, analytics_storage: saved }); } } catch (e) {}",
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
      <Script id="google-gtag-init" strategy="afterInteractive">
        {initLines.join('\n')}
      </Script>
      <Script
        id="google-gtag-src"
        src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(cfg.primaryScriptId)}`}
        strategy="afterInteractive"
      />
      <Suspense fallback={null}>
        <AnalyticsRouteObserver />
      </Suspense>
    </>
  );
}
