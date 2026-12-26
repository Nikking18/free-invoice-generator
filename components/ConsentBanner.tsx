'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Cookie } from 'lucide-react';

const STORAGE_KEY = 'fi_cookie_consent';
const EUROPE_TZ_PREFIXES = ['Europe/', 'Atlantic/Canary', 'Atlantic/Madeira', 'Atlantic/Azores', 'Atlantic/Reykjavik', 'Atlantic/Faroe'];

type ConsentChoice = 'granted' | 'denied';

function isEuUkChTimezone(): boolean {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    return EUROPE_TZ_PREFIXES.some((prefix) => tz.startsWith(prefix));
  } catch {
    return false;
  }
}

function applyGtagConsent(choice: ConsentChoice) {
  if (typeof window !== 'undefined' && typeof window.gtag === 'function') {
    window.gtag('consent', 'update', {
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: choice,
    });
  }
}

export function ConsentBanner() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === 'granted' || saved === 'denied') {
        applyGtagConsent(saved);
      } else if (isEuUkChTimezone()) {
        queueMicrotask(() => setOpen(true));
      }
    } catch {
      // Ignore storage access errors in locked-down browsers
    }

    const handleReopen = () => setOpen(true);
    window.addEventListener('fi:open-cookie-consent', handleReopen);
    return () => window.removeEventListener('fi:open-cookie-consent', handleReopen);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleChoice('denied');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  function handleChoice(choice: ConsentChoice) {
    try {
      window.localStorage.setItem(STORAGE_KEY, choice);
    } catch {
      // Ignore storage errors
    }
    applyGtagConsent(choice);
    setOpen(false);
  }

  if (!open) return null;

  return (
    <aside
      role="dialog"
      aria-modal="false"
      aria-live="polite"
      aria-label="Cookie preferences"
      className="no-print fixed bottom-4 left-4 right-4 sm:right-auto sm:max-w-md z-50 rounded-2xl border border-slate-200 bg-white p-4 shadow-xl text-slate-800"
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
          <Cookie className="h-4 w-4" aria-hidden="true" />
        </div>
        <div className="space-y-2.5 text-xs leading-relaxed">
          <p className="text-slate-700">
            <strong className="font-semibold text-slate-900">Cookie Preferences:</strong> Core invoicing works
            with essential storage only. Optional aggregate analytics cookies help us improve Free Invoice — we{' '}
            <strong>never</strong> send invoice contents or client data. Press{' '}
            <kbd className="font-mono text-[11px] font-semibold text-slate-900">Esc</kbd> to decline.{' '}
            <Link
              href="/privacy"
              className="text-emerald-700 underline underline-offset-2 hover:text-emerald-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2 rounded-xs"
            >
              Privacy Policy
            </Link>
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleChoice('denied')}
              className="min-h-[38px] rounded-lg border border-slate-800 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 transition-colors cursor-pointer"
            >
              Decline optional
            </button>
            <button
              type="button"
              onClick={() => handleChoice('granted')}
              className="min-h-[38px] rounded-lg border border-slate-800 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 transition-colors cursor-pointer"
            >
              Accept analytics
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
