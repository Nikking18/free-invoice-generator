import { handleApiError, jsonNoStore } from '../../../../../lib/server/http';
import { requireOrgContext } from '../../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const ctx = await requireOrgContext(req);
    const invoiceNumber = await ctx.scoped.computeNextInvoiceNumber();
    return jsonNoStore({ invoiceNumber });
  } catch (err) {
    return handleApiError(err);
  }
}
