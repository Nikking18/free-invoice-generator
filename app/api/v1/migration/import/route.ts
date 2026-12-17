import {
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseJsonBody,
} from '../../../../../lib/server/http';
import { runMigrationImport } from '../../../../../lib/server/migration';
import { MigrationImportSchema } from '../../../../../lib/server/schemas';
import { assertOrgRole, requireOrgContext } from '../../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_MIGRATION_BODY_BYTES = 4_500_000;

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertOrgRole(ctx, ['owner', 'admin']);

    const payload = await parseJsonBody(
      req,
      MigrationImportSchema,
      MAX_MIGRATION_BODY_BYTES
    );

    const summary = await runMigrationImport(ctx, payload);
    return jsonNoStore(summary);
  } catch (err) {
    return handleApiError(err);
  }
}
