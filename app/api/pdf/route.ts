import { waitUntil } from '@vercel/functions';
import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import type { BusinessProfile, Invoice } from '../../../lib/types';
import { renderInvoicePdf, policyFor } from '../../../lib/pdf/render';
import { assertSameOrigin, handleApiError } from '../../../lib/server/http';
import { clientIp, dailyIpHash } from '../../../lib/server/ip';
import { loadOrgLogoDataUri } from '../../../lib/server/logo';
import {
  consumeFreeMonthlyQuota,
  recordUnlimitedPdfExport,
  refundFreeMonthlyQuota,
} from '../../../lib/server/monthlyQuota';
import { consumeGuestQuota, refundGuestQuota } from '../../../lib/server/quota';
import { assertPermission } from '../../../lib/server/permissions';
import { enforceRateLimit } from '../../../lib/server/rateLimit';
import { getOptionalOrgContext } from '../../../lib/server/session';
import { verifyTurnstile } from '../../../lib/server/turnstile';
import {
  invoiceContentHash,
  MAX_RENDER_BODY_BYTES,
  RenderRequestSchema,
  safeFileName,
} from '../../../lib/server/renderRequest';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const AUTH_PDF_BURST_LIMIT = 60;
const AUTH_PDF_BURST_WINDOW_SECONDS = 60;

function json(body: unknown, status: number, headers: Record<string, string> = {}) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', ...headers },
  });
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
  } catch (err) {
    return handleApiError(err);
  }

  const contentType = (req.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    return json(
      {
        error: 'unsupported_media_type',
        message: 'Content-Type must be application/json.',
      },
      415
    );
  }

  const length = Number(req.headers.get('content-length') ?? 0);
  if (length > MAX_RENDER_BODY_BYTES) {
    return json(
      { error: 'payload_too_large', message: 'Invoice is too large to render.' },
      413
    );
  }

  let parsed;
  try {
    const raw = await req.text();
    if (Buffer.byteLength(raw, 'utf8') > MAX_RENDER_BODY_BYTES) {
      return json(
        { error: 'payload_too_large', message: 'Invoice is too large to render.' },
        413
      );
    }
    parsed = RenderRequestSchema.parse(JSON.parse(raw));
  } catch (err) {
    const details =
      err instanceof ZodError
        ? err.issues
            .slice(0, 5)
            .map((i) => `${i.path.join('.')}: ${i.message}`)
        : undefined;
    return json(
      {
        error: 'validation_error',
        message: 'The invoice data is invalid.',
        details,
      },
      400
    );
  }

  const invoice = parsed.invoice as Invoice;
  const profile = parsed.profile as BusinessProfile;
  const contentHash = invoiceContentHash(invoice);

  const ctx = await getOptionalOrgContext(req);

  // Branch 1: Anonymous Guest (Stage 1 path — zero Postgres wake)
  if (!ctx) {
    const ip = clientIp(req.headers);
    const ipHash = dailyIpHash(ip);

    const human = await verifyTurnstile(parsed.turnstileToken, ip);
    if (!human) {
      return json(
        {
          error: 'bot_check',
          message: 'Security check failed. Please refresh the page and try again.',
        },
        403
      );
    }

    const quota = await consumeGuestQuota(ipHash, contentHash);
    const quotaHeaders: Record<string, string> = {
      'X-Plan': 'guest',
      'X-Quota-Limit': String(quota.limit),
      'X-Quota-Remaining': String(quota.remaining),
      'X-Quota-Reset': quota.resetsAt,
      'X-Quota-Period': 'day',
    };
    if (!quota.allowed) {
      return json(
        {
          error: 'quota',
          plan: 'guest',
          message: `You've used your ${quota.limit} free guest PDFs for today on this network.`,
          quota: {
            limit: quota.limit,
            used: quota.used,
            remaining: 0,
            period: 'day',
            resetsAt: quota.resetsAt,
          },
        },
        429,
        quotaHeaders
      );
    }

    try {
      const pdf = await renderInvoicePdf(invoice, profile, policyFor('guest'));
      return pdfResponse(pdf, invoice.invoiceNumber, quotaHeaders);
    } catch (err) {
      if (!quota.retry) await refundGuestQuota(ipHash, contentHash);
      console.error('[pdf] render failed:', err);
      return json(
        {
          error: 'server_error',
          message: 'Could not generate the PDF. Please try again.',
        },
        500
      );
    }
  }

  // Prevent read-only VIEWER/APPROVERs from submitting arbitrary client JSON to be stamped with the org's logo.
  // Read-only roles download authoritative saved PDFs via GET /api/v1/invoices/[id]/pdf instead.
  try {
    assertPermission(ctx, 'invoice:write_draft');
  } catch (err) {
    return handleApiError(err);
  }

  // Authenticated burst rate limit (60 renders / 60s per org across Free, Pro Trial, Pro, and Business)
  // Prevents a compromised account or runaway script from DoS'ing serverless PDF rendering.
  try {
    await enforceRateLimit({
      key: `pdf:org:${ctx.organization.id}`,
      limit: AUTH_PDF_BURST_LIMIT,
      windowSeconds: AUTH_PDF_BURST_WINDOW_SECONDS,
      req,
    });
  } catch (err) {
    return handleApiError(err);
  }

  // Branch 2: Signed-in Free Workspace (10 PDFs/month, watermark-free, no custom logo on export)
  if (ctx.effectivePlan === 'free') {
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
      const safeFreeProfile: BusinessProfile = { ...profile, logoBase64: '' };
      const pdf = await renderInvoicePdf(
        invoice,
        safeFreeProfile,
        policyFor('free')
      );
      return pdfResponse(pdf, invoice.invoiceNumber, quotaHeaders);
    } catch (err) {
      if (!quota.retry) {
        await refundFreeMonthlyQuota(ctx.organization.id, contentHash);
      }
      console.error('[pdf] free render failed:', err);
      return json(
        {
          error: 'server_error',
          message: 'Could not generate the PDF. Please try again.',
        },
        500
      );
    }
  }

  // Branch 3: Pro Trial / Pro / Business (unlimited PDFs + server-loaded sanitized cloud logo)
  try {
    const dbProfile = await ctx.scoped.getDefaultProfile();
    const cloudLogo = await loadOrgLogoDataUri(dbProfile?.logoStorageKey);
    const safeCloudProfile: BusinessProfile = {
      ...profile,
      logoBase64: cloudLogo,
    };
    const pdf = await renderInvoicePdf(
      invoice,
      safeCloudProfile,
      policyFor(ctx.effectivePlan)
    );
    const recordPromise = recordUnlimitedPdfExport(ctx.organization.id);
    try {
      waitUntil(recordPromise);
    } catch {
      void recordPromise;
    }
    return pdfResponse(pdf, invoice.invoiceNumber, {
      'X-Plan': ctx.effectivePlan,
    });
  } catch (err) {
    console.error('[pdf] pro render failed:', err);
    return json(
      {
        error: 'server_error',
        message: 'Could not generate the PDF. Please try again.',
      },
      500
    );
  }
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
      'X-Content-Type-Options': 'nosniff',
      ...extra,
    },
  });
}
