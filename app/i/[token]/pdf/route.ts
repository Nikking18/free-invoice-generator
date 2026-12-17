import { policyFor, renderInvoicePdf } from '../../../../lib/pdf/render';
import { loadPublicInvoiceByToken } from '../../../../lib/server/delivery';
import { jsonNoStore } from '../../../../lib/server/http';
import { safeFileName } from '../../../../lib/server/renderRequest';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const bundle = await loadPublicInvoiceByToken(token);
  if (!bundle) {
    return jsonNoStore({ error: 'not_found', message: 'Invoice link not found.' }, 404);
  }

  try {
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
    console.error('[public-pdf] render error:', err);
    return jsonNoStore(
      { error: 'server_error', message: 'Could not generate invoice PDF.' },
      500
    );
  }
}
