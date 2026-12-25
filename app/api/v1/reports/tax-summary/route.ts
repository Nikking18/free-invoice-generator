import { ensureDbReady } from '../../../../../lib/server/db';
import { handleApiError, jsonNoStore } from '../../../../../lib/server/http';
import { assertPermission } from '../../../../../lib/server/permissions';
import { requireOrgContext } from '../../../../../lib/server/session';
import { buildWorkspaceTaxSummary } from '../../../../../lib/server/taxSummary';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'invoice:read');

    const { searchParams } = new URL(req.url);
    const db = await ensureDbReady();

    const summary = await buildWorkspaceTaxSummary(db, ctx.organization.id, {
      taxYear: searchParams.get('taxYear'),
      regime: searchParams.get('regime'),
      from: searchParams.get('from'),
      to: searchParams.get('to'),
      includeDrafts: searchParams.get('includeDrafts') === 'true',
    });

    return jsonNoStore({
      period: summary.period,
      byCurrency: summary.byCurrency,
      invoiceCount: summary.matchingInvoiceIds.length,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
