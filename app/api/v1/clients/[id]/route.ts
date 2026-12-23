import { eq } from 'drizzle-orm';
import { getDb } from '../../../../../lib/server/db';
import * as schema from '../../../../../lib/server/db/schema';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseJsonBody,
  parseUuidParam,
} from '../../../../../lib/server/http';
import { assertPermission } from '../../../../../lib/server/permissions';
import { ClientWriteSchema } from '../../../../../lib/server/schemas';
import { normalizePhoneE164, serializeClient } from '../../../../../lib/server/serializers';
import { requireOrgContext } from '../../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(req: Request, context: RouteContext) {
  try {
    const ctx = await requireOrgContext(req);
    const { id } = await context.params;
    const validId = parseUuidParam(id);

    const row = await ctx.scoped.getClient(validId);
    if (!row) {
      throw new ApiError(404, 'not_found', 'Client not found.');
    }

    return jsonNoStore({ client: serializeClient(row) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: Request, context: RouteContext) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'client:write');

    const { id } = await context.params;
    const validId = parseUuidParam(id);
    const input = await parseJsonBody(req, ClientWriteSchema, 128_000);

    const [updated] = await getDb()
      .update(schema.clients)
      .set({
        name: input.name,
        company: input.company,
        email: input.email,
        phone: input.phone,
        phoneE164: normalizePhoneE164(input.phone),
        taxId: input.taxId,
        address: input.address,
        notes: input.notes,
        updatedAt: new Date(),
      })
      .where(ctx.scoped.whereOrg(schema.clients, eq(schema.clients.id, validId)))
      .returning();

    if (!updated) {
      throw new ApiError(404, 'not_found', 'Client not found.');
    }

    return jsonNoStore({ client: serializeClient(updated) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request, context: RouteContext) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'client:write');

    const { id } = await context.params;
    const validId = parseUuidParam(id);

    const deleted = await getDb()
      .delete(schema.clients)
      .where(ctx.scoped.whereOrg(schema.clients, eq(schema.clients.id, validId)))
      .returning({ id: schema.clients.id });

    if (deleted.length === 0) {
      throw new ApiError(404, 'not_found', 'Client not found.');
    }

    return jsonNoStore({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
