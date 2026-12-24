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

export const ClassicTemplate = memo(function ClassicTemplate({ invoice, businessProfile, id }: TemplateProps) {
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
      className="bg-white p-4 sm:p-11 text-slate-900 font-sans text-xs w-full max-w-[800px] min-h-[1040px] mx-auto flex flex-col justify-between"
      style={{ boxSizing: 'border-box' }}
    >
      <div>
        {/* Editorial Serif Letterhead */}
        <div className="border-b-2 border-slate-900 pb-6 flex flex-col sm:flex-row justify-between items-start gap-5">
          <div className="space-y-1.5 min-w-0">
            {logoSrc ? (
              <img
                src={logoSrc}
                alt="Business Logo"
                className="max-h-14 object-contain mb-2"
              />
            ) : (
              <p className="text-2xl sm:text-[26px] font-serif text-slate-900 tracking-tight leading-tight">
                {businessProfile.name || 'Your Business Name'}
              </p>
            )}

            <div className="text-[11px] text-slate-600 space-y-0.5 leading-relaxed">
              {logoSrc && businessProfile.name && (
                <p className="font-semibold text-slate-900">{businessProfile.name}</p>
              )}
              {businessProfile.ownerName && <p>Attn: {businessProfile.ownerName}</p>}
              {businessProfile.address && <p className="whitespace-pre-line">{businessProfile.address}</p>}
              {businessProfile.email && <p>{businessProfile.email}</p>}
              {businessProfile.phone && <p>{businessProfile.phone}</p>}
              {businessProfile.website && <p>{businessProfile.website}</p>}
              {businessProfile.taxId && (
                <p className="font-mono text-[10px] text-slate-500 pt-0.5">
                  Tax ID / VAT / GST/HST: {businessProfile.taxId}
                </p>
              )}
            </div>
          </div>

          <div className="sm:text-right shrink-0">
            <h2 className="text-3xl sm:text-[34px] font-serif text-slate-900 tracking-wide leading-none">
              {docLabels.title}
            </h2>
            <p className="text-sm font-mono font-semibold text-slate-700 mt-2 tabular-nums">
              #{invoice.invoiceNumber || 'INV-0000'}
            </p>
            <span className="inline-block mt-2.5 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider border border-slate-300 bg-slate-50 text-slate-800 rounded">
              {invoice.status}
            </span>
          </div>
        </div>

        {/* Bill To & Metadata */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 py-6 border-b border-slate-200 text-xs">
          <div className="border border-slate-200 rounded-md p-4 bg-slate-50/70">
            <p className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold mb-2 pb-1.5 border-b border-slate-200">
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
                <p className="whitespace-pre-line text-slate-600 text-[11px] leading-relaxed">
                  {invoice.clientAddress}
                </p>
              )}
              {invoice.clientEmail && <p className="text-[11px]">{invoice.clientEmail}</p>}
              {invoice.clientPhone && <p className="text-[11px]">{invoice.clientPhone}</p>}
              {invoice.clientTaxId && (
                <p className="text-[11px] font-mono text-slate-500 pt-0.5">
                  {labels.clientTaxId}: {invoice.clientTaxId}
                </p>
              )}
            </div>
          </div>

          <div className="border border-slate-200 rounded-md p-4 bg-slate-50/70 space-y-2">
            <div className="flex justify-between items-baseline gap-2 border-b border-slate-200/80 pb-1.5">
              <span className="text-[10px] uppercase font-semibold tracking-wider text-slate-500">
                {labels.dateIssued}
              </span>
              <span className="font-medium text-slate-900 tabular-nums whitespace-nowrap">
                {formatDate(invoice.date)}
              </span>
            </div>
            {(invoice.documentType !== 'receipt' || invoice.dueDate) && (
              <div className="flex justify-between items-baseline gap-2 border-b border-slate-200/80 pb-1.5">
                <span className="text-[10px] uppercase font-semibold tracking-wider text-slate-500">
                  {docLabels.dateDue}
                </span>
                <span className="font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                  {formatDate(invoice.dueDate)}
                </span>
              </div>
            )}
            {invoice.serviceDate && (
              <div className="flex justify-between items-baseline gap-2 border-b border-slate-200/80 pb-1.5">
                <span className="text-[10px] uppercase font-semibold tracking-wider text-slate-500">
                  {docLabels.serviceDate}
                </span>
                <span className="font-medium text-slate-900 tabular-nums whitespace-nowrap">
                  {formatDate(invoice.serviceDate)}
                </span>
              </div>
            )}
            {invoice.paymentTerms && (
              <div className="flex justify-between items-baseline gap-2 border-b border-slate-200/80 pb-1.5">
                <span className="text-[10px] uppercase font-semibold tracking-wider text-slate-500">
                  {labels.terms}
                </span>
                <span className="text-slate-700 whitespace-nowrap">{invoice.paymentTerms}</span>
              </div>
            )}
            {invoice.projectTitle && (
              <div className="flex justify-between items-baseline gap-2 border-b border-slate-200/80 pb-1.5">
                <span className="text-[10px] uppercase font-semibold tracking-wider text-slate-500">
                  {labels.project}
                </span>
                <span className="font-medium text-slate-900 text-right">{invoice.projectTitle}</span>
              </div>
            )}
            {invoice.poNumber && (
              <div className="flex justify-between items-baseline gap-2">
                <span className="text-[10px] uppercase font-semibold tracking-wider text-slate-500">
                  {labels.poNumber}
                </span>
                <span className="font-mono text-slate-900 tabular-nums whitespace-nowrap">
                  {invoice.poNumber}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Ledger Items Table */}
        <div className="py-5 sm:py-6 overflow-x-auto">
          <table className="w-full text-left text-[11px] sm:text-xs border-collapse">
            <thead>
              <tr className="border-y border-slate-900 bg-slate-50 text-slate-800 uppercase text-[9px] sm:text-[10px] tracking-wider font-semibold">
                <th className="py-2 sm:py-2.5 px-1.5 sm:px-3">{labels.description}</th>
                <th className="py-2 sm:py-2.5 px-1.5 sm:px-3 text-center sm:w-24 whitespace-nowrap">{labels.qty}</th>
                <th className="py-2 sm:py-2.5 px-1.5 sm:px-3 text-right sm:w-28 whitespace-nowrap">{labels.price}</th>
                <th className="py-2 sm:py-2.5 px-1.5 sm:px-3 text-right sm:w-28 whitespace-nowrap">{labels.amount}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 border-b border-slate-300">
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
                    <tr
                      key={item.id || idx}
                      style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}
                    >
                      <td className="py-2.5 sm:py-3 px-1.5 sm:px-3 font-medium text-slate-900">
                        {item.description || 'Item'}
                        {item.discount > 0 && (
                          <span className="block text-[10px] font-normal text-emerald-700 mt-0.5 tabular-nums">
                            {labels.discount}: -{formatCurrency(item.discount, currencyCode, currencySymbol)}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 sm:py-3 px-1.5 sm:px-3 text-center text-slate-600 font-mono tabular-nums text-[10px] sm:text-[11px] whitespace-nowrap">
                        {item.quantity} {formatUnitLabel(item.quantity, item.unitType)}
                      </td>
                      <td className="py-2.5 sm:py-3 px-1.5 sm:px-3 text-right text-slate-600 font-mono tabular-nums whitespace-nowrap">
                        {formatCurrency(item.unitPrice, currencyCode, currencySymbol)}
                      </td>
                      <td className="py-2.5 sm:py-3 px-1.5 sm:px-3 text-right font-semibold text-slate-900 font-mono tabular-nums whitespace-nowrap">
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

      {/* Notes & Isolated Total Due Summary */}
      <div style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}>
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-6 pt-5 border-t border-slate-200 text-xs">
          <div className="sm:col-span-7 space-y-3">
            {invoice.reverseCharge ? (
              <div className="border-l-2 border-slate-900 pl-3 py-0.5">
                <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-700 mb-1">
                  VAT / Tax Notice
                </p>
                <p className="text-slate-900 font-semibold leading-relaxed text-[11px]">
                  {getReverseChargeNotice(lang)}
                </p>
              </div>
            ) : invoice.smallBusinessExempt ? (
              <div className="border-l-2 border-slate-900 pl-3 py-0.5">
                <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-700 mb-1">
                  VAT / Tax Notice
                </p>
                <p className="text-slate-900 font-semibold leading-relaxed text-[11px]">
                  {getSmallBusinessNotice(lang)}
                </p>
              </div>
            ) : null}
            {invoice.notes && (
              <div className="border-l-2 border-slate-300 pl-3 py-0.5">
                <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500 mb-1">
                  {labels.notes}
                </p>
                <p className="text-slate-700 whitespace-pre-line leading-relaxed text-[11px]">
                  {invoice.notes}
                </p>
              </div>
            )}

            {invoice.paymentInstructions && (
              <div className="border-l-2 border-slate-300 pl-3 py-0.5">
                <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500 mb-1">
                  {labels.paymentInstructions}
                </p>
                <p className="text-slate-700 whitespace-pre-line leading-relaxed text-[11px]">
                  {invoice.paymentInstructions}
                </p>
              </div>
            )}

            {safePayLink && (
              <div className="border-l-2 border-emerald-600 pl-3 py-0.5">
                <p className="text-[10px] uppercase tracking-wider font-semibold text-emerald-700 mb-1">
                  Pay Online
                </p>
                <a
                  href={safePayLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[11px] font-medium text-emerald-700 underline break-all"
                >
                  {safePayLink}
                </a>
              </div>
            )}

            {invoice.terms && (
              <div className="border-l-2 border-slate-200 pl-3 py-0.5">
                <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500 mb-1">
                  {labels.termsConditions}
                </p>
                <p className="text-slate-600 whitespace-pre-line leading-relaxed text-[11px]">
                  {invoice.terms}
                </p>
              </div>
            )}
          </div>

          <div className="sm:col-span-5 border border-slate-300 rounded-md p-4 bg-slate-50/80 space-y-2 text-xs self-start">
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

            <div className="pt-2.5 border-t border-slate-900 flex justify-between items-baseline font-bold text-sm text-slate-900">
              <span>{labels.total}</span>
              <span className="font-mono tabular-nums text-base">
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
          <div className="mt-5 p-3.5 border border-emerald-200 bg-emerald-50/70 rounded-md">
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
