import { renderStatementPdf } from '../../../../lib/pdf/render';
import { handleApiError, jsonNoStore } from '../../../../lib/server/http';
import { enforceRateLimit, ipRateLimitIdentifier } from '../../../../lib/server/rateLimit';
import { loadPublicStatementByToken } from '../../../../lib/server/statements';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function safeStatementFileName(clientName: string): string {
  const cleaned = (clientName || 'Client')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  return `Statement_${cleaned || 'Client'}.pdf`;
}

export async function GET(
  req: Request,
  context: { params: Promise<{ token: string }> }
) {
  try {
    await enforceRateLimit({
      key: `pubstmtpdf:${ipRateLimitIdentifier(req)}`,
      limit: 20,
      windowSeconds: 300,
      req,
    });

    const { token } = await context.params;
    const bundle = await loadPublicStatementByToken(token);
    if (!bundle) {
      return jsonNoStore(
        { error: 'not_found', message: 'Statement link not found.' },
        404
      );
    }

    const pdfBuffer = await renderStatementPdf(bundle);

    return new Response(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${safeStatementFileName(bundle.client.name)}"`,
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, nofollow',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'ApiError') {
      return handleApiError(err);
    }
    console.error('[public-statement-pdf] render error:', err);
    return jsonNoStore(
      { error: 'server_error', message: 'Could not generate statement PDF.' },
      500
    );
  }
}
