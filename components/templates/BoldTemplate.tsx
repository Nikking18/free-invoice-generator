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
import { sanitizeSafeUrl } from '../../lib/safeUrl';

interface TemplateProps {
  invoice: Invoice;
  businessProfile: BusinessProfile;
  id?: string;
}

function resolveActiveLateFeeLineItemId(invoice: Invoice, currencyCode: string): string | undefined {
  if (!invoice.lateFeeAppliedAt || invoice.lateFeeWaivedAt) {
    return undefined;
  }
  const explicitId = (invoice as Invoice & { lateFeeLineItemId?: string | null }).lateFeeLineItemId;
  if (typeof explicitId === 'string' && explicitId.trim()) {
    return explicitId.trim();
  }
  if (!(invoice.lateFeeAmount && invoice.lateFeeAmount > 0)) {
    return undefined;
  }
  const labelLower = (invoice.lateFeeRule?.label || 'late fee').trim().toLowerCase();
  const matched = invoice.lineItems.find(
    (li) =>
      !li.taxable &&
      li.description.toLowerCase().includes(labelLower) &&
      Math.abs(calculateLineItemTotal(li, currencyCode) - invoice.lateFeeAmount!) < 0.01
  );
  return matched?.id;
}

export const BoldTemplate = memo(function BoldTemplate({ invoice, businessProfile, id }: TemplateProps) {
  const { code: currencyCode, symbol: currencySymbol } = getInvoiceCurrency(invoice, businessProfile);
  const clientName = getSanitizedClientName(invoice.clientName);
  const logoSrc = getProfileLogoSrc(businessProfile);
  const safePayLink =
    sanitizeSafeUrl(invoice.paymentLink, ['https:', 'http:', 'upi:'], {
      rejectPrivateHosts: true,
    }) || null;

  const bannerColor =
    businessProfile.brandAccentColor && /^#[0-9a-fA-F]{6}$/.test(businessProfile.brandAccentColor)
      ? businessProfile.brandAccentColor
      : '#0F172A';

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
        ratePpm: invoice.taxRatePpm,
        lateFeeLineItemId: resolveActiveLateFeeLineItemId(invoice, currencyCode),
      }
    );
  }, [invoice, currencyCode]);
  const secondaryTaxTotal = totals.secondaryTaxTotal ?? 0;
  const withholdingTaxTotal = totals.withholdingTaxTotal ?? 0;
  const netPayable = totals.netPayable ?? totals.grandTotal;
  const withholdingPctLabel = ((invoice.withholdingRateBps ?? 0) / 100)
    .toFixed(2)
    .replace(/\.00$/, '');

  const isVoidedOrCancelled = Boolean(invoice.voidedAt) || invoice.status === 'Cancelled';
  const paidAmount =
    invoice.status === 'Paid'
      ? netPayable
      : isVoidedOrCancelled
        ? Math.min(netPayable, Math.max(0, invoice.amountPaid || 0))
        : Math.max(0, netPayable - totals.balanceDue);

  return (
    <div
      id={id}
      className="bg-white p-0 text-slate-900 font-sans text-xs w-full max-w-[800px] min-h-[1040px] mx-auto flex flex-col justify-between overflow-hidden"
      style={{ boxSizing: 'border-box' }}
    >
      <div>
        {/* Executive Deep Slate Header Banner */}
        <div
          className="text-white p-5 sm:p-10 flex flex-col sm:flex-row justify-between items-start gap-5 sm:gap-6"
          style={{ backgroundColor: bannerColor }}
        >
          <div className="space-y-2">
            <p className="text-3xl font-extrabold uppercase tracking-widest text-white leading-none">
              {docLabels.title}
            </p>
            <p className="text-xs font-mono text-white/80 tabular-nums">
              #{invoice.invoiceNumber || 'INV-0000'}
            </p>
            <div className="pt-1">
              <span
                className={`inline-block px-3 py-1 text-[10px] font-bold uppercase tracking-wider rounded-full ${
                  isVoidedOrCancelled || invoice.status === 'Overdue'
                    ? 'bg-rose-200 text-rose-950'
                    : invoice.status === 'Paid'
                      ? 'bg-emerald-400 text-slate-950'
                      : 'bg-slate-200 text-slate-900'
                }`}
              >
                {invoice.status}
              </span>
            </div>
          </div>

          <div className="sm:text-right space-y-1 max-w-[260px]">
            {logoSrc ? (
              <div className="sm:ml-auto mb-2 max-h-16 max-w-[180px] overflow-hidden bg-white/10 p-1.5 rounded-lg inline-block">
                <img
                  src={logoSrc}
                  alt="Business Logo"
                  className="max-h-12 object-contain"
                />
              </div>
            ) : (
              <p className="font-bold text-sm text-white tracking-wide">
                {businessProfile.name || 'Your Business Name'}
              </p>
            )}

            <div className="text-[11px] text-white/80 space-y-0.5 leading-relaxed">
              {logoSrc && businessProfile.name && (
                <p className="font-semibold text-white">{businessProfile.name}</p>
              )}
              {businessProfile.ownerName && <p>Attn: {businessProfile.ownerName}</p>}
              {businessProfile.address && <p className="whitespace-pre-line">{businessProfile.address}</p>}
              {businessProfile.email && <p>{businessProfile.email}</p>}
              {businessProfile.phone && <p>{businessProfile.phone}</p>}
              {businessProfile.taxId && <p className="font-mono text-[10px]">Tax ID: {businessProfile.taxId}</p>}
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-10 space-y-6">
          {/* Bill To & Dates */}
          <div
            className="bg-slate-50 border-l-4 p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-5 sm:gap-6 rounded-r-lg"
            style={{ borderLeftColor: bannerColor }}
          >
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                {labels.billTo}
              </p>
              <div className="space-y-0.5 text-slate-800 text-xs">
                {clientName ? (
                  <p className="font-bold text-sm text-slate-900">{clientName}</p>
                ) : (
                  <p className="font-medium text-xs text-slate-500 italic">{labels.noClient}</p>
                )}
                {invoice.clientCompany && <p className="font-semibold text-slate-800">{invoice.clientCompany}</p>}
                {invoice.clientAddress && (
                  <p className="whitespace-pre-line text-slate-600 text-[11px]">{invoice.clientAddress}</p>
                )}
                {invoice.clientEmail && <p className="text-[11px]">{invoice.clientEmail}</p>}
                {invoice.clientPhone && <p className="text-[11px]">{invoice.clientPhone}</p>}
                {invoice.clientTaxId && (
                  <p className="text-[11px] font-mono text-slate-500">
                    {labels.clientTaxId}: {invoice.clientTaxId}
                  </p>
                )}
              </div>
            </div>

            <div className="sm:text-right space-y-2 text-xs">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  {labels.dateIssued}
                </p>
                <p className="font-semibold text-slate-900 tabular-nums">{formatDate(invoice.date)}</p>
              </div>
              {(invoice.documentType !== 'receipt' || invoice.dueDate) && (
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    {docLabels.dateDue}
                  </p>
                  <p className="font-bold text-slate-900 text-sm tabular-nums">{formatDate(invoice.dueDate)}</p>
                </div>
              )}
              {invoice.serviceDate && (
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    {docLabels.serviceDate}
                  </p>
                  <p className="font-semibold text-slate-900 tabular-nums">{formatDate(invoice.serviceDate)}</p>
                </div>
              )}
              {invoice.paymentTerms && (
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    {labels.terms}
                  </p>
                  <p className="text-slate-700 font-medium">{invoice.paymentTerms}</p>
                </div>
              )}
              {invoice.projectTitle && (
                <p className="text-slate-800 font-medium text-[11px] pt-1">
                  <strong>{labels.project}:</strong> {invoice.projectTitle}
                </p>
              )}
              {invoice.poNumber && (
                <p className="text-slate-700 font-mono text-[11px] tabular-nums">
                  <strong>{labels.poNumber}:</strong> {invoice.poNumber}
                </p>
              )}
            </div>
          </div>

          {/* Ledger Table */}
          <div className="pt-2 overflow-x-auto">
            <table className="w-full text-left text-[11px] sm:text-xs border-collapse">
              <thead>
                <tr className="text-white uppercase text-[9px] sm:text-[10px] tracking-wider font-bold" style={{ backgroundColor: bannerColor }}>
                  <th className="py-2.5 sm:py-3 px-1.5 sm:px-3 rounded-tl-md">{labels.description}</th>
                  <th className="py-2.5 sm:py-3 px-1.5 sm:px-3 text-center sm:w-24 whitespace-nowrap">{labels.qty}</th>
                  <th className="py-2.5 sm:py-3 px-1.5 sm:px-3 text-right sm:w-28 whitespace-nowrap">{labels.price}</th>
                  <th className="py-2.5 sm:py-3 px-1.5 sm:px-3 text-right rounded-tr-md sm:w-28 whitespace-nowrap">{labels.amount}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 border-b-2" style={{ borderBottomColor: bannerColor }}>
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
                        className="even:bg-slate-50/70"
                        style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}
                      >
                        <td className="py-2.5 sm:py-3 px-1.5 sm:px-3 font-semibold text-slate-900">
                          {item.description || 'Item'}
                          {item.discount > 0 && (
                            <span className="block text-[10px] font-normal text-emerald-700 tabular-nums">
                              {labels.discount}: -{formatCurrency(item.discount, currencyCode, currencySymbol)}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 sm:py-3 px-1.5 sm:px-3 text-center text-slate-700 font-mono tabular-nums text-[10px] sm:text-[11px] whitespace-nowrap">
                          {item.quantity}{' '}
                          <span className="text-[9px] font-sans uppercase">{formatUnitLabel(item.quantity, item.unitType)}</span>
                        </td>
                        <td className="py-2.5 sm:py-3 px-1.5 sm:px-3 text-right text-slate-700 font-mono tabular-nums whitespace-nowrap">
                          {formatCurrency(item.unitPrice, currencyCode, currencySymbol)}
                        </td>
                        <td className="py-2.5 sm:py-3 px-1.5 sm:px-3 text-right font-bold text-slate-900 font-mono tabular-nums whitespace-nowrap">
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

      {/* Totals & Notes */}
      <div className="p-4 sm:p-10 pt-0" style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}>
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-6 pt-2 text-xs">
          <div className="sm:col-span-7 space-y-4">
            {invoice.reverseCharge ? (
              <div className="border-l-4 pl-3 py-0.5" style={{ borderLeftColor: bannerColor }}>
                <p className="font-bold text-[10px] uppercase tracking-wider text-slate-900 mb-1">
                  VAT / Tax Notice
                </p>
                <p className="text-slate-900 font-semibold leading-relaxed text-[11px]">
                  {getReverseChargeNotice(lang)}
                </p>
              </div>
            ) : invoice.smallBusinessExempt ? (
              <div className="border-l-4 pl-3 py-0.5" style={{ borderLeftColor: bannerColor }}>
                <p className="font-bold text-[10px] uppercase tracking-wider text-slate-900 mb-1">
                  VAT / Tax Notice
                </p>
                <p className="text-slate-900 font-semibold leading-relaxed text-[11px]">
                  {getSmallBusinessNotice(lang)}
                </p>
              </div>
            ) : null}
            {invoice.notes && (
              <div className="border-l-4 pl-3 py-0.5" style={{ borderLeftColor: bannerColor }}>
                <p className="font-bold text-[10px] uppercase tracking-wider text-slate-900 mb-1">
                  {labels.notes}
                </p>
                <p className="text-slate-700 whitespace-pre-line leading-relaxed text-[11px]">
                  {invoice.notes}
                </p>
              </div>
            )}

            {invoice.paymentInstructions && (
              <div className="border-l-4 pl-3 py-0.5" style={{ borderLeftColor: bannerColor }}>
                <p className="font-bold text-[10px] uppercase tracking-wider text-slate-900 mb-1">
                  {labels.paymentInstructions}
                </p>
                <p className="text-slate-700 whitespace-pre-line leading-relaxed text-[11px]">
                  {invoice.paymentInstructions}
                </p>
              </div>
            )}

            {safePayLink && (
              <div className="border-l-4 border-emerald-600 pl-3 py-0.5">
                <p className="font-bold text-[10px] uppercase tracking-wider text-emerald-700 mb-1">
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
              <div>
                <p className="font-semibold text-[10px] uppercase tracking-wider text-slate-500 mb-1">
                  {labels.termsConditions}
                </p>
                <p className="text-slate-500 text-[11px] whitespace-pre-line leading-relaxed">
                  {invoice.terms}
                </p>
              </div>
            )}
          </div>

          {/* High-Contrast Summary Callout */}
          <div
            className="sm:col-span-5 text-white p-5 rounded-xl space-y-2 self-start"
            style={{ backgroundColor: bannerColor }}
          >
            <div className="flex justify-between text-white/75 text-xs">
              <span>{labels.subtotal}</span>
              <span className="font-mono tabular-nums text-white font-semibold">
                {formatCurrency(totals.subtotal, currencyCode, currencySymbol)}
              </span>
            </div>

            {totals.discountTotal > 0 && (
              <div className="flex justify-between text-emerald-300 text-xs">
                <span>{labels.discount}</span>
                <span className="font-mono tabular-nums font-semibold">
                  -{formatCurrency(totals.discountTotal, currencyCode, currencySymbol)}
                </span>
              </div>
            )}

            {invoice.reverseCharge ? (
              <div className="flex justify-between text-white/75 text-xs">
                <span>Reverse charge</span>
                <span className="font-mono tabular-nums font-semibold text-white">0%</span>
              </div>
            ) : invoice.smallBusinessExempt ? (
              <div className="flex justify-between text-white/75 text-xs">
                <span>{lang === 'de' ? '§19 UStG' : 'VAT exempt'}</span>
                <span className="font-mono tabular-nums font-semibold text-white">0%</span>
              </div>
            ) : (
              <>
                {invoice.taxRate > 0 && (
                  <div className="flex justify-between text-white/75 text-xs">
                    <span>
                      {labels.tax} ({invoice.taxRate}%)
                      {invoice.taxMode === 'inclusive' ? ' (Tax Included)' : ''}
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-white">
                      {formatCurrency(totals.taxTotal, currencyCode, currencySymbol)}
                    </span>
                  </div>
                )}
                {(invoice.secondaryTaxRate ?? 0) > 0 && (
                  <div className="flex justify-between text-white/75 text-xs">
                    <span>
                      {getSecondaryTaxLabel(invoice.secondaryTaxLabel)} ({invoice.secondaryTaxRate}%)
                      {invoice.taxMode === 'inclusive' ? ' (Tax Included)' : ''}
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-white">
                      {formatCurrency(secondaryTaxTotal, currencyCode, currencySymbol)}
                    </span>
                  </div>
                )}
              </>
            )}

            {invoice.shippingFee > 0 && (
              <div className="flex justify-between text-white/75 text-xs">
                <span>{labels.shipping}</span>
                <span className="font-mono tabular-nums font-semibold text-white">
                  {formatCurrency(invoice.shippingFee, currencyCode, currencySymbol)}
                </span>
              </div>
            )}

            <div className="pt-3 border-t border-white/20 flex justify-between items-baseline font-bold text-base text-white">
              <span>{labels.total}</span>
              <span className="font-mono tabular-nums text-emerald-300">
                {formatCurrency(totals.grandTotal, currencyCode, currencySymbol)}
              </span>
            </div>

            {withholdingTaxTotal > 0 && (
              <>
                <div className="flex justify-between text-white/75 text-xs pt-1">
                  <span>Withholding Tax ({withholdingPctLabel}%)</span>
                  <span className="font-mono tabular-nums text-white">
                    -{formatCurrency(withholdingTaxTotal, currencyCode, currencySymbol)}
                  </span>
                </div>
                <div className="pt-2 border-t border-white/15 flex justify-between items-baseline font-bold text-sm text-white">
                  <span>Net Payable</span>
                  <span className="font-mono tabular-nums text-emerald-300">
                    {formatCurrency(netPayable, currencyCode, currencySymbol)}
                  </span>
                </div>
              </>
            )}

            {paidAmount > 0 && (
              <div className="flex justify-between text-white/75 text-xs pt-1">
                <span>{labels.amountPaid}</span>
                <span className="font-mono tabular-nums text-white">
                  -{formatCurrency(paidAmount, currencyCode, currencySymbol)}
                </span>
              </div>
            )}

            {totals.balanceDue !== netPayable && (
              <div className="pt-2 border-t border-white/15 flex justify-between items-baseline font-bold text-sm text-white">
                <span>{labels.balanceDue}</span>
                <span className="font-mono tabular-nums text-emerald-300">
                  {formatCurrency(totals.balanceDue, currencyCode, currencySymbol)}
                </span>
              </div>
            )}
          </div>
        </div>

        {invoice.estimateApprovedAt && !isVoidedOrCancelled && (
          <div className="mt-5 p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/70">
            <p className="text-[10px] uppercase tracking-wider font-bold text-emerald-800 mb-1">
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
