'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowLeft, RotateCcw } from 'lucide-react';
import { BrandMark } from '../../components/BrandMark';

export default function AdminErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[admin-error-boundary]', error);
  }, [error]);

  return (
    <main
      id="main-content"
      className="min-h-screen bg-[#F5F8F5] text-[#0D1912] flex items-center justify-center p-6"
    >
      <div className="max-w-md w-full bg-white border border-[#D4DFD7] rounded-2xl p-8 text-center space-y-5 shadow-sm">
        <div className="flex items-center justify-center gap-2.5">
          <BrandMark variant="light" size={30} />
          <span className="font-display text-lg font-extrabold tracking-[-0.02em] text-[#112A1F]">
            EgretBill Admin
          </span>
        </div>

        <div className="w-11 h-11 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center mx-auto">
          <AlertTriangle className="w-5 h-5 text-rose-700" aria-hidden="true" />
        </div>

        <div className="space-y-2">
          <h1 className="font-display text-xl sm:text-2xl font-extrabold tracking-[-0.03em] text-[#0D1912]">
            Admin dashboard temporarily unavailable
          </h1>
          <p className="text-xs sm:text-sm text-[#4A5D52] leading-relaxed">
            A temporary authentication or server error interrupted this page. Please retry in a moment.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => reset()}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-0 px-5 py-2.5 rounded-full bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] text-xs font-bold transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Try Again</span>
          </button>
          <Link
            href="/"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-0 px-5 py-2.5 rounded-full border border-[#D4DFD7] bg-white hover:bg-[#EFF5F0] text-[#0D1912] text-xs font-semibold transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Back to Home</span>
          </Link>
        </div>
      </div>
    </main>
  );
}
