import { NextResponse } from 'next/server';
import { policyFor, renderInvoicePdf } from '../../../../../../lib/pdf/render';
import {
  handleApiError,
  parseUuidParam,
} from '../../../../../../lib/server/http';
import { loadOrgLogoDataUri } from '../../../../../../lib/server/logo';
import {
  consumeFreeMonthlyQuota,
  recordUnlimitedPdfExport,
  refundFreeMonthlyQuota,
} from '../../../../../../lib/server/monthlyQuota';
import { enforceRateLimit } from '../../../../../../lib/server/rateLimit';
import {
  invoiceContentHash,
  safeFileName,
} from '../../../../../../lib/server/renderRequest';
import {
  serializeInvoice,
  serializeProfile,
} from '../../../../../../lib/server/serializers';
import { requireOrgContext } from '../../../../../../lib/server/session';
import type { BusinessProfile } from '../../../../../../lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const AUTH_PDF_BURST_LIMIT = 60;
const AUTH_PDF_BURST_WINDOW_SECONDS = 60;

function json(body: unknown, status: number, headers: Record<string, string> = {}) {
  return NextResponse.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      ...headers,
    },
  });
}

function pdfResponse(
  pdf: Buffer,
  invoiceNumber: string,
  extra: Record<string, string>
) {
  return new Response(new Uint8Array(pdf), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${safeFileName(invoiceNumber)}"`,
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'X-Content-Type-Options': 'nosniff',
      ...extra,
    },
  });
}

/**
 * Authoritative saved-invoice PDF download for authenticated org members (including read-only VIEWERs).
 * Always renders strictly from the persisted Postgres invoice & profile records — never arbitrary client JSON.
 */
export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireOrgContext(req);
    await enforceRateLimit({
      key: `pdf:org:${ctx.organization.id}`,
      limit: AUTH_PDF_BURST_LIMIT,
      windowSeconds: AUTH_PDF_BURST_WINDOW_SECONDS,
      req,
    });

    const { id } = await context.params;
    const validId = parseUuidParam(id);

    const [record, profileRow] = await Promise.all([
      ctx.scoped.getInvoiceWithItems(validId),
      ctx.scoped.getDefaultProfile(),
    ]);
    if (!record) {
      return json({ error: 'not_found', message: 'Invoice not found.' }, 404);
    }

    const invoice = serializeInvoice(record.invoice, record.lineItems);
    const profile: BusinessProfile = serializeProfile(profileRow);

    if (record.invoice.issuerSnapshot) {
      profile.name = record.invoice.issuerSnapshot.name || profile.name;
      profile.ownerName = record.invoice.issuerSnapshot.ownerName || profile.ownerName;
      profile.email = record.invoice.issuerSnapshot.email || profile.email;
      profile.phone = record.invoice.issuerSnapshot.phone || profile.phone;
      profile.website = record.invoice.issuerSnapshot.website || profile.website;
      profile.address = record.invoice.issuerSnapshot.address || profile.address;
      profile.taxId = record.invoice.issuerSnapshot.taxId || profile.taxId;
    }

    const policy = policyFor(ctx.effectivePlan);

    if (ctx.effectivePlan === 'free') {
      const contentHash = invoiceContentHash(invoice);
      const quota = await consumeFreeMonthlyQuota(ctx.organization.id, contentHash);
      const quotaHeaders: Record<string, string> = {
        'X-Plan': 'free',
        'X-Quota-Limit': String(quota.limit),
        'X-Quota-Remaining': String(quota.remaining),
        'X-Quota-Reset': quota.resetsAt,
        'X-Quota-Period': 'month',
      };

      if (!quota.allowed) {
        return json(
          {
            error: 'quota',
            plan: 'free',
            message:
              "You've used your 10 free PDFs for this month. Upgrade to Pro for unlimited PDFs and custom logos.",
            quota: {
              limit: quota.limit,
              used: quota.used,
              remaining: 0,
              period: 'month',
              resetsAt: quota.resetsAt,
            },
          },
          429,
          quotaHeaders
        );
      }

      try {
        const pdf = await renderInvoicePdf(
          invoice,
          { ...profile, logoBase64: '' },
          policy
        );
        return pdfResponse(pdf, invoice.invoiceNumber, quotaHeaders);
      } catch (err) {
        if (!quota.retry) {
          await refundFreeMonthlyQuota(ctx.organization.id, contentHash);
        }
        console.error('[saved-pdf] free render failed:', err);
        return json(
          {
            error: 'server_error',
            message: 'Could not generate the PDF. Please try again.',
          },
          500
        );
      }
    }

    const cloudLogo = policy.logoOnExport
      ? await loadOrgLogoDataUri(profileRow?.logoStorageKey)
      : '';
    const pdf = await renderInvoicePdf(
      invoice,
      { ...profile, logoBase64: cloudLogo },
      policy
    );
    void recordUnlimitedPdfExport(ctx.organization.id);
    return pdfResponse(pdf, invoice.invoiceNumber, {
      'X-Plan': ctx.effectivePlan,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
