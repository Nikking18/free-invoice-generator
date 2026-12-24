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

export const CompactTemplate = memo(function CompactTemplate({ invoice, businessProfile, id }: TemplateProps) {
  const { code: currencyCode, symbol: currencySymbol } = getInvoiceCurrency(invoice, businessProfile);
  const clientName = getSanitizedClientName(invoice.clientName);
  const logoSrc = getProfileLogoSrc(businessProfile);
  const safePayLink = getSafePaymentLink(invoice.paymentLink);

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

  return (
    <div
      id={id}
      className="bg-white p-3.5 sm:p-8 text-slate-900 font-sans text-xs w-full max-w-[800px] min-h-[1040px] mx-auto flex flex-col justify-between"
      style={{ boxSizing: 'border-box' }}
    >
      <div>
        {/* Dense B2B Header */}
        <div className="flex flex-col sm:flex-row justify-between items-start pb-4 border-b border-slate-200 gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {logoSrc ? (
              <img
                src={logoSrc}
                alt="Business Logo"
                className="max-h-11 object-contain shrink-0"
              />
            ) : (
              <div className="w-9 h-9 bg-slate-900 text-white flex items-center justify-center font-bold text-sm rounded-lg shrink-0">
                {(businessProfile.name || 'I')[0]?.toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900 tracking-tight truncate">
                {businessProfile.name || 'Your Business Name'}
              </p>
              <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500 mt-0.5">
                {businessProfile.email && <span>{businessProfile.email}</span>}
                {businessProfile.website && <span>· {businessProfile.website}</span>}
              </div>
            </div>
          </div>

          <div className="sm:text-right flex sm:flex-col items-center sm:items-end justify-between w-full sm:w-auto gap-2 shrink-0">
            <div>
              <h2 className="text-lg font-bold uppercase tracking-wider text-slate-900 leading-none">
                {docLabels.title}
              </h2>
              <p className="text-xs font-mono font-semibold text-slate-700 mt-1 tabular-nums">
                #{invoice.invoiceNumber || 'INV-0000'}
              </p>
            </div>
            <span className="inline-block px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider border border-slate-200 bg-slate-100 text-slate-700 rounded">
              {invoice.status}
            </span>
          </div>
        </div>

        {/* Structured 3-Column Metadata Grid */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 py-4 border-b border-slate-200 text-xs">
          {/* From */}
          <div className="col-span-1 md:col-span-4 border border-slate-200 p-3 bg-slate-50/70 rounded-lg space-y-1">
            <p className="text-[9px] uppercase font-semibold text-slate-500 tracking-wider pb-1 border-b border-slate-200">
              From
            </p>
            <p className="font-semibold text-slate-900 text-xs">{businessProfile.name || 'Seller'}</p>
            {businessProfile.ownerName && <p className="text-[11px] text-slate-600">Attn: {businessProfile.ownerName}</p>}
            {businessProfile.address && (
              <p className="text-slate-600 whitespace-pre-line text-[11px] leading-relaxed">{businessProfile.address}</p>
            )}
            {businessProfile.phone && <p className="text-slate-600 text-[11px]">{businessProfile.phone}</p>}
            {businessProfile.taxId && (
              <p className="text-slate-500 font-mono text-[10px] pt-0.5">Tax ID: {businessProfile.taxId}</p>
            )}
          </div>

          {/* Bill To */}
          <div className="col-span-1 md:col-span-4 border border-slate-200 p-3 bg-slate-50/70 rounded-lg space-y-1">
            <p className="text-[9px] uppercase font-semibold text-slate-500 tracking-wider pb-1 border-b border-slate-200">
              {labels.billTo}
            </p>
            {clientName ? (
              <p className="font-semibold text-slate-900 text-xs">{clientName}</p>
            ) : (
              <p className="text-slate-500 italic font-medium text-xs">{labels.noClient}</p>
            )}
            {invoice.clientCompany && <p className="font-medium text-slate-800 text-[11px]">{invoice.clientCompany}</p>}
            {invoice.clientAddress && (
              <p className="text-slate-600 whitespace-pre-line text-[11px] leading-relaxed">{invoice.clientAddress}</p>
            )}
            {invoice.clientEmail && <p className="text-slate-600 text-[11px] break-all">{invoice.clientEmail}</p>}
            {invoice.clientPhone && <p className="text-slate-600 text-[11px]">{invoice.clientPhone}</p>}
            {invoice.clientTaxId && (
              <p className="text-slate-500 font-mono text-[10px]">
                {labels.clientTaxId}: {invoice.clientTaxId}
              </p>
            )}
          </div>

          {/* Details */}
          <div className="col-span-1 md:col-span-4 border border-slate-200 p-3 bg-slate-50/70 rounded-lg space-y-1.5">
            <p className="text-[9px] uppercase font-semibold text-slate-500 tracking-wider pb-1 border-b border-slate-200">
              Details
            </p>
            <div className="space-y-1 text-[11px]">
              <div className="flex justify-between items-baseline gap-2 border-b border-slate-200/70 pb-1">
                <span className="text-[10px] font-medium text-slate-500 shrink-0">{labels.dateIssued}</span>
                <span className="font-medium text-slate-900 text-right tabular-nums whitespace-nowrap">
                  {formatDate(invoice.date)}
                </span>
              </div>
              {(invoice.documentType !== 'receipt' || invoice.dueDate) && (
                <div className="flex justify-between items-baseline gap-2 border-b border-slate-200/70 pb-1">
                  <span className="text-[10px] font-medium text-slate-500 shrink-0">{docLabels.dateDue}</span>
                  <span className="font-semibold text-slate-900 text-right tabular-nums whitespace-nowrap">
                    {formatDate(invoice.dueDate)}
                  </span>
                </div>
              )}
              {invoice.serviceDate && (
                <div className="flex justify-between items-baseline gap-2 border-b border-slate-200/70 pb-1">
                  <span className="text-[10px] font-medium text-slate-500 shrink-0">{docLabels.serviceDate}</span>
                  <span className="font-medium text-slate-900 text-right tabular-nums whitespace-nowrap">
                    {formatDate(invoice.serviceDate)}
                  </span>
                </div>
              )}
              {invoice.paymentTerms && (
                <div className="flex justify-between items-baseline gap-2 border-b border-slate-200/70 pb-1">
                  <span className="text-[10px] font-medium text-slate-500 shrink-0">{labels.terms}</span>
                  <span className="text-slate-700 text-right whitespace-nowrap">{invoice.paymentTerms}</span>
                </div>
              )}
              {invoice.projectTitle && (
                <div className="flex justify-between items-baseline gap-2 border-b border-slate-200/70 pb-1">
                  <span className="text-[10px] font-medium text-slate-500 shrink-0">{labels.project}</span>
                  <span className="font-medium text-slate-900 text-right">{invoice.projectTitle}</span>
                </div>
              )}
              {invoice.poNumber && (
                <div className="flex justify-between items-baseline gap-2">
                  <span className="text-[10px] font-medium text-slate-500 shrink-0">{labels.poNumber}</span>
                  <span className="font-mono font-semibold text-slate-900 text-right tabular-nums whitespace-nowrap">
                    {invoice.poNumber}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Dense B2B Ledger Table */}
        <div className="py-4 overflow-x-auto">
          <table className="w-full text-left text-[11px] sm:text-xs border border-slate-200 rounded-lg overflow-hidden border-collapse">
            <thead>
              <tr className="bg-slate-100 border-b border-slate-200 text-slate-700 uppercase text-[9px] sm:text-[10px] tracking-wider font-semibold">
                <th className="py-2 px-1.5 sm:px-3 border-r border-slate-200">{labels.description}</th>
                <th className="py-2 px-1.5 sm:px-2 text-center border-r border-slate-200 sm:w-20 whitespace-nowrap">{labels.qty}</th>
                <th className="py-2 px-1.5 sm:px-3 text-right border-r border-slate-200 sm:w-24 whitespace-nowrap">{labels.price}</th>
                <th className="py-2 px-1.5 sm:px-3 text-right sm:w-28 whitespace-nowrap">{labels.amount}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {invoice.lineItems.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-slate-500 italic">
                    {labels.noItems}
                  </td>
                </tr>
              ) : (
                invoice.lineItems.map((item, idx) => {
                  const lineTotal = calculateLineItemTotal(item, currencyCode);
                  return (
                    <tr
                      key={item.id || idx}
                      className="divide-x divide-slate-200 even:bg-slate-50/40"
                      style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}
                    >
                      <td className="py-2 px-1.5 sm:px-3 font-medium text-slate-900">
                        {item.description || 'Item'}
                        {item.discount > 0 && (
                          <span className="block text-[10px] font-normal text-emerald-700 tabular-nums">
                            {labels.discount}: -{formatCurrency(item.discount, currencyCode, currencySymbol)}
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-1.5 sm:px-2 text-center text-slate-600 font-mono tabular-nums text-[10px] sm:text-[11px] whitespace-nowrap">
                        {item.quantity} {formatUnitLabel(item.quantity, item.unitType)}
                      </td>
                      <td className="py-2 px-1.5 sm:px-3 text-right text-slate-600 font-mono tabular-nums whitespace-nowrap">
                        {formatCurrency(item.unitPrice, currencyCode, currencySymbol)}
                      </td>
                      <td className="py-2 px-1.5 sm:px-3 text-right font-semibold text-slate-900 font-mono tabular-nums whitespace-nowrap">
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

      {/* Footer & Totals */}
      <div style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}>
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 pt-4 border-t border-slate-200 text-xs">
          <div className="col-span-1 md:col-span-7 space-y-2.5">
            {invoice.reverseCharge ? (
              <div className="p-3 bg-slate-50/70 border border-slate-300 rounded-lg">
                <p className="text-[9px] uppercase font-semibold tracking-wider text-slate-700 mb-1">
                  VAT / Tax Notice
                </p>
                <p className="text-slate-900 font-semibold text-[11px] leading-relaxed">
                  {getReverseChargeNotice(lang)}
                </p>
              </div>
            ) : invoice.smallBusinessExempt ? (
              <div className="p-3 bg-slate-50/70 border border-slate-300 rounded-lg">
                <p className="text-[9px] uppercase font-semibold tracking-wider text-slate-700 mb-1">
                  VAT / Tax Notice
                </p>
                <p className="text-slate-900 font-semibold text-[11px] leading-relaxed">
                  {getSmallBusinessNotice(lang)}
                </p>
              </div>
            ) : null}
            {invoice.notes && (
              <div className="p-3 bg-slate-50/70 border border-slate-200 rounded-lg">
                <p className="text-[9px] uppercase font-semibold tracking-wider text-slate-500 mb-1">
                  {labels.notes}
                </p>
                <p className="text-slate-700 whitespace-pre-line text-[11px] leading-relaxed">
                  {invoice.notes}
                </p>
              </div>
            )}
            {invoice.paymentInstructions && (
              <div className="p-3 bg-slate-50/70 border border-slate-200 rounded-lg">
                <p className="text-[9px] uppercase font-semibold tracking-wider text-slate-500 mb-1">
                  {labels.paymentInstructions}
                </p>
                <p className="text-slate-700 whitespace-pre-line text-[11px] leading-relaxed">
                  {invoice.paymentInstructions}
                </p>
              </div>
            )}
            {safePayLink && (
              <div className="p-3 bg-emerald-50/60 border border-emerald-200 rounded-lg">
                <p className="text-[9px] uppercase font-semibold tracking-wider text-emerald-700 mb-1">
                  Pay Online
                </p>
                <a
                  href={safePayLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[11px] font-medium text-emerald-800 underline break-all"
                >
                  {safePayLink}
                </a>
              </div>
            )}
            {invoice.terms && (
              <div className="p-3 bg-slate-50/70 border border-slate-200 rounded-lg">
                <p className="text-[9px] uppercase font-semibold tracking-wider text-slate-500 mb-1">
                  {labels.termsConditions}
                </p>
                <p className="text-slate-600 whitespace-pre-line text-[11px] leading-relaxed">
                  {invoice.terms}
                </p>
              </div>
            )}
          </div>

          <div className="col-span-1 md:col-span-5 border border-slate-200 p-4 bg-slate-50/80 rounded-lg space-y-2 text-xs self-start">
            <div className="flex justify-between text-slate-600">
              <span>{labels.subtotal}</span>
              <span className="font-mono tabular-nums text-slate-900">
                {formatCurrency(totals.subtotal, currencyCode, currencySymbol)}
              </span>
            </div>

            {totals.discountTotal > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>{labels.discount}</span>
                <span className="font-mono tabular-nums">
                  -{formatCurrency(totals.discountTotal, currencyCode, currencySymbol)}
                </span>
              </div>
            )}

            {invoice.reverseCharge ? (
              <div className="flex justify-between text-slate-600">
                <span>Reverse charge</span>
                <span className="font-mono tabular-nums text-slate-900">0%</span>
              </div>
            ) : invoice.smallBusinessExempt ? (
              <div className="flex justify-between text-slate-600">
                <span>{lang === 'de' ? '§19 UStG' : 'VAT exempt'}</span>
                <span className="font-mono tabular-nums text-slate-900">0%</span>
              </div>
            ) : (
              <>
                {invoice.taxRate > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>
                      {labels.tax} ({invoice.taxRate}%)
                      {invoice.taxMode === 'inclusive' ? ' (Tax Included)' : ''}
                    </span>
                    <span className="font-mono tabular-nums text-slate-900">
                      {formatCurrency(totals.taxTotal, currencyCode, currencySymbol)}
                    </span>
                  </div>
                )}
                {(invoice.secondaryTaxRate ?? 0) > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>
                      {getSecondaryTaxLabel(invoice.secondaryTaxLabel)} ({invoice.secondaryTaxRate}%)
                      {invoice.taxMode === 'inclusive' ? ' (Tax Included)' : ''}
                    </span>
                    <span className="font-mono tabular-nums text-slate-900">
                      {formatCurrency(secondaryTaxTotal, currencyCode, currencySymbol)}
                    </span>
                  </div>
                )}
              </>
            )}

            {invoice.shippingFee > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>{labels.shipping}</span>
                <span className="font-mono tabular-nums text-slate-900">
                  {formatCurrency(invoice.shippingFee, currencyCode, currencySymbol)}
                </span>
              </div>
            )}

            <div className="pt-2 border-t border-slate-900 flex justify-between items-baseline font-bold text-sm text-slate-900">
              <span>{labels.total}</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(totals.grandTotal, currencyCode, currencySymbol)}
              </span>
            </div>

            {withholdingTaxTotal > 0 && (
              <>
                <div className="flex justify-between text-slate-600 text-[11px]">
                  <span>Withholding Tax ({withholdingPctLabel}%)</span>
                  <span className="font-mono tabular-nums">
                    -{formatCurrency(withholdingTaxTotal, currencyCode, currencySymbol)}
                  </span>
                </div>
                <div className="pt-2 border-t border-slate-300 flex justify-between items-baseline font-bold text-sm text-slate-900">
                  <span>Net Payable</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(netPayable, currencyCode, currencySymbol)}
                  </span>
                </div>
              </>
            )}

            {paidAmount > 0 && (
              <div className="flex justify-between text-slate-600 text-[11px]">
                <span>{labels.amountPaid}</span>
                <span className="font-mono tabular-nums">
                  -{formatCurrency(paidAmount, currencyCode, currencySymbol)}
                </span>
              </div>
            )}

            {totals.balanceDue !== netPayable && (
              <div className="pt-2 border-t border-slate-300 flex justify-between items-baseline font-bold text-sm text-slate-900">
                <span>{labels.balanceDue}</span>
                <span className="font-mono tabular-nums">
                  {formatCurrency(totals.balanceDue, currencyCode, currencySymbol)}
                </span>
              </div>
            )}
          </div>
        </div>

        {invoice.estimateApprovedAt && (
          <div className="mt-4 p-3 border border-emerald-200 bg-emerald-50/70 rounded-lg">
            <p className="text-[9px] uppercase tracking-wider font-semibold text-emerald-800 mb-1">
              Approved &amp; Signed
            </p>
            {invoice.estimateSignatureType === 'drawn' &&
            invoice.estimateSignatureData &&
            /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/i.test(invoice.estimateSignatureData) ? (
              <img
                src={invoice.estimateSignatureData}
                alt="Client Signature"
                className="max-h-12 max-w-[200px] object-contain my-1"
              />
            ) : (
              (invoice.estimateSignatureData || invoice.estimateApprovedBy) && (
                <p className="text-sm font-serif italic text-slate-900 my-1">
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
