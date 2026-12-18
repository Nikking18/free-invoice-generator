import React, { cache } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { headers } from 'next/headers';
import { and, eq } from 'drizzle-orm';
import { CheckCircle2, Download, ExternalLink, FileText, Lock, ShieldCheck } from 'lucide-react';
import { formatCurrency, formatDate, getInvoiceCurrency } from '../../../lib/calculations';
import { ensureDbReady } from '../../../lib/server/db';
import * as schema from '../../../lib/server/db/schema';
import { loadPublicInvoiceByToken } from '../../../lib/server/delivery';
import { claimOnce, ipRateLimitIdentifier } from '../../../lib/server/rateLimit';
import { getAuthenticatedIdentity } from '../../../lib/server/session';
import { InvoiceTemplateRenderer } from '../../../components/InvoiceTemplateRenderer';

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

export default async function PublicInvoicePage(context: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await context.params;
  const bundle = await getCachedPublicInvoice(token);

  if (!bundle) {
    return (
      <main className="min-h-screen bg-[var(--bg-desk)] flex items-center justify-center p-6">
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
            className="inline-flex items-center justify-center px-5 py-2.5 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-xl transition-colors"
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
  const amountDue = invoice.status === 'Paid' ? 0 : Math.max(0, invoice.balanceDue);
  const amountFormatted = formatCurrency(amountDue, code, symbol);
  const totalFormatted = formatCurrency(invoice.grandTotal, code, symbol);
  const payUrl =
    invoice.status === 'Paid' || amountDue <= 0 ? null : getSafePayUrl(invoice.paymentLink);
  const pdfHref = `/i/${encodeURIComponent(token)}/pdf`;
  const senderName = profile.name || bundle.organizationName;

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
      {/* Sticky Stripe-Grade Client Action Bar */}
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

            {payUrl && (
              <a
                href={payUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[40px] bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold rounded-xl transition-colors shadow-xs"
              >
                <span>Pay Now</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}

            <a
              href={pdfHref}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[40px] bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-xl transition-colors shadow-xs"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download PDF</span>
            </a>
          </div>
        </div>
      </header>

      {/* Main Drafting Desk Invoice Canvas */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-5">
        {invoice.status === 'Paid' && (
          <div className="no-print p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-950 text-xs flex items-center gap-2.5 shadow-2xs">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span className="font-semibold">
              This invoice has been marked as Paid. Thank you for your business!
            </span>
          </div>
        )}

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
            <span>Hosted securely via</span>
            <Link href="/" className="font-semibold text-slate-700 hover:text-slate-900 underline underline-offset-2">
              freeinvoice.live
            </Link>
          </span>
        </div>
      </footer>
    </div>
  );
}
