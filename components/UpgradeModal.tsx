'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Check,
  Loader2,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import type { BillingInterval } from '../lib/billing/plans';
import { flushDraftInvoice } from '../lib/draft';
import type { WorkspaceMode } from '../lib/repo/types';

export type UpgradeReason =
  | 'quota'
  | 'logo'
  | 'template'
  | 'cloud_limit'
  | 'team'
  | 'general';

interface UpgradeModalProps {
  open: boolean;
  reason?: UpgradeReason;
  mode: WorkspaceMode;
  onClose: () => void;
}

const REASON_COPY: Record<UpgradeReason, { title: string; subtitle: string }> = {
  quota: {
    title: 'Unlock unlimited watermark-free PDFs',
    subtitle:
      'You have reached your Free monthly PDF allowance. Upgrade to Pro for unlimited PDFs, custom logos on export, and all 5 templates.',
  },
  logo: {
    title: 'Put your business logo on every PDF',
    subtitle:
      'Free accounts preview your logo on screen. Upgrade to Pro to render your crisp high-resolution logo on every exported PDF invoice.',
  },
  template: {
    title: 'Unlock Modern & Bold invoice templates',
    subtitle:
      'Stand out with our executive Modern and Bold layouts, plus unlimited PDFs, cloud storage, and custom logo exports.',
  },
  cloud_limit: {
    title: 'Upgrade for unlimited cloud storage',
    subtitle:
      'Free accounts include 25 invoices, 5 clients, and 10 saved items in the cloud. Upgrade to Pro for unlimited records synced across all devices.',
  },
  team: {
    title: 'Collaborate with your team on Business',
    subtitle:
      'Invite up to 3 teammates out of the box (and add extra seats anytime) with Owner, Admin, Member, and read-only Accountant roles.',
  },
  general: {
    title: 'Upgrade your FreeInvoice workspace',
    subtitle:
      'Unlimited PDF exports, custom logos on every invoice, all 5 templates, and unlimited cloud sync.',
  },
};

const PRO_HIGHLIGHTS = [
  'Unlimited watermark-free vector PDF exports',
  'Custom business logo on every exported PDF',
  'Unlimited cloud invoices, clients & item library',
  'All 5 templates including Modern & Bold',
  'Priority email & WhatsApp invoice delivery (Stage 4)',
];

export function UpgradeModal({
  open,
  reason = 'general',
  mode,
  onClose,
}: UpgradeModalProps) {
  const [interval, setInterval] = useState<BillingInterval>('year');
  const [loadingPlan, setLoadingPlan] = useState<'pro' | 'business' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const copy = REASON_COPY[reason];

  const startCheckout = async (plan: 'pro' | 'business') => {
    if (mode === 'guest') {
      flushDraftInvoice();
      window.location.href = `/login?next=${encodeURIComponent(
        `/pricing?plan=${plan}&interval=${interval}`
      )}`;
      return;
    }

    setErrorMsg(null);
    setLoadingPlan(plan);
    try {
      const res = await fetch('/api/billing/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          plan,
          interval,
          ...(plan === 'business' ? { seats: 3 } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        setErrorMsg(data.message || 'Could not start checkout right now. Please try again.');
        setLoadingPlan(null);
        return;
      }
      window.location.href = data.url;
    } catch {
      setErrorMsg('Network error starting checkout. Please check your connection and try again.');
      setLoadingPlan(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upgrade-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white border border-gray-200 rounded-sm shadow-2xl max-w-lg w-full overflow-hidden">
        <div className="px-6 py-5 border-b border-gray-100 flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-sm">
              <Sparkles className="w-3 h-3" />
              <span>Pro &amp; Business Plans</span>
            </div>
            <h2 id="upgrade-modal-title" className="text-lg font-extrabold text-gray-900 tracking-tight">
              {copy.title}
            </h2>
            <p className="text-xs text-gray-600 leading-relaxed">{copy.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close upgrade dialog"
            className="p-1 text-gray-400 hover:text-gray-900 rounded-sm transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Billing Interval Toggle */}
          <div className="flex items-center justify-center">
            <div className="inline-flex items-center bg-gray-100 p-1 rounded-sm border border-gray-200 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setInterval('month')}
                className={`px-3 py-1.5 rounded-sm transition-colors cursor-pointer ${
                  interval === 'month'
                    ? 'bg-white text-gray-900 shadow-xs'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setInterval('year')}
                className={`px-3 py-1.5 rounded-sm transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                  interval === 'year'
                    ? 'bg-white text-gray-900 shadow-xs'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                <span>Yearly</span>
                <span className="px-1.5 py-0.5 text-[10px] font-bold bg-emerald-100 text-emerald-800 rounded-sm">
                  Save 20%
                </span>
              </button>
            </div>
          </div>

          {/* Pro Highlight Card */}
          <div className="border border-gray-900 rounded-sm p-4 bg-gray-50/50 space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-gray-900">Pro Plan</h3>
                <p className="text-[11px] text-gray-600">For freelancers &amp; solo businesses</p>
              </div>
              <div className="text-right">
                <div className="text-2xl font-extrabold text-gray-900">
                  {interval === 'year' ? '$8' : '$10'}
                  <span className="text-xs font-medium text-gray-500">/mo</span>
                </div>
                <p className="text-[10px] text-gray-500">
                  {interval === 'year' ? 'Billed $96/year' : 'Billed monthly'}
                </p>
              </div>
            </div>

            <ul className="space-y-1.5 text-xs text-gray-700">
              {PRO_HIGHLIGHTS.map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>

            <button
              type="button"
              disabled={loadingPlan !== null}
              onClick={() => void startCheckout('pro')}
              className="w-full py-2.5 px-4 bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold uppercase tracking-wider rounded-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
            >
              {loadingPlan === 'pro' ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Redirecting to Stripe...</span>
                </>
              ) : (
                <>
                  <span>
                    {mode === 'guest' ? 'Sign in & Upgrade to Pro' : 'Upgrade to Pro'}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          </div>

          {/* Business Team Option */}
          <div className="border border-gray-200 rounded-sm p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Users className="w-4 h-4 text-gray-700 shrink-0 mt-0.5" />
              <div className="text-xs">
                <p className="font-bold text-gray-900">
                  Need team seats? Business — {interval === 'year' ? '$192/yr' : '$19.99/mo'}
                </p>
                <p className="text-gray-600">
                  Includes 3 team seats + {interval === 'year' ? '$48/yr' : '$4.99/mo'} per extra seat, with roles &amp; shared cloud workspace.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={loadingPlan !== null}
              onClick={() => void startCheckout('business')}
              className="shrink-0 px-3 py-1.5 border border-gray-300 bg-white hover:bg-gray-50 text-gray-900 text-xs font-bold rounded-sm transition-colors disabled:opacity-60 cursor-pointer"
            >
              {loadingPlan === 'business' ? 'Opening...' : 'Choose Business'}
            </button>
          </div>

          {errorMsg && (
            <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-sm px-3 py-2">
              {errorMsg}
            </p>
          )}

          <div className="flex items-center justify-between text-[11px] text-gray-500 pt-1">
            <span>14-day money-back guarantee · Cancel anytime</span>
            <Link
              href="/pricing"
              onClick={onClose}
              className="font-semibold text-gray-900 hover:underline"
            >
              Compare all plans →
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
