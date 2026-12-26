/* eslint-disable @next/next/no-img-element */
import { cache } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import {
  CheckCircle2,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { formatCurrency, formatDate } from '../../../lib/calculations';
import { loadPublicStatementByToken } from '../../../lib/server/statements';

export const dynamic = 'force-dynamic';

const getCachedPublicStatement = cache(async (token: string) => {
  return loadPublicStatementByToken(token);
});

export async function generateMetadata(context: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await context.params;
  const bundle = await getCachedPublicStatement(token);
  const title = bundle
    ? `Client Statement — ${bundle.client.name || 'Client'} | ${bundle.profile.name || bundle.organizationName || 'FreeInvoice'}`
    : 'Statement Not Found | FreeInvoice';

  return {
    title,
    robots: {
      index: false,
      follow: false,
      googleBot: {
        index: false,
        follow: false,
      },
    },
  };
}

export default async function PublicStatementPage(context: {
  params: Promise<{ token: string }>;
  searchParams?: Promise<{ payment?: string; tab?: string }>;
}) {
  const { token } = await context.params;
  const query = context.searchParams ? await context.searchParams : {};
  const bundle = await getCachedPublicStatement(token);

  if (!bundle) {
    return (
      <main id="main-content" className="min-h-screen bg-studio-mat flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center mx-auto">
            <FileText className="w-6 h-6 text-slate-500" />
          </div>
          <h1 className="text-lg font-bold text-slate-900">Statement Link Not Found</h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            This client statement link may be invalid or may have been revoked by the sender.
          </p>
          <Link
            href="/"
            className="inline-flex items-center justify-center px-5 py-2.5 bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] text-xs font-semibold rounded-xl transition-colors"
          >
            Visit FreeInvoice
          </Link>
        </div>
      </main>
    );
  }

  const {
    client,
    profile,
    openInvoices,
    paidInvoices,
    estimates,
    openBalanceByCurrency,
    onlinePayEnabled,
  } = bundle;
  const activeTab: 'open' | 'paid' | 'estimates' =
    query.tab === 'paid' || query.tab === 'estimates' ? query.tab : 'open';
  const baseHubHref = `/s/${encodeURIComponent(token)}`;
  const senderName = profile.name || bundle.organizationName || 'Business';
  const currencyBuckets = Object.values(openBalanceByCurrency).sort((a, b) =>
    a.currencyCode.localeCompare(b.currencyCode)
  );
  const singleCurrencyBucket = currencyBuckets.length === 1 ? currencyBuckets[0] : null;
  const pdfHref = `/s/${encodeURIComponent(token)}/pdf`;
  const checkoutAction = `/api/s/${encodeURIComponent(token)}/checkout`;

  const zeroFallback = formatCurrency(
    0,
    profile.defaultCurrency || 'USD',
    profile.defaultCurrencySymbol || '$'
  );

  return (
    <div className="min-h-screen bg-[var(--bg-desk)] text-slate-900 flex flex-col">
      {/* Sticky Top Action Bar */}
      <header className="no-print bg-white/95 backdrop-blur-xs border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Client Statement
            </p>
            <h1 className="text-sm sm:text-base font-bold text-slate-900 truncate">
              From {senderName}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5 truncate">
              For <strong className="text-slate-800">{client.name}</strong>
              {client.company ? ` · ${client.company}` : ''}
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap sm:flex-nowrap">
            {onlinePayEnabled && singleCurrencyBucket && singleCurrencyBucket.balanceDueMu > 0 && (
              <form method="POST" action={checkoutAction}>
                <input
                  type="hidden"
                  name="currencyCode"
                  value={singleCurrencyBucket.currencyCode}
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[40px] bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] text-xs font-semibold rounded-xl transition-colors shadow-xs cursor-pointer"
                >
                  <CreditCard className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Pay Full Open Balance</span>
                </button>
              </form>
            )}

            <a
              href={pdfHref}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[40px] bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] text-xs font-semibold rounded-xl transition-colors shadow-xs"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download Statement PDF</span>
            </a>
          </div>
        </div>
      </header>

      <main id="main-content" className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-5">
        {query.payment === 'success' && (
          <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-950 text-xs flex items-center gap-2.5 shadow-2xs">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
            <span className="font-semibold">
              Thank you! Your payment was submitted. Updated balances will appear as soon as settlement completes.
            </span>
          </div>
        )}

        {query.payment === 'cancelled' && (
          <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-amber-950 text-xs shadow-2xs">
            Payment was cancelled before completion. No charge was made.
          </div>
        )}

        {/* Business & Client Header Card */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-2xs grid grid-cols-1 sm:grid-cols-2 gap-6">
          <div className="space-y-1.5">
            {bundle.allowLogoOnExport && bundle.logoBase64 ? (
              <img
                src={bundle.logoBase64}
                alt={`${senderName} logo`}
                className="max-h-12 object-contain mb-2"
              />
            ) : null}
            <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
              From
            </p>
            <p className="text-sm font-bold text-slate-900">{senderName}</p>
            {profile.address && (
              <p className="text-xs text-slate-600 whitespace-pre-line leading-relaxed">
                {profile.address}
              </p>
            )}
            {profile.email && <p className="text-xs text-slate-600">{profile.email}</p>}
            {profile.phone && <p className="text-xs text-slate-600">{profile.phone}</p>}
            {profile.taxId && (
              <p className="text-[11px] font-mono text-slate-500">Tax ID: {profile.taxId}</p>
            )}
          </div>

          <div className="space-y-1.5 sm:text-right">
            <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
              Statement For
            </p>
            <p className="text-sm font-bold text-slate-900">{client.name}</p>
            {client.company && (
              <p className="text-xs font-medium text-slate-700">{client.company}</p>
            )}
            {client.address && (
              <p className="text-xs text-slate-600 whitespace-pre-line leading-relaxed">
                {client.address}
              </p>
            )}
            {client.email && <p className="text-xs text-slate-600">{client.email}</p>}
            {client.phone && <p className="text-xs text-slate-600">{client.phone}</p>}
            {client.taxId && (
              <p className="text-[11px] font-mono text-slate-500">Tax ID: {client.taxId}</p>
            )}
          </div>
        </section>

        {/* Currency-Grouped Open Balances */}
        <section aria-label="Open balance summary">
          {currencyBuckets.length === 0 ? (
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-6 text-center space-y-1.5 shadow-2xs">
              <p className="text-[11px] uppercase tracking-wider font-semibold text-emerald-800">
                Open Balance
              </p>
              <p className="text-2xl font-bold font-mono tabular-nums text-emerald-950">
                {zeroFallback}
              </p>
              <p className="text-xs font-medium text-emerald-900">
                No open invoices due
              </p>
            </div>
          ) : (
            <div
              className={`grid gap-4 ${
                currencyBuckets.length === 1 ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'
              }`}
            >
              {currencyBuckets.map((bucket) => (
                <div
                  key={bucket.currencyCode}
                  className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div>
                    <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
                      Open Balance ({bucket.currencyCode})
                    </p>
                    <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                      {formatCurrency(
                        bucket.balanceDue,
                        bucket.currencyCode,
                        bucket.currencySymbol
                      )}
                    </p>
                    <p className="text-xs text-slate-600 mt-1">
                      {bucket.invoiceCount} open{' '}
                      {bucket.invoiceCount === 1 ? 'invoice' : 'invoices'} · Total{' '}
                      {formatCurrency(
                        bucket.invoiced,
                        bucket.currencyCode,
                        bucket.currencySymbol
                      )}{' '}
                      · Paid{' '}
                      {formatCurrency(
                        bucket.paid,
                        bucket.currencyCode,
                        bucket.currencySymbol
                      )}
                    </p>
                  </div>

                  {onlinePayEnabled && bucket.balanceDueMu > 0 && (
                    <div className="flex flex-col items-start sm:items-end gap-1">
                      <form method="POST" action={checkoutAction}>
                        <input
                          type="hidden"
                          name="currencyCode"
                          value={bucket.currencyCode}
                        />
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[40px] bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] text-xs font-semibold rounded-xl transition-colors shadow-xs cursor-pointer whitespace-nowrap"
                        >
                          <CreditCard className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            {currencyBuckets.length > 1
                              ? `Pay Full ${bucket.currencyCode} Balance`
                              : 'Pay Full Open Balance'}
                          </span>
                        </button>
                      </form>
                      <span className="text-[10px] text-slate-500">
                        0% FreeInvoice platform fee
                      </span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 3-Tab Zero-Login Client Hub Navigation */}
        <nav
          aria-label="Client hub sections"
          className="bg-white border border-slate-200 rounded-2xl p-1.5 shadow-2xs flex items-center gap-1.5 overflow-x-auto"
        >
          {(
            [
              { id: 'open', label: 'Open Balances', count: openInvoices.length },
              { id: 'paid', label: 'Paid & Receipts', count: paidInvoices.length },
              { id: 'estimates', label: 'Estimates', count: estimates.length },
            ] as const
          ).map((tab) => {
            const isActive = activeTab === tab.id;
            const href = tab.id === 'open' ? baseHubHref : `${baseHubHref}?tab=${tab.id}`;
            return (
              <Link
                key={tab.id}
                href={href}
                aria-current={isActive ? 'page' : undefined}
                className={`flex-1 min-w-[130px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-[#112A1F] text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-mono tabular-nums ${
                    isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {tab.count}
                </span>
              </Link>
            );
          })}
        </nav>

        {/* TAB 1: Open Balances */}
        {activeTab === 'open' && (
          <section className="bg-white border border-slate-200 rounded-2xl shadow-2xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                Open &amp; Partial Invoices
              </h2>
              <span className="text-xs text-slate-500">
                {openInvoices.length}{' '}
                {openInvoices.length === 1 ? 'invoice' : 'invoices'}
              </span>
            </div>

            {openInvoices.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-600">
                No open invoices due.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase tracking-wider font-semibold text-slate-600">
                      <th className="py-3 px-4">Invoice</th>
                      <th className="py-3 px-3">Issued</th>
                      <th className="py-3 px-3">Due</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 px-3 text-right">Total</th>
                      <th className="py-3 px-3 text-right">Paid</th>
                      <th className="py-3 px-4 text-right">Balance Due</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {openInvoices.map((inv) => {
                      const invoiceUrl = `/i/${encodeURIComponent(inv.publicToken)}`;
                      const statusClass =
                        inv.status === 'Overdue'
                          ? 'bg-rose-50 text-rose-800 border-rose-200'
                          : inv.status === 'Viewed'
                            ? 'bg-sky-50 text-sky-800 border-sky-200'
                            : 'bg-slate-100 text-slate-700 border-slate-200';

                      return (
                        <tr key={inv.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                            <Link
                              href={invoiceUrl}
                              className="text-[#1A6E35] hover:underline"
                            >
                              {inv.invoiceNumber}
                            </Link>
                          </td>
                          <td className="py-3 px-3 text-slate-600 tabular-nums whitespace-nowrap">
                            {formatDate(inv.issueDate) || inv.issueDate}
                          </td>
                          <td className="py-3 px-3 text-slate-600 tabular-nums whitespace-nowrap">
                            {inv.dueDate ? formatDate(inv.dueDate) || inv.dueDate : '—'}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex px-2 py-0.5 text-[10px] font-semibold border rounded-full ${statusClass}`}
                            >
                              {inv.status}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {formatCurrency(inv.grandTotal, inv.currencyCode, inv.currencySymbol)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-700 whitespace-nowrap">
                            {formatCurrency(inv.amountPaid, inv.currencyCode, inv.currencySymbol)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-slate-900 whitespace-nowrap">
                            {formatCurrency(inv.balanceDue, inv.currencyCode, inv.currencySymbol)}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              <Link
                                href={invoiceUrl}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-200 hover:border-slate-300 bg-white text-slate-700 text-[11px] font-semibold rounded-lg transition-colors"
                              >
                                <span>View</span>
                              </Link>
                              {onlinePayEnabled ? (
                                <form method="POST" action={checkoutAction}>
                                  <input type="hidden" name="invoiceId" value={inv.id} />
                                  <button
                                    type="submit"
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] text-[11px] font-semibold rounded-lg transition-colors cursor-pointer"
                                  >
                                    <span>Pay</span>
                                  </button>
                                </form>
                              ) : inv.paymentLink ? (
                                <a
                                  href={inv.paymentLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] text-[11px] font-semibold rounded-lg transition-colors"
                                >
                                  <span>Pay</span>
                                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                </a>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* TAB 2: Paid History & Receipts */}
        {activeTab === 'paid' && (
          <section className="bg-white border border-slate-200 rounded-2xl shadow-2xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                Paid Invoices &amp; Receipts
              </h2>
              <span className="text-xs text-slate-500">
                {paidInvoices.length}{' '}
                {paidInvoices.length === 1 ? 'record' : 'records'}
              </span>
            </div>

            {paidInvoices.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-600">
                No paid invoices or receipts on file yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase tracking-wider font-semibold text-slate-600">
                      <th className="py-3 px-4">Document</th>
                      <th className="py-3 px-3">Issued</th>
                      <th className="py-3 px-3">Payment Details</th>
                      <th className="py-3 px-3 text-right">Amount Paid</th>
                      <th className="py-3 px-4 text-right">Receipt</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {paidInvoices.map((inv) => {
                      const invoiceUrl = `/i/${encodeURIComponent(inv.publicToken)}`;
                      const latestPay =
                        inv.payments.length > 0
                          ? inv.payments[inv.payments.length - 1]
                          : null;
                      return (
                        <tr key={inv.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                            <Link
                              href={invoiceUrl}
                              className="text-[#1A6E35] hover:underline"
                            >
                              {inv.invoiceNumber}
                            </Link>
                            <span className="ml-2 inline-flex px-2 py-0.5 text-[10px] font-sans font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-full">
                              Paid
                            </span>
                          </td>
                          <td className="py-3 px-3 text-slate-600 tabular-nums whitespace-nowrap">
                            {formatDate(inv.issueDate) || inv.issueDate}
                          </td>
                          <td className="py-3 px-3 text-slate-600">
                            {latestPay ? (
                              <span>
                                {latestPay.methodLabel}
                                {latestPay.reference ? ` · ${latestPay.reference}` : ''}
                                {latestPay.paidAt
                                  ? ` · ${formatDate(latestPay.paidAt.slice(0, 10))}`
                                  : ''}
                              </span>
                            ) : (
                              <span>Settled in full</span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-emerald-800 whitespace-nowrap">
                            {formatCurrency(
                              inv.amountPaid > 0 ? inv.amountPaid : inv.grandTotal,
                              inv.currencyCode,
                              inv.currencySymbol
                            )}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <Link
                              href={invoiceUrl}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-200 hover:border-slate-300 bg-white text-slate-700 text-[11px] font-semibold rounded-lg transition-colors"
                            >
                              <Download className="w-3 h-3" aria-hidden="true" />
                              <span>View / PDF</span>
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* TAB 3: Sent Estimates & Quotes */}
        {activeTab === 'estimates' && (
          <section className="bg-white border border-slate-200 rounded-2xl shadow-2xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                Estimates &amp; Quotes
              </h2>
              <span className="text-xs text-slate-500">
                {estimates.length}{' '}
                {estimates.length === 1 ? 'estimate' : 'estimates'}
              </span>
            </div>

            {estimates.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-600">
                No estimates or quotes have been shared yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase tracking-wider font-semibold text-slate-600">
                      <th className="py-3 px-4">Number</th>
                      <th className="py-3 px-3">Issued</th>
                      <th className="py-3 px-3">Valid Until</th>
                      <th className="py-3 px-3">Approval</th>
                      <th className="py-3 px-3 text-right">Amount</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {estimates.map((est) => {
                      const estUrl = `/i/${encodeURIComponent(est.publicToken)}`;
                      return (
                        <tr key={est.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                            <Link
                              href={estUrl}
                              className="text-[#1A6E35] hover:underline"
                            >
                              {est.invoiceNumber}
                            </Link>
                            <span className="ml-2 text-[10px] font-sans uppercase text-slate-500">
                              {est.documentType}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-slate-600 tabular-nums whitespace-nowrap">
                            {formatDate(est.issueDate) || est.issueDate}
                          </td>
                          <td className="py-3 px-3 text-slate-600 tabular-nums whitespace-nowrap">
                            {est.dueDate ? formatDate(est.dueDate) || est.dueDate : '—'}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            {est.estimateApprovedAt ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-full">
                                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                                <span>Approved</span>
                              </span>
                            ) : (
                              <span className="inline-flex px-2 py-0.5 text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 rounded-full">
                                Pending Review
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                            {formatCurrency(est.grandTotal, est.currencyCode, est.currencySymbol)}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <Link
                              href={estUrl}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] text-[11px] font-semibold rounded-lg transition-colors"
                            >
                              <span>{est.estimateApprovedAt ? 'View' : 'Review & Sign'}</span>
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </main>

      <footer className="no-print py-6 px-4 text-center text-xs text-slate-500">
        <div className="inline-flex flex-wrap items-center justify-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
            <span>Verified client statement · 0% FreeInvoice platform fee</span>
          </span>
          <span className="text-slate-300">·</span>
          <span className="inline-flex items-center gap-1">
            <Lock className="w-3 h-3 text-slate-400" aria-hidden="true" />
            <Link
              href="/builder?utm_source=client_hub&utm_medium=plg"
              className="font-semibold text-slate-700 hover:text-emerald-800 underline underline-offset-2"
            >
              Sent with Free Invoice — create clean 0%-fee invoices free →
            </Link>
          </span>
        </div>
      </footer>
    </div>
  );
}
