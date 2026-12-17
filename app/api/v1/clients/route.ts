import { FREE_CLOUD_LIMITS, getEffectivePlan } from '../../../../lib/entitlements';
import { getDb } from '../../../../lib/server/db';
import { withOrgScope } from '../../../../lib/server/db/orgScope';
import * as schema from '../../../../lib/server/db/schema';
import {
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseJsonBody,
  planLimitError,
} from '../../../../lib/server/http';
import { ClientWriteSchema } from '../../../../lib/server/schemas';
import { normalizePhoneE164, serializeClient } from '../../../../lib/server/serializers';
import { assertOrgRole, requireOrgContext } from '../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const ctx = await requireOrgContext(req);
    const rows = await ctx.scoped.listClients();
    return jsonNoStore({ clients: rows.map(serializeClient) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertOrgRole(ctx, ['owner', 'admin', 'member']);

    const input = await parseJsonBody(req, ClientWriteSchema, 128_000);
    const db = getDb();

    const created = await db.transaction(async (tx) => {
      const scoped = withOrgScope(ctx.organization.id, tx);
      const lockedOrg = await scoped.lockOrgForUpdate();
      const effectivePlan = getEffectivePlan(lockedOrg ?? ctx.organization);

      if (effectivePlan === 'free') {
        const current = await scoped.countClients();
        if (current >= FREE_CLOUD_LIMITS.maxClients) {
          throw planLimitError('clients', current, FREE_CLOUD_LIMITS.maxClients);
        }
      }

      const [inserted] = await tx
        .insert(schema.clients)
        .values({
          organizationId: ctx.organization.id,
          name: input.name,
          company: input.company,
          email: input.email,
          phone: input.phone,
          phoneE164: normalizePhoneE164(input.phone),
          taxId: input.taxId,
          address: input.address,
          notes: input.notes,
        })
        .returning();

      return inserted;
    });

    return jsonNoStore({ client: serializeClient(created) }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
