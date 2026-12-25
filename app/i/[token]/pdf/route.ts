import { policyFor, renderInvoicePdf } from '../../../../lib/pdf/render';
import { loadPublicInvoiceByToken } from '../../../../lib/server/delivery';
import { handleApiError, jsonNoStore } from '../../../../lib/server/http';
import { enforceRateLimit, ipRateLimitIdentifier } from '../../../../lib/server/rateLimit';
import { safeFileName } from '../../../../lib/server/renderRequest';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(
  req: Request,
  context: { params: Promise<{ token: string }> }
) {
  try {
    await enforceRateLimit({
      key: `pubpdf:${ipRateLimitIdentifier(req)}`,
      limit: 20,
      windowSeconds: 300,
      req,
    });

    const { token } = await context.params;
    const bundle = await loadPublicInvoiceByToken(token);
    if (!bundle) {
      return jsonNoStore({ error: 'not_found', message: 'Invoice link not found.' }, 404);
    }
    if (bundle.effectivePlan === 'free' && !bundle.sentAt) {
      return jsonNoStore(
        {
          error: 'plan_required',
          message: 'Hosted client PDF downloads require a sent Pro or Business invoice.',
        },
        403
      );
    }

    const pdfBuffer = await renderInvoicePdf(
      bundle.invoice,
      bundle.profile,
      policyFor(bundle.effectivePlan)
    );

    return new Response(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${safeFileName(bundle.invoice.invoiceNumber)}"`,
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, nofollow',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'ApiError') {
      return handleApiError(err);
    }
    console.error('[public-pdf] render error:', err);
    return jsonNoStore(
      { error: 'server_error', message: 'Could not generate invoice PDF.' },
      500
    );
  }
}
