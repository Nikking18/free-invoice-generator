'use client';

import React, { memo, useMemo } from 'react';
import Link from 'next/link';
import { Invoice, BusinessProfile, PdfTemplateStyle, getProfileLogoSrc } from '../lib/types';
import { sanitizeISODate } from '../lib/invoiceDefaults';
import { InvoiceTemplateRenderer } from './InvoiceTemplateRenderer';

interface InvoicePreviewProps {
  invoice: Invoice;
  businessProfile: BusinessProfile;
  templateStyle?: PdfTemplateStyle;
  id?: string;
  /** Show the same guest watermark the downloaded PDF will carry. */
  watermark?: boolean;
  /** Whether custom logos are exported on PDFs (blocks Ctrl+P print bypass when false). */
  logoOnExport?: boolean;
}

export const InvoicePreview = memo(function InvoicePreview({
  invoice,
  businessProfile,
  templateStyle,
  id = 'printable-invoice',
  watermark = false,
  logoOnExport = false,
}: InvoicePreviewProps) {
  const hasLogo = Boolean(getProfileLogoSrc(businessProfile));
  const showFreeLogoPill = !watermark && !logoOnExport && hasLogo;

  // Guard empty or malformed dates so templates never render "Invalid Date" or rolled-over calendar dates
  const safeInvoice = useMemo<Invoice>(
    () => ({
      ...invoice,
      date: sanitizeISODate(invoice.date, '—'),
      dueDate: sanitizeISODate(invoice.dueDate, '—'),
      serviceDate: invoice.serviceDate ? sanitizeISODate(invoice.serviceDate, '') : '',
    }),
    [invoice]
  );

  return (
    <div
      className={`relative bg-white rounded-sm border border-slate-200/80 shadow-[0_12px_36px_-12px_rgba(15,23,42,0.16)] ${
        watermark ? 'preview-watermarked guest-preview' : ''
      } ${!logoOnExport ? 'preview-no-logo-export' : ''}`}
    >
      {showFreeLogoPill && (
        <Link
          href="/pricing"
          className="no-print absolute top-3 right-3 z-10 px-2.5 py-1 rounded-lg bg-amber-50/95 hover:bg-amber-100 border border-amber-200 text-amber-900 text-[11px] font-semibold shadow-xs transition-colors"
        >
          Logo preview · Upgrade to Pro for PDF export
        </Link>
      )}

      <InvoiceTemplateRenderer
        invoice={safeInvoice}
        businessProfile={businessProfile}
        templateStyle={templateStyle || safeInvoice.templateStyle}
        id={id}
      />

      {watermark && (
        <>
          <div
            aria-hidden="true"
            className="guest-watermark pointer-events-none absolute inset-0 overflow-hidden select-none"
          >
            <div className="absolute inset-0 flex items-center justify-center">
              <svg
                aria-hidden="true"
                focusable="false"
                viewBox="0 0 640 420"
                preserveAspectRatio="xMidYMid meet"
                className="w-full max-w-[640px] h-auto"
              >
                <text
                  x="320"
                  y="210"
                  textAnchor="middle"
                  dominantBaseline="central"
                  transform="rotate(-30 320 210)"
                  fill="#0F172A"
                  fillOpacity="0.045"
                  fontSize="56"
                  fontWeight="700"
                  letterSpacing="5.6"
                  fontFamily="inherit"
                >
                  freeinvoice.live
                </text>
              </svg>
            </div>
          </div>
          <div className="guest-watermark relative z-10 select-none border-t border-slate-100 bg-slate-50/80 px-4 py-2 text-center text-[11px] leading-snug text-slate-600">
            <span>Created with freeinvoice.live</span>
            <span className="no-print" aria-hidden="true">
              {' · '}
            </span>
            <Link
              href="/sign-up?reason=watermark_preview"
              className="no-print font-semibold text-emerald-700 hover:text-emerald-800 underline underline-offset-2"
            >
              Remove watermark free →
            </Link>
          </div>
        </>
      )}
    </div>
  );
});
