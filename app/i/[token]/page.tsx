/* eslint-disable @next/next/no-img-element */
import { cache } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { headers } from 'next/headers';
import { and, eq } from 'drizzle-orm';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Lock,
  Paperclip,
  ShieldCheck,
  Star,
} from 'lucide-react';
import { formatCurrency, formatDate, getInvoiceCurrency } from '../../../lib/calculations';
import { SAFE_PNG_DATA_URI_RE } from '../../../lib/types';
import { formatSafeDateTime } from '../../../lib/invoiceDefaults';
import { ensureDbReady } from '../../../lib/server/db';
import * as schema from '../../../lib/server/db/schema';
import { loadPublicInvoiceByToken } from '../../../lib/server/delivery';
import { claimOnce, ipRateLimitIdentifier } from '../../../lib/server/rateLimit';
import { getAuthenticatedIdentity } from '../../../lib/server/session';
import { InvoiceTemplateRenderer } from '../../../components/InvoiceTemplateRenderer';
import { PublicEstimateApproveCard } from '../../../components/PublicEstimateApproveCard';
import { PublicPayOnlineButton } from '../../../components/PublicPayOnlineButton';

export const dynamic = 'force-dynamic';

const getCachedPublicInvoice = cache(async (token: string) => {
  return loadPublicInvoiceByToken(token);
});

const LINK_PREVIEW_BOT_RE =
  /Slackbot|WhatsApp|Discordbot|Twitterbot|facebookexternalhit|LinkedInBot|Applebot|TelegramBot|Googlebot|bingbot|Embedly|Pinterest|SkypeUriPreview|Mattermost|MicrosoftPreview/i;

function isBotOrPrefetchRequest(hdrs: Headers): boolean {
  const purpose = (
    hdrs.get('sec-purpose') ||
    hdrs.get('purpose') ||
    hdrs.get('x-purpose') ||
    ''
  ).toLowerCase();
  if (purpose.includes('prefetch') || purpose.includes('preview')) {
    return true;
  }

  const nextRouterPrefetch = hdrs.get('next-router-prefetch');
  if (nextRouterPrefetch) {
    return true;
  }

  const ua = hdrs.get('user-agent') || '';
  if (LINK_PREVIEW_BOT_RE.test(ua)) {
    return true;
  }

  return false;
}

export async function generateMetadata(context: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await context.params;
  const bundle = await getCachedPublicInvoice(token);
  const title = bundle
    ? `Invoice ${bundle.invoice.invoiceNumber} — ${bundle.profile.name || 'FreeInvoice'}`
    : 'Invoice Not Found | FreeInvoice';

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

function getSafePayUrl(raw: string | undefined): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    return u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'upi:'
      ? trimmed
      : null;
  } catch {
    return null;
  }
}

function getSafeHttpsUrl(raw: string | null | undefined): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    return u.protocol === 'https:' ? trimmed : null;
  } catch {
    return null;
  }
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default async function PublicInvoicePage(context: {
  params: Promise<{ token: string }>;
  searchParams?: Promise<{ pay?: string }>;
}) {
  const { token } = await context.params;
  const query = context.searchParams ? await context.searchParams : {};
  const bundle = await getCachedPublicInvoice(token);

  if (!bundle) {
    return (
      <main id="main-content" className="min-h-screen bg-studio-mat flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center mx-auto">
            <FileText className="w-6 h-6 text-slate-500" />
          </div>
          <h1 className="text-lg font-bold text-slate-900">Invoice Link Not Found</h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            This invoice link may be incorrect or the invoice was deleted by the sender.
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

  // Record client view if this is a real human browser (not a prefetch or link-preview crawler),
  // the invoice is still open (skip Paid / Cancelled / Draft), and the visitor is NOT a member
  // of the owning organization. Debounced per IP+token (5 min) to prevent DB write flooding.
  const trackableStatus =
    bundle.invoice.status === 'Sent' ||
    bundle.invoice.status === 'Viewed' ||
    bundle.invoice.status === 'Overdue';
  if (trackableStatus) {
    try {
      const hdrs = await headers();
      if (!isBotOrPrefetchRequest(hdrs)) {
        const syntheticReq = new Request(
          'https://www.freeinvoice.live/i/' + encodeURIComponent(token),
          { headers: hdrs }
        );
        const identity = await getAuthenticatedIdentity(syntheticReq);

        let isOrgMember = false;
        if (identity) {
          const db = await ensureDbReady();
          const [mem] = await db
            .select({ id: schema.member.id })
            .from(schema.member)
            .where(
              and(
                eq(schema.member.organizationId, bundle.organizationId),
                eq(schema.member.userId, identity.user.id)
              )
            )
            .limit(1);
          isOrgMember = Boolean(mem);
        }

        if (!isOrgMember) {
          const viewerIpHash = ipRateLimitIdentifier(syntheticReq);
          const shouldRecordView = await claimOnce(`invoice-view:${bundle.invoice.id}:${viewerIpHash}`, 300);
          if (shouldRecordView) {
            const db = await ensureDbReady();
            const now = new Date();
            await db
              .update(schema.invoices)
              .set({
                lastViewedAt: now,
                ...(bundle.invoice.status === 'Sent' ? { status: 'Viewed' as const } : {}),
              })
              .where(eq(schema.invoices.id, bundle.invoice.id));

            if (bundle.invoice.status === 'Sent') {
              bundle.invoice.status = 'Viewed';
            }
          }
        }
      }
    } catch (err) {
      console.error('[public-invoice] view tracking error:', err);
    }
  }

  const { invoice, profile } = bundle;
  const { code, symbol } = getInvoiceCurrency(invoice, profile);
  const netPayable = invoice.netPayable ?? invoice.grandTotal;
  const withholdingTaxTotal = invoice.withholdingTaxTotal ?? 0;
  const amountDue = invoice.status === 'Paid' ? 0 : Math.max(0, invoice.balanceDue);
  const amountPaid = invoice.status === 'Paid'
    ? netPayable
    : Math.max(0, invoice.amountPaid || netPayable - amountDue);
  const amountFormatted = formatCurrency(amountDue, code, symbol);
  const totalFormatted = formatCurrency(invoice.grandTotal, code, symbol);
  const netPayableFormatted = formatCurrency(netPayable, code, symbol);
  const amountPaidFormatted = formatCurrency(amountPaid, code, symbol);
  const depositRequired =
    typeof invoice.depositRequired === 'number' && invoice.depositRequired > 0
      ? invoice.depositRequired
      : null;
  const isOpen = invoice.status !== 'Paid' && invoice.status !== 'Cancelled' && !invoice.voidedAt;
  const isEstimateLike = invoice.documentType === 'quote' || invoice.documentType === 'estimate';
  const remainingDeposit =
    depositRequired !== null
      ? Math.max(0, Math.min(amountDue, depositRequired - amountPaid))
      : 0;
  const canPayDeposit = remainingDeposit > 0 && remainingDeposit < amountDue;
  const canShowOnlinePay =
    isOpen && !isEstimateLike && bundle.onlinePayEnabled && amountDue > 0;
  const payUrl =
    !isOpen || amountDue <= 0 ? null : getSafePayUrl(invoice.paymentLink);
  const reviewLinkUrl =
    invoice.status === 'Paid' ? getSafeHttpsUrl(bundle.reviewLinkUrl) : null;
  const pdfHref = `/i/${encodeURIComponent(token)}/pdf`;
  const senderName = profile.name || bundle.organizationName;
  const attachments = bundle.attachments ?? [];

  const statusTone =
    invoice.status === 'Paid'
      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
      : invoice.status === 'Overdue'
        ? 'bg-rose-50 text-rose-800 border-rose-200'
        : invoice.status === 'Viewed'
          ? 'bg-sky-50 text-sky-800 border-sky-200'
          : 'bg-slate-100 text-slate-700 border-slate-200';

  return (
    <div className="min-h-screen bg-[var(--bg-desk)] text-slate-900 flex flex-col">
      {/* Sticky Client Action Bar */}
      <header className="no-print bg-white/95 backdrop-blur-xs border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                  From {senderName}
                </h1>
                <span
                  className={`px-2.5 py-0.5 text-[11px] font-semibold border rounded-full ${statusTone}`}
                >
                  {invoice.status}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Invoice{' '}
                <strong className="font-mono text-slate-800">{invoice.invoiceNumber}</strong>
                {invoice.dueDate ? ` · Due ${formatDate(invoice.dueDate)}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap sm:flex-nowrap">
            <div className="text-left sm:text-right mr-1">
              <p className="text-[11px] font-semibold text-slate-500">
                {invoice.status === 'Paid' ? 'Amount Due · Paid in Full' : 'Amount Due'}
              </p>
              <p className="text-base sm:text-lg font-bold font-mono tabular-nums text-slate-900">
                {amountFormatted}
              </p>
              {amountDue === 0 && invoice.grandTotal > 0 && (
                <p className="text-[10px] font-mono tabular-nums text-slate-500">
                  Invoice total: {totalFormatted}
                </p>
              )}
            </div>

            {canShowOnlinePay && (
              <PublicPayOnlineButton
                token={token}
                amountDueFormatted={amountFormatted}
                depositFormatted={
                  canPayDeposit ? formatCurrency(remainingDeposit, code, symbol) : null
                }
                canPayDeposit={canPayDeposit}
              />
            )}

            {payUrl && (
              <div className="flex flex-col items-start sm:items-end gap-0.5">
                <a
                  href={payUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={
                    canShowOnlinePay
                      ? 'inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[40px] bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-xs font-semibold rounded-xl transition-colors shadow-2xs'
                      : 'inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[40px] bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] text-xs font-semibold rounded-xl transition-colors shadow-xs'
                  }
                >
                  <span>{canShowOnlinePay ? 'Pay via Sender Link' : 'Pay Now'}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <span className="text-[10px] text-slate-500">
                  0% platform fee — pays directly via sender&apos;s link
                </span>
              </div>
            )}

            <a
              href={pdfHref}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[40px] bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] text-xs font-semibold rounded-xl transition-colors shadow-xs"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download PDF</span>
            </a>
          </div>
        </div>
      </header>

      {/* Main Drafting Desk Invoice Canvas */}
      <main id="main-content" className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-5">
        {query.pay === 'success' && invoice.status !== 'Paid' && (
          <div className="no-print p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-950 text-xs flex items-center gap-2.5 shadow-2xs">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
            <span className="font-semibold">
              Thank you! Your payment was submitted and will reflect on this invoice once settlement completes.
            </span>
          </div>
        )}

        {query.pay === 'cancel' && (
          <div className="no-print p-4 bg-amber-50 border border-amber-200 rounded-xl text-amber-950 text-xs shadow-2xs">
            Online checkout was cancelled before completion. No charge was made.
          </div>
        )}

        {invoice.status === 'Paid' && (
          <div className="no-print p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span className="font-semibold">
                This invoice has been marked as Paid. Thank you for your business!
              </span>
            </div>
            {reviewLinkUrl && (
              <a
                href={reviewLinkUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-[#112A1F] hover:bg-[#1B3E2E] text-[#9FE870] text-xs font-semibold rounded-lg transition-colors shrink-0"
              >
                <Star className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Leave a Review</span>
              </a>
            )}
          </div>
        )}

        {depositRequired !== null && isOpen && (
          <div className="no-print p-4 bg-amber-50 border border-amber-200 rounded-xl text-amber-950 text-xs flex items-start gap-2.5 shadow-2xs">
            <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-semibold">
                Deposit Required: {formatCurrency(depositRequired, code, symbol)}
              </p>
              <p className="text-amber-900 mt-0.5">
                A deposit of {formatCurrency(depositRequired, code, symbol)} is requested to start or confirm work.
              </p>
            </div>
          </div>
        )}

        {isEstimateLike ? (
          <PublicEstimateApproveCard
            token={token}
            documentType={invoice.documentType === 'quote' ? 'quote' : 'estimate'}
            estimateApprovedAt={invoice.estimateApprovedAt}
            estimateApprovedBy={invoice.estimateApprovedBy}
            estimateSignatureType={invoice.estimateSignatureType}
            estimateSignatureData={invoice.estimateSignatureData}
            estimateSignerTitle={invoice.estimateSignerTitle}
            isVoided={Boolean(invoice.voidedAt || invoice.status === 'Cancelled')}
          />
        ) : invoice.estimateApprovedAt ? (
          <section
            aria-label="Approved & Signed summary"
            className="no-print p-4 sm:p-5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs"
          >
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <div>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-100 border border-emerald-300 text-emerald-900 font-bold text-[10px] uppercase tracking-wider mr-2">
                    Approved &amp; Signed
                  </span>
                  <span className="font-semibold">
                    Signed by {invoice.estimateApprovedBy || 'Client'}
                    {invoice.estimateSignerTitle ? ` (${invoice.estimateSignerTitle})` : ''}
                  </span>
                  <span className="text-emerald-800 ml-1">
                    · {formatSafeDateTime(invoice.estimateApprovedAt, 'recorded')}
                  </span>
                </div>

                {invoice.estimateSignatureType === 'drawn' &&
                invoice.estimateSignatureData &&
                SAFE_PNG_DATA_URI_RE.test(invoice.estimateSignatureData) ? (
                  <div className="pt-1">
                    <img
                      src={invoice.estimateSignatureData}
                      alt="Client signature"
                      className="max-h-14 max-w-[240px] object-contain bg-white border border-emerald-200 rounded-lg px-2 py-1"
                    />
                  </div>
                ) : invoice.estimateSignatureData || invoice.estimateApprovedBy ? (
                  <p className="text-base font-serif italic text-emerald-950 pt-0.5">
                    {invoice.estimateSignatureData || invoice.estimateApprovedBy}
                  </p>
                ) : null}
              </div>
            </div>
          </section>
        ) : null}

        {/* Remaining Balance Summary */}
        <section
          aria-label="Balance summary"
          className="no-print bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs shadow-2xs"
        >
          <div>
            <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
              Invoice Total
            </p>
            <p className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-0.5">
              {totalFormatted}
            </p>
          </div>
          {withholdingTaxTotal > 0 && (
            <div>
              <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
                Net Payable
              </p>
              <p className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                {netPayableFormatted}
              </p>
            </div>
          )}
          <div>
            <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
              Amount Paid
            </p>
            <p className="text-sm font-bold font-mono tabular-nums text-emerald-700 mt-0.5">
              {amountPaidFormatted}
            </p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
              Remaining Balance
            </p>
            <p className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-0.5">
              {amountFormatted}
            </p>
          </div>
        </section>

        <div className="bg-white border border-slate-200/80 rounded-xl shadow-[0_12px_36px_-12px_rgba(15,23,42,0.16)] overflow-hidden">
          <InvoiceTemplateRenderer
            invoice={invoice}
            businessProfile={profile}
            templateStyle={
              bundle.allowLogoOnExport
                ? invoice.templateStyle || 'classic'
                : invoice.templateStyle === 'modern' || invoice.templateStyle === 'bold'
                  ? 'classic'
                  : invoice.templateStyle || 'classic'
            }
          />
        </div>

        {attachments.length > 0 && (
          <section
            aria-label="Supporting Attachments"
            className="no-print bg-white border border-slate-200 rounded-xl p-4 sm:p-5 shadow-2xs space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Paperclip className="w-4 h-4 text-slate-600" aria-hidden="true" />
                <h2 className="text-xs sm:text-sm font-bold text-slate-900">
                  Supporting Attachments
                </h2>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                {attachments.length} {attachments.length === 1 ? 'file' : 'files'}
              </span>
            </div>

            <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
              {attachments.map((att) => (
                <li
                  key={att.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-slate-50/50 hover:bg-slate-50 text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileText className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 truncate">{att.fileName}</p>
                      <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                        {formatFileSize(att.sizeBytes)}
                      </p>
                    </div>
                  </div>
                  <a
                    href={`/api/i/${encodeURIComponent(token)}/attachments/${encodeURIComponent(att.id)}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 rounded-lg font-semibold text-[11px] transition-colors shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Download</span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>

      <footer className="no-print py-6 px-4 text-center text-xs text-slate-500">
        <div className="inline-flex flex-wrap items-center justify-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
            <span>Verified invoice document</span>
          </span>
          <span className="text-slate-300">·</span>
          <span className="inline-flex items-center gap-1">
            <Lock className="w-3 h-3 text-slate-400" />
            <Link
              href="/builder?utm_source=public_invoice&utm_medium=plg"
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
