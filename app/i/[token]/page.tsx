import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { headers } from 'next/headers';
import { and, eq } from 'drizzle-orm';
import { CheckCircle2, Download, ExternalLink, FileText } from 'lucide-react';
import { formatCurrency, formatDate, getInvoiceCurrency } from '../../../lib/calculations';
import { ensureDbReady } from '../../../lib/server/db';
import * as schema from '../../../lib/server/db/schema';
import { loadPublicInvoiceByToken } from '../../../lib/server/delivery';
import { getAuthenticatedIdentity } from '../../../lib/server/session';
import { InvoiceTemplateRenderer } from '../../../components/InvoiceTemplateRenderer';

export const dynamic = 'force-dynamic';

export async function generateMetadata(context: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await context.params;
  const bundle = await loadPublicInvoiceByToken(token);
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
  const bundle = await loadPublicInvoiceByToken(token);

  if (!bundle) {
    return (
      <main className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-gray-200 rounded-sm p-8 text-center space-y-4">
          <FileText className="w-8 h-8 text-gray-400 mx-auto" />
          <h1 className="text-lg font-extrabold text-gray-900">Invoice Link Not Found</h1>
          <p className="text-xs text-gray-600 leading-relaxed">
            This invoice link may be incorrect or the invoice was deleted by the sender.
          </p>
          <Link
            href="/"
            className="inline-block px-4 py-2 bg-gray-900 text-white text-xs font-bold uppercase tracking-wider rounded-sm"
          >
            Visit FreeInvoice
          </Link>
        </div>
      </main>
    );
  }

  // Record client view if the visitor is NOT a member of the owning organization
  try {
    const hdrs = await headers();
    const syntheticReq = new Request('https://www.freeinvoice.live/i/' + encodeURIComponent(token), {
      headers: hdrs,
    });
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
  } catch (err) {
    console.error('[public-invoice] view tracking error:', err);
  }

  const { invoice, profile } = bundle;
  const { code, symbol } = getInvoiceCurrency(invoice, profile);
  const amountDue = invoice.status === 'Paid' ? 0 : invoice.balanceDue;
  const amountFormatted = formatCurrency(
    amountDue > 0 ? amountDue : invoice.grandTotal,
    code,
    symbol
  );
  const payUrl = invoice.status === 'Paid' ? null : getSafePayUrl(invoice.paymentLink);
  const pdfHref = `/i/${encodeURIComponent(token)}/pdf`;

  const statusTone =
    invoice.status === 'Paid'
      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
      : invoice.status === 'Overdue'
        ? 'bg-rose-50 text-rose-800 border-rose-200'
        : invoice.status === 'Viewed'
          ? 'bg-sky-50 text-sky-800 border-sky-200'
          : 'bg-gray-100 text-gray-800 border-gray-200';

  return (
    <div className="min-h-screen bg-[#F4F5F7] text-gray-900 flex flex-col">
      {/* Sticky Client Action Bar */}
      <header className="no-print bg-white border-b border-gray-200 sticky top-0 z-20">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-sm sm:text-base font-extrabold text-gray-900 truncate">
                  {profile.name || bundle.organizationName}
                </h1>
                <span
                  className={`px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider border rounded-sm ${statusTone}`}
                >
                  {invoice.status}
                </span>
              </div>
              <p className="text-xs text-gray-500 mt-0.5">
                Invoice <strong className="text-gray-800">{invoice.invoiceNumber}</strong>
                {invoice.dueDate ? ` · Due ${formatDate(invoice.dueDate)}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap sm:flex-nowrap">
            <div className="text-left sm:text-right mr-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
                {invoice.status === 'Paid' ? 'Paid in Full' : 'Amount Due'}
              </p>
              <p className="text-base font-extrabold font-mono text-gray-900">{amountFormatted}</p>
            </div>

            {payUrl && (
              <a
                href={payUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold uppercase tracking-wider rounded-sm transition-colors shadow-xs"
              >
                <span>Pay Now</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}

            <a
              href={pdfHref}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold uppercase tracking-wider rounded-sm transition-colors shadow-xs"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download PDF</span>
            </a>
          </div>
        </div>
      </header>

      {/* Main Invoice Canvas */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-8 space-y-5">
        {invoice.status === 'Paid' && (
          <div className="no-print p-3.5 bg-emerald-50 border border-emerald-200 rounded-sm text-emerald-950 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span className="font-semibold">
              This invoice has been marked as Paid. Thank you for your business!
            </span>
          </div>
        )}

        <div className="bg-white border border-gray-200 rounded-sm shadow-sm overflow-hidden">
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

      <footer className="no-print py-6 text-center text-[11px] text-gray-500">
        Hosted securely via{' '}
        <Link href="/" className="font-semibold text-gray-700 hover:underline">
          freeinvoice.live
        </Link>
      </footer>
    </div>
  );
}
