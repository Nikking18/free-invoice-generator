import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import type { BusinessProfile, Invoice } from '../../../lib/types';
import { renderInvoicePdf, policyFor } from '../../../lib/pdf/render';
import { clientIp, dailyIpHash } from '../../../lib/server/ip';
import { consumeGuestQuota, refundGuestQuota } from '../../../lib/server/quota';
import { verifyTurnstile } from '../../../lib/server/turnstile';
import {
  invoiceContentHash,
  MAX_RENDER_BODY_BYTES,
  RenderRequestSchema,
  safeFileName,
} from '../../../lib/server/renderRequest';
import type { Plan } from '../../../lib/entitlements';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function json(body: unknown, status: number, headers: Record<string, string> = {}) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

export async function POST(req: Request) {
  const length = Number(req.headers.get('content-length') ?? 0);
  if (length > MAX_RENDER_BODY_BYTES) {
    return json({ error: 'too_large', message: 'Invoice is too large to render.' }, 413);
  }

  let parsed;
  try {
    const raw = await req.text();
    if (raw.length > MAX_RENDER_BODY_BYTES) {
      return json({ error: 'too_large', message: 'Invoice is too large to render.' }, 413);
    }
    parsed = RenderRequestSchema.parse(JSON.parse(raw));
  } catch (err) {
    const detail = err instanceof ZodError ? err.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`) : undefined;
    return json({ error: 'invalid', message: 'The invoice data is invalid.', detail }, 400);
  }

  // Stage 1: everyone is a guest. Stage 2 resolves the signed-in workspace's plan here.
  const plan: Plan = 'guest';
  const invoice = parsed.invoice as Invoice;
  const profile = parsed.profile as BusinessProfile;

  const ip = clientIp(req.headers);
  const ipHash = dailyIpHash(ip);
  const contentHash = invoiceContentHash(invoice);
  let quotaHeaders: Record<string, string> = {};

  if (plan === 'guest') {
    const human = await verifyTurnstile(parsed.turnstileToken, ip);
    if (!human) {
      return json({ error: 'bot_check', message: 'Security check failed. Please refresh the page and try again.' }, 403);
    }

    const quota = await consumeGuestQuota(ipHash, contentHash);
    quotaHeaders = {
      'X-Quota-Limit': String(quota.limit),
      'X-Quota-Remaining': String(quota.remaining),
      'X-Quota-Reset': quota.resetsAt,
    };
    if (!quota.allowed) {
      return json(
        {
          error: 'quota',
          message: `You've used your ${quota.limit} free guest PDFs for today on this network.`,
          quota: { limit: quota.limit, remaining: 0, resetsAt: quota.resetsAt },
        },
        429,
        quotaHeaders
      );
    }

    try {
      const pdf = await renderInvoicePdf(invoice, profile, policyFor(plan));
      return pdfResponse(pdf, invoice.invoiceNumber, quotaHeaders);
    } catch (err) {
      if (!quota.retry) await refundGuestQuota(ipHash, contentHash);
      console.error('[pdf] render failed:', err);
      return json({ error: 'render_failed', message: 'Could not generate the PDF. Please try again.' }, 500, quotaHeaders);
    }
  }

  try {
    const pdf = await renderInvoicePdf(invoice, profile, policyFor(plan));
    return pdfResponse(pdf, invoice.invoiceNumber, quotaHeaders);
  } catch (err) {
    console.error('[pdf] render failed:', err);
    return json({ error: 'render_failed', message: 'Could not generate the PDF. Please try again.' }, 500);
  }
}

function pdfResponse(pdf: Buffer, invoiceNumber: string, extra: Record<string, string>) {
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
