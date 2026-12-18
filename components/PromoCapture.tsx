'use client';

import { Suspense, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { capturePromoFromSearchParams } from '../lib/billing/promo';

function PromoCaptureInner() {
  const searchParams = useSearchParams();

  useEffect(() => {
    capturePromoFromSearchParams(searchParams);
  }, [searchParams]);

  return null;
}

export function PromoCapture() {
  return (
    <Suspense fallback={null}>
      <PromoCaptureInner />
    </Suspense>
  );
}
