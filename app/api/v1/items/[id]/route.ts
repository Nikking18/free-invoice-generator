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
import { toMinorUnits } from '../../../../../lib/server/money';
import { assertPermission } from '../../../../../lib/server/permissions';
import { ItemWriteSchema } from '../../../../../lib/server/schemas';
import { serializeItem } from '../../../../../lib/server/serializers';
import { requireOrgContext } from '../../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(req: Request, context: RouteContext) {
  try {
    const ctx = await requireOrgContext(req);
    const { id } = await context.params;
    const validId = parseUuidParam(id);

    const row = await ctx.scoped.getItem(validId);
    if (!row) {
      throw new ApiError(404, 'not_found', 'Item not found.');
    }

    return jsonNoStore({ item: serializeItem(row) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: Request, context: RouteContext) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'item:write');

    const { id } = await context.params;
    const validId = parseUuidParam(id);
    const input = await parseJsonBody(req, ItemWriteSchema, 128_000);

    const existing = await ctx.scoped.getItem(validId);
    if (!existing) {
      throw new ApiError(404, 'not_found', 'Item not found.');
    }

    const currencyCode = existing.currencyCode.trim() || 'USD';
    const [updated] = await getDb()
      .update(schema.reusableItems)
      .set({
        name: input.name,
        description: input.description,
        unitType: input.unitType,
        defaultUnitPriceMu: toMinorUnits(input.defaultUnitPrice, currencyCode),
        taxable: input.taxable,
        updatedAt: new Date(),
      })
      .where(
        ctx.scoped.whereOrg(schema.reusableItems, eq(schema.reusableItems.id, validId))
      )
      .returning();

    if (!updated) {
      throw new ApiError(404, 'not_found', 'Item not found.');
    }

    return jsonNoStore({ item: serializeItem(updated) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request, context: RouteContext) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'item:write');

    const { id } = await context.params;
    const validId = parseUuidParam(id);

    const deleted = await getDb()
      .delete(schema.reusableItems)
      .where(
        ctx.scoped.whereOrg(schema.reusableItems, eq(schema.reusableItems.id, validId))
      )
      .returning({ id: schema.reusableItems.id });

    if (deleted.length === 0) {
      throw new ApiError(404, 'not_found', 'Item not found.');
    }

    return jsonNoStore({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
