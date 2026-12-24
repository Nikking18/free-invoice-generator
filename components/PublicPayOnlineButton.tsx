'use client';

import { useState } from 'react';
import { CreditCard, Loader2 } from 'lucide-react';

export interface PublicPayOnlineButtonProps {
  token: string;
  amountDueFormatted: string;
  depositFormatted?: string | null;
  canPayDeposit?: boolean;
}

export function PublicPayOnlineButton({
  token,
  amountDueFormatted,
  depositFormatted = null,
  canPayDeposit = false,
}: PublicPayOnlineButtonProps) {
  const [payDeposit, setPayDeposit] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCheckout = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/i/${encodeURIComponent(token)}/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'stripe_connect',
          payDeposit: Boolean(canPayDeposit && payDeposit),
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        url?: string;
        message?: string;
      };
      if (!res.ok || !data.url) {
        throw new Error(data.message || 'Unable to start online payment.');
      }

      window.location.assign(data.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start online payment.');
      setLoading(false);
    }
  };

  const activeAmountLabel =
    canPayDeposit && payDeposit && depositFormatted
      ? depositFormatted
      : amountDueFormatted;

  return (
    <div className="flex flex-col items-start sm:items-end gap-1">
      {canPayDeposit && depositFormatted && (
        <div
          role="group"
          aria-label="Payment amount option"
          className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px]"
        >
          <button
            type="button"
            onClick={() => setPayDeposit(false)}
            disabled={loading}
            className={`px-2 py-0.5 rounded-md font-semibold transition-colors cursor-pointer ${
              !payDeposit
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Full ({amountDueFormatted})
          </button>
          <button
            type="button"
            onClick={() => setPayDeposit(true)}
            disabled={loading}
            className={`px-2 py-0.5 rounded-md font-semibold transition-colors cursor-pointer ${
              payDeposit
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Deposit ({depositFormatted})
          </button>
        </div>
      )}

      <button
        type="button"
        onClick={() => void handleCheckout()}
        disabled={loading}
        className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[40px] bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold rounded-xl transition-colors shadow-xs disabled:opacity-60 cursor-pointer"
      >
        {loading ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
        ) : (
          <CreditCard className="w-3.5 h-3.5" aria-hidden="true" />
        )}
        <span>
          {loading
            ? 'Redirecting...'
            : `Pay Online (Card / ACH) · ${activeAmountLabel}`}
        </span>
      </button>

      <span className="text-[10px] text-slate-500">
        0% platform fee — paid directly to sender
      </span>

      {error && (
        <p role="alert" className="text-[11px] font-medium text-rose-700">
          {error}
        </p>
      )}
    </div>
  );
}
