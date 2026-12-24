/* eslint-disable @next/next/no-img-element */
'use client';

import { useMemo, memo } from 'react';
import { Invoice, BusinessProfile, getProfileLogoSrc } from '../../lib/types';
import {
  formatCurrency,
  formatDate,
  calculateLineItemTotal,
  calculateInvoiceTotals,
  getInvoiceCurrency,
  getDocumentLabels,
  getReverseChargeNotice,
  getSecondaryTaxLabel,
  getSmallBusinessNotice,
} from '../../lib/calculations';
import { getSanitizedClientName, formatUnitLabel } from '../../lib/utils';
import { INVOICE_LABELS } from '../../lib/i18n/translations';
import { formatSafeDateTime } from '../../lib/invoiceDefaults';

interface TemplateProps {
  invoice: Invoice;
  businessProfile: BusinessProfile;
  id?: string;
}

function getSafePaymentLink(raw?: string): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    return u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'upi:' ? trimmed : null;
  } catch {
    return null;
  }
}

export const ModernTemplate = memo(function ModernTemplate({ invoice, businessProfile, id }: TemplateProps) {
  const { code: currencyCode, symbol: currencySymbol } = getInvoiceCurrency(invoice, businessProfile);
  const clientName = getSanitizedClientName(invoice.clientName);
  const logoSrc = getProfileLogoSrc(businessProfile);
  const safePayLink = getSafePaymentLink(invoice.paymentLink);

  const accent =
    businessProfile.brandAccentColor && /^#[0-9a-fA-F]{6}$/.test(businessProfile.brandAccentColor)
      ? businessProfile.brandAccentColor
      : '#047857';

  const lang = invoice.invoiceLanguage || businessProfile.defaultInvoiceLanguage || 'en';
  const labels = INVOICE_LABELS[lang] || INVOICE_LABELS.en;
  const docLabels = getDocumentLabels(invoice.documentType, lang, labels);

  const totals = useMemo(() => {
    return calculateInvoiceTotals(
      invoice.lineItems,
      invoice.invoiceDiscountType,
      invoice.invoiceDiscountValue,
      invoice.taxRate,
      invoice.shippingFee,
      invoice.amountPaid,
      invoice.status,
      currencyCode,
      {
        reverseCharge: invoice.reverseCharge,
        smallBusinessExempt: invoice.smallBusinessExempt,
        secondaryTaxRate: invoice.secondaryTaxRate,
        taxInclusive: invoice.taxMode === 'inclusive',
        withholdingTaxRate: (invoice.withholdingRateBps ?? 0) / 100,
      }
    );
  }, [
    invoice.lineItems,
    invoice.invoiceDiscountType,
    invoice.invoiceDiscountValue,
    invoice.taxRate,
    invoice.shippingFee,
    invoice.amountPaid,
    invoice.status,
    currencyCode,
    invoice.reverseCharge,
    invoice.smallBusinessExempt,
    invoice.secondaryTaxRate,
    invoice.taxMode,
    invoice.withholdingRateBps,
  ]);
  const secondaryTaxTotal = totals.secondaryTaxTotal ?? 0;
  const withholdingTaxTotal = totals.withholdingTaxTotal ?? 0;
  const netPayable = totals.netPayable ?? totals.grandTotal;
  const withholdingPctLabel = ((invoice.withholdingRateBps ?? 0) / 100)
    .toFixed(2)
    .replace(/\.00$/, '');

  const paidAmount = Math.max(0, netPayable - totals.balanceDue);

  const getStatusBadgeStyle = (status: string) => {
    switch (status) {
      case 'Paid':
        return 'bg-emerald-50 text-emerald-800 border-emerald-200';
      case 'Overdue':
        return 'bg-rose-50 text-rose-800 border-rose-200';
      case 'Viewed':
        return 'bg-sky-50 text-sky-800 border-sky-200';
      case 'Sent':
        return 'bg-slate-100 text-slate-700 border-slate-200';
      case 'Cancelled':
        return 'bg-slate-100 text-slate-500 border-slate-200';
      default:
        return 'bg-amber-50 text-amber-800 border-amber-200';
    }
  };

  return (
    <div
      id={id}
      className="bg-white text-slate-900 font-sans text-xs w-full max-w-[800px] min-h-[1040px] mx-auto flex flex-col justify-between overflow-hidden"
      style={{ boxSizing: 'border-box' }}
    >
      <div>
        {/* Brand Accent Top Bar */}
        <div className="h-1.5 w-full" style={{ backgroundColor: accent }} />

        <div className="p-4 sm:p-10 pb-0">
          {/* Header */}
          <div className="flex flex-col sm:flex-row justify-between items-start gap-6 pb-7 border-b border-slate-200">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <p className="text-2xl sm:text-3xl font-bold tracking-tight" style={{ color: accent }}>
                  {docLabels.title}
                </p>
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 text-[10px] font-semibold border rounded-full uppercase tracking-wider ${getStatusBadgeStyle(
                    invoice.status
                  )}`}
                >
                  {invoice.status}
                </span>
              </div>
              <p className="text-xs font-mono font-semibold text-slate-500 tabular-nums">
                #{invoice.invoiceNumber || 'INV-0000'}
              </p>
            </div>

            <div className="sm:text-right space-y-1 max-w-[260px]">
              {logoSrc ? (
                <div className="sm:ml-auto mb-2 max-h-14 max-w-[170px] overflow-hidden">
                  <img
                    src={logoSrc}
                    alt="Business Logo"
                    className="max-h-14 object-contain sm:ml-auto"
                  />
                </div>
              ) : (
                <p className="font-bold text-sm text-slate-900 tracking-tight">
                  {businessProfile.name || 'Your Business Name'}
                </p>
              )}

              <div className="text-[11px] text-slate-500 space-y-0.5 leading-relaxed">
                {logoSrc && businessProfile.name && (
                  <p className="font-semibold text-slate-800">{businessProfile.name}</p>
                )}
                {businessProfile.ownerName && <p>Attn: {businessProfile.ownerName}</p>}
                {businessProfile.address && <p className="whitespace-pre-line">{businessProfile.address}</p>}
                {businessProfile.email && <p>{businessProfile.email}</p>}
                {businessProfile.phone && <p>{businessProfile.phone}</p>}
                {businessProfile.taxId && <p className="font-mono text-[10px]">Tax ID: {businessProfile.taxId}</p>}
              </div>
            </div>
          </div>

          {/* Bill To & Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 py-7 border-b border-slate-100 text-xs">
            <div>
              <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500 mb-2">
                {labels.billTo}
              </p>
              <div className="space-y-0.5 text-slate-700">
                {clientName ? (
                  <p className="font-semibold text-sm text-slate-900">{clientName}</p>
                ) : (
                  <p className="font-medium text-xs text-slate-500 italic">{labels.noClient}</p>
                )}
                {invoice.clientCompany && <p className="font-medium text-slate-800">{invoice.clientCompany}</p>}
                {invoice.clientAddress && (
                  <p className="whitespace-pre-line text-slate-500 text-[11px] leading-relaxed">
                    {invoice.clientAddress}
                  </p>
                )}
                {invoice.clientEmail && <p className="text-[11px] text-slate-600">{invoice.clientEmail}</p>}
                {invoice.clientPhone && <p className="text-[11px] text-slate-600">{invoice.clientPhone}</p>}
                {invoice.clientTaxId && (
                  <p className="text-[11px] font-mono text-slate-500">
                    {labels.clientTaxId}: {invoice.clientTaxId}
                  </p>
                )}
              </div>
            </div>

            <div className="sm:text-right grid grid-cols-2 sm:grid-cols-1 gap-2.5 sm:space-y-2">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                  {labels.dateIssued}
                </p>
                <p className="text-xs font-medium text-slate-900 tabular-nums mt-0.5">
                  {formatDate(invoice.date)}
                </p>
              </div>
              {(invoice.documentType !== 'receipt' || invoice.dueDate) && (
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                    {docLabels.dateDue}
                  </p>
                  <p className="text-xs font-semibold text-slate-900 tabular-nums mt-0.5">
                    {formatDate(invoice.dueDate)}
                  </p>
                </div>
              )}
              {invoice.serviceDate && (
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                    {docLabels.serviceDate}
                  </p>
                  <p className="text-xs font-medium text-slate-900 tabular-nums mt-0.5">
                    {formatDate(invoice.serviceDate)}
                  </p>
                </div>
              )}
              {invoice.paymentTerms && (
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                    {labels.terms}
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5">{invoice.paymentTerms}</p>
                </div>
              )}
              {(invoice.projectTitle || invoice.poNumber) && (
                <div className="col-span-2 sm:col-span-1 pt-2 border-t border-slate-100 space-y-0.5">
                  {invoice.projectTitle && (
                    <p className="font-medium text-slate-800">{invoice.projectTitle}</p>
                  )}
                  {invoice.poNumber && (
                    <p className="text-slate-500 font-mono text-[11px] tabular-nums">
                      {labels.poNumber}: {invoice.poNumber}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Line Items */}
          <div className="py-5 sm:py-6 overflow-x-auto">
            <table className="w-full text-left text-[11px] sm:text-xs border-collapse">
              <thead>
                <tr
                  className="text-slate-700 uppercase text-[9px] sm:text-[10px] tracking-wider font-semibold border-b-2"
                  style={{ borderBottomColor: accent }}
                >
                  <th className="py-2 sm:py-2.5 px-1.5 sm:px-2">{labels.description}</th>
                  <th className="py-2 sm:py-2.5 px-1.5 sm:px-2 text-center sm:w-24 whitespace-nowrap">{labels.qty}</th>
                  <th className="py-2 sm:py-2.5 px-1.5 sm:px-2 text-right sm:w-28 whitespace-nowrap">{labels.price}</th>
                  <th className="py-2 sm:py-2.5 px-1.5 sm:px-2 text-right sm:w-28 whitespace-nowrap">{labels.amount}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoice.lineItems.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-500 italic">
                      {labels.noItems}
                    </td>
                  </tr>
                ) : (
                  invoice.lineItems.map((item, idx) => {
                    const lineTotal = calculateLineItemTotal(item, currencyCode);
                    return (
                      <tr key={item.id || idx} style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}>
                        <td className="py-2.5 sm:py-3 px-1.5 sm:px-2 pr-2 sm:pr-4">
                          <p className="font-semibold text-slate-900">{item.description || 'Item'}</p>
                          {item.discount > 0 && (
                            <span className="block text-[10px] font-normal text-emerald-700 mt-0.5 tabular-nums">
                              {labels.discount}: -{formatCurrency(item.discount, currencyCode, currencySymbol)}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 sm:py-3 px-1.5 sm:px-2 text-center text-slate-600 font-mono tabular-nums text-[10px] sm:text-[11px] whitespace-nowrap">
                          {item.quantity}{' '}
                          <span className="text-[9px] sm:text-[10px] text-slate-500 font-sans uppercase">{formatUnitLabel(item.quantity, item.unitType)}</span>
                        </td>
                        <td className="py-2.5 sm:py-3 px-1.5 sm:px-2 text-right text-slate-600 font-mono tabular-nums whitespace-nowrap">
                          {formatCurrency(item.unitPrice, currencyCode, currencySymbol)}
                        </td>
                        <td className="py-2.5 sm:py-3 px-1.5 sm:px-2 text-right font-semibold text-slate-900 font-mono tabular-nums whitespace-nowrap">
                          {formatCurrency(lineTotal, currencyCode, currencySymbol)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Soft Tinted Totals Panel & Notes */}
      <div className="p-4 sm:p-10 pt-0" style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}>
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-6 pt-6 border-t border-slate-200 text-xs">
          <div className="sm:col-span-7 space-y-3.5">
            {invoice.reverseCharge ? (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-300">
                <p className="text-[10px] uppercase tracking-wider text-slate-700 font-semibold mb-1">
                  VAT / Tax Notice
                </p>
                <p className="text-slate-900 font-semibold leading-relaxed text-[11px]">
                  {getReverseChargeNotice(lang)}
                </p>
              </div>
            ) : invoice.smallBusinessExempt ? (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-300">
                <p className="text-[10px] uppercase tracking-wider text-slate-700 font-semibold mb-1">
                  VAT / Tax Notice
                </p>
                <p className="text-slate-900 font-semibold leading-relaxed text-[11px]">
                  {getSmallBusinessNotice(lang)}
                </p>
              </div>
            ) : null}
            {invoice.notes && (
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold mb-1">
                  {labels.notes}
                </p>
                <p className="text-slate-600 whitespace-pre-line leading-relaxed text-[11px]">
                  {invoice.notes}
                </p>
              </div>
            )}

            {invoice.paymentInstructions && (
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold mb-1">
                  {labels.paymentInstructions}
                </p>
                <p className="text-slate-600 whitespace-pre-line leading-relaxed text-[11px]">
                  {invoice.paymentInstructions}
                </p>
              </div>
            )}

            {safePayLink && (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-[10px] uppercase tracking-wider font-semibold mb-1" style={{ color: accent }}>
                  Pay Online
                </p>
                <a
                  href={safePayLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[11px] font-medium underline break-all"
                  style={{ color: accent }}
                >
                  {safePayLink}
                </a>
              </div>
            )}

            {invoice.terms && (
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold mb-1">
                  {labels.termsConditions}
                </p>
                <p className="text-slate-500 text-[11px] whitespace-pre-line leading-relaxed">
                  {invoice.terms}
                </p>
              </div>
            )}
          </div>

          <div
            className="sm:col-span-5 rounded-xl bg-slate-50/90 border border-slate-200 p-4 space-y-2 self-start"
            style={{ borderTopWidth: '3px', borderTopColor: accent }}
          >
            <div className="flex justify-between text-slate-500 text-xs">
              <span>{labels.subtotal}</span>
              <span className="font-mono tabular-nums font-medium text-slate-900">
                {formatCurrency(totals.subtotal, currencyCode, currencySymbol)}
              </span>
            </div>

            {totals.discountTotal > 0 && (
              <div className="flex justify-between text-emerald-700 text-xs">
                <span>{labels.discount}</span>
                <span className="font-mono tabular-nums font-medium">
                  -{formatCurrency(totals.discountTotal, currencyCode, currencySymbol)}
                </span>
              </div>
            )}

            {invoice.reverseCharge ? (
              <div className="flex justify-between text-slate-500 text-xs">
                <span>Reverse charge</span>
                <span className="font-mono tabular-nums font-medium text-slate-900">0%</span>
              </div>
            ) : invoice.smallBusinessExempt ? (
              <div className="flex justify-between text-slate-500 text-xs">
                <span>{lang === 'de' ? '§19 UStG' : 'VAT exempt'}</span>
                <span className="font-mono tabular-nums font-medium text-slate-900">0%</span>
              </div>
            ) : (
              <>
                {invoice.taxRate > 0 && (
                  <div className="flex justify-between text-slate-500 text-xs">
                    <span>
                      {labels.tax} ({invoice.taxRate}%)
                      {invoice.taxMode === 'inclusive' ? ' (Tax Included)' : ''}
                    </span>
                    <span className="font-mono tabular-nums font-medium text-slate-900">
                      {formatCurrency(totals.taxTotal, currencyCode, currencySymbol)}
                    </span>
                  </div>
                )}
                {(invoice.secondaryTaxRate ?? 0) > 0 && (
                  <div className="flex justify-between text-slate-500 text-xs">
                    <span>
                      {getSecondaryTaxLabel(invoice.secondaryTaxLabel)} ({invoice.secondaryTaxRate}%)
                      {invoice.taxMode === 'inclusive' ? ' (Tax Included)' : ''}
                    </span>
                    <span className="font-mono tabular-nums font-medium text-slate-900">
                      {formatCurrency(secondaryTaxTotal, currencyCode, currencySymbol)}
                    </span>
                  </div>
                )}
              </>
            )}

            {invoice.shippingFee > 0 && (
              <div className="flex justify-between text-slate-500 text-xs">
                <span>{labels.shipping}</span>
                <span className="font-mono tabular-nums font-medium text-slate-900">
                  {formatCurrency(invoice.shippingFee, currencyCode, currencySymbol)}
                </span>
              </div>
            )}

            <div className="pt-2.5 border-t border-slate-200 flex justify-between items-baseline font-bold text-sm text-slate-900">
              <span>{labels.total}</span>
              <span className="font-mono tabular-nums text-base" style={{ color: accent }}>
                {formatCurrency(totals.grandTotal, currencyCode, currencySymbol)}
              </span>
            </div>

            {withholdingTaxTotal > 0 && (
              <>
                <div className="flex justify-between text-slate-600 text-[11px] pt-0.5">
                  <span>Withholding Tax ({withholdingPctLabel}%)</span>
                  <span className="font-mono tabular-nums">
                    -{formatCurrency(withholdingTaxTotal, currencyCode, currencySymbol)}
                  </span>
                </div>
                <div className="pt-2 border-t border-slate-200 flex justify-between items-baseline font-bold text-sm text-slate-900">
                  <span>Net Payable</span>
                  <span className="font-mono tabular-nums text-base" style={{ color: accent }}>
                    {formatCurrency(netPayable, currencyCode, currencySymbol)}
                  </span>
                </div>
              </>
            )}

            {paidAmount > 0 && (
              <div className="flex justify-between text-slate-600 text-[11px] pt-0.5">
                <span>{labels.amountPaid}</span>
                <span className="font-mono tabular-nums">
                  -{formatCurrency(paidAmount, currencyCode, currencySymbol)}
                </span>
              </div>
            )}

            {totals.balanceDue !== netPayable && (
              <div className="pt-2 border-t border-slate-200 flex justify-between items-baseline font-bold text-sm text-slate-900">
                <span>{labels.balanceDue}</span>
                <span className="font-mono tabular-nums text-base text-slate-900">
                  {formatCurrency(totals.balanceDue, currencyCode, currencySymbol)}
                </span>
              </div>
            )}
          </div>
        </div>

        {invoice.estimateApprovedAt && (
          <div className="mt-5 p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/70">
            <p className="text-[10px] uppercase tracking-wider font-semibold text-emerald-800 mb-1">
              Approved &amp; Signed
            </p>
            {invoice.estimateSignatureType === 'drawn' &&
            invoice.estimateSignatureData &&
            /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/i.test(invoice.estimateSignatureData) ? (
              <img
                src={invoice.estimateSignatureData}
                alt="Client Signature"
                className="max-h-14 max-w-[220px] object-contain my-1.5"
              />
            ) : (
              (invoice.estimateSignatureData || invoice.estimateApprovedBy) && (
                <p className="text-base font-serif italic text-slate-900 my-1">
                  {invoice.estimateSignatureData || invoice.estimateApprovedBy}
                </p>
              )
            )}
            <p className="text-[11px] text-slate-700">
              Signed by <strong>{invoice.estimateApprovedBy || 'Client'}</strong>
              {invoice.estimateSignerTitle ? ` (${invoice.estimateSignerTitle})` : ''} ·{' '}
              {formatSafeDateTime(invoice.estimateApprovedAt, invoice.estimateApprovedAt)}
            </p>
          </div>
        )}
      </div>
    </div>
  );
});
