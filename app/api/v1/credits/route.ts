import { desc } from 'drizzle-orm';
import { getDb } from '../../../../lib/server/db';
import * as schema from '../../../../lib/server/db/schema';
import { handleApiError, jsonNoStore } from '../../../../lib/server/http';
import { serializeCreditNote } from '../../../../lib/server/payments';
import { assertPermission } from '../../../../lib/server/permissions';
import { requireOrgContext } from '../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'invoice:read');

    const rows = await getDb()
      .select()
      .from(schema.creditNotes)
      .where(ctx.scoped.eqOrg(schema.creditNotes))
      .orderBy(desc(schema.creditNotes.createdAt));

    return jsonNoStore({
      credits: rows.map(serializeCreditNote),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
