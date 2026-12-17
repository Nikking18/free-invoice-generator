'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Info, AlertTriangle } from 'lucide-react';
import { fetchGuestQuota, type QuotaInfo } from '../lib/pdfClient';

export function useGuestQuota() {
  const [quota, setQuota] = useState<QuotaInfo | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    void fetchGuestQuota().then((q) => {
      if (alive && q) setQuota(q);
    });
    return () => {
      alive = false;
    };
  }, []);

  const update = useCallback((q?: QuotaInfo) => {
    if (q) setQuota(q);
  }, []);

  return { quota, update };
}

function formatReset(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return 'tomorrow';
  return d.toLocaleString(undefined, { hour: 'numeric', minute: '2-digit', weekday: 'short' });
}

/** "1 of 2 free guest PDFs left today", with a friendly prompt once the limit is hit. */
export function GuestQuotaNotice({ quota }: { quota?: QuotaInfo }) {
  if (!quota) return null;

  if (quota.remaining <= 0) {
    return (
      <div role="status" className="no-print p-3 rounded-sm border border-amber-300 bg-amber-50 text-amber-900 text-xs flex items-start gap-2">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
        <div className="space-y-0.5">
          <p className="font-bold">You&apos;ve used today&apos;s {quota.limit} free guest PDFs on this network.</p>
          <p>
            Your invoice is still saved in this browser. Guest downloads reset at {formatReset(quota.resetsAt)}.
            Free accounts with 10 watermark-free PDFs a month are coming soon.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="no-print px-3 py-2 rounded-sm border border-gray-200 bg-white text-gray-700 text-xs flex items-center gap-2">
      <Info className="w-3.5 h-3.5 shrink-0 text-gray-500" />
      <span>
        <strong className="text-gray-900">
          {quota.remaining} of {quota.limit}
        </strong>{' '}
        free guest PDFs left today. Guest PDFs include a small freeinvoice.live watermark.
      </span>
    </div>
  );
}
