'use client';

import React, { memo } from 'react';
import Link from 'next/link';
import { Invoice, BusinessProfile, PdfTemplateStyle, getProfileLogoSrc } from '../lib/types';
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

  return (
    <div
      className={`relative ${watermark ? 'preview-watermarked guest-preview' : ''} ${
        !logoOnExport ? 'preview-no-logo-export' : ''
      }`}
    >
      {showFreeLogoPill && (
        <Link
          href="/pricing"
          className="no-print absolute top-2.5 right-2.5 z-10 px-2 py-0.5 rounded-sm bg-amber-50/95 hover:bg-amber-100 border border-amber-300 text-amber-900 text-[10px] font-bold shadow-xs transition-colors"
        >
          Logo preview · Upgrade to Pro for PDF export →
        </Link>
      )}

      <InvoiceTemplateRenderer
        invoice={invoice}
        businessProfile={businessProfile}
        templateStyle={templateStyle || invoice.templateStyle}
        id={id}
      />

      {watermark && (
        <div
          aria-hidden="true"
          className="guest-watermark pointer-events-none absolute inset-0 overflow-hidden select-none"
        >
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="-rotate-30 text-5xl sm:text-6xl font-bold tracking-widest text-gray-900/[0.06] whitespace-nowrap">
              freeinvoice.live
            </span>
          </div>
          <div className="absolute bottom-3 left-0 right-0 text-center text-[10px] text-gray-500">
            Created with freeinvoice.live · Sign up free to remove this
          </div>
        </div>
      )}
    </div>
  );
});
