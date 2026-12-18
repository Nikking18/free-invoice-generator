'use client';

import React, { useCallback, useEffect, useMemo, useRef } from 'react';

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      execute: (widgetId: string) => void;
      reset: (widgetId: string) => void;
      remove: (widgetId: string) => void;
    };
  }
}

const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

let scriptPromise: Promise<void> | null = null;

function loadScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SCRIPT_SRC;
    s.async = true;
    s.defer = true;
    s.onload = () => resolve();
    s.onerror = () => {
      scriptPromise = null;
      reject(new Error('Failed to load Turnstile'));
    };
    document.head.appendChild(s);
  });
  return scriptPromise;
}

export interface TurnstileController {
  /** Get a fresh one-time token (undefined when Turnstile isn't configured). */
  getToken: () => Promise<string | undefined>;
  reset: () => void;
  /** Host element for the (normally invisible) challenge. Render it once anywhere in the component. */
  widget: React.ReactElement | null;
}

/**
 * Invisible Cloudflare Turnstile bot check. It only shows a challenge to suspicious traffic.
 * The widget is rendered lazily on the first download, so it costs nothing on page load.
 */
export function useTurnstile(): TurnstileController {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const pendingRef = useRef<{ resolve: (t: string | undefined) => void } | null>(null);

  const ensureWidget = useCallback(async () => {
    if (!SITE_KEY || widgetIdRef.current || !containerRef.current) return;
    await loadScript();
    if (!window.turnstile || !containerRef.current || widgetIdRef.current) return;
    widgetIdRef.current = window.turnstile.render(containerRef.current, {
      sitekey: SITE_KEY,
      action: 'guest_pdf',
      execution: 'execute',
      appearance: 'interaction-only',
      callback: (token: string) => {
        pendingRef.current?.resolve(token);
        pendingRef.current = null;
      },
      'error-callback': () => {
        pendingRef.current?.resolve(undefined);
        pendingRef.current = null;
      },
      'expired-callback': () => {
        if (widgetIdRef.current) window.turnstile?.reset(widgetIdRef.current);
      },
    });
  }, []);

  const getToken = useCallback(async (): Promise<string | undefined> => {
    if (!SITE_KEY) return undefined;
    try {
      await ensureWidget();
    } catch {
      return undefined;
    }
    const id = widgetIdRef.current;
    if (!id || !window.turnstile) return undefined;
    return new Promise<string | undefined>((resolve) => {
      pendingRef.current = { resolve };
      window.turnstile!.execute(id);
      // Never hang the download button forever
      setTimeout(() => {
        if (pendingRef.current?.resolve === resolve) {
          pendingRef.current = null;
          resolve(undefined);
        }
      }, 20_000);
    });
  }, [ensureWidget]);

  const reset = useCallback(() => {
    if (widgetIdRef.current && window.turnstile) window.turnstile.reset(widgetIdRef.current);
  }, []);

  const setContainer = useCallback((el: HTMLDivElement | null) => {
    containerRef.current = el;
  }, []);

  useEffect(() => {
    return () => {
      if (widgetIdRef.current && window.turnstile) window.turnstile.remove(widgetIdRef.current);
      widgetIdRef.current = null;
    };
  }, []);

  return useMemo(
    () => ({
      getToken,
      reset,
      widget: SITE_KEY ? <div ref={setContainer} className="no-print flex justify-center" /> : null,
    }),
    [getToken, reset, setContainer]
  );
}
