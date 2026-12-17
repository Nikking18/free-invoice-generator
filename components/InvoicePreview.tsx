'use client';

import React, { memo } from 'react';
import { Invoice, BusinessProfile, PdfTemplateStyle } from '../lib/types';
import { InvoiceTemplateRenderer } from './InvoiceTemplateRenderer';

interface InvoicePreviewProps {
  invoice: Invoice;
  businessProfile: BusinessProfile;
  templateStyle?: PdfTemplateStyle;
  id?: string;
  /** Show the same guest watermark the downloaded PDF will carry. */
  watermark?: boolean;
}

export const InvoicePreview = memo(function InvoicePreview({
  invoice,
  businessProfile,
  templateStyle,
  id = 'printable-invoice',
  watermark = false,
}: InvoicePreviewProps) {
  return (
    <div className={`relative ${watermark ? 'guest-preview' : ''}`}>
      <InvoiceTemplateRenderer
        invoice={invoice}
        businessProfile={businessProfile}
        templateStyle={templateStyle || invoice.templateStyle}
        id={id}
      />
      {watermark && (
        <div aria-hidden="true" className="guest-watermark pointer-events-none absolute inset-0 overflow-hidden select-none">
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
