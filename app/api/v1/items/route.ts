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
import { toMinorUnits } from '../../../../lib/server/money';
import { assertPermission } from '../../../../lib/server/permissions';
import { ItemWriteSchema } from '../../../../lib/server/schemas';
import { enforceRateLimit } from '../../../../lib/server/rateLimit';
import { serializeItem } from '../../../../lib/server/serializers';
import { requireOrgContext } from '../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const ctx = await requireOrgContext(req);
    const rows = await ctx.scoped.listItems();
    return jsonNoStore({ items: rows.map(serializeItem) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'item:write');
    await enforceRateLimit({
      key: `crud-write:${ctx.organization.id}`,
      limit: 120,
      windowSeconds: 60,
      req,
    });

    const input = await parseJsonBody(req, ItemWriteSchema, 128_000);
    const db = getDb();

    const created = await db.transaction(async (tx) => {
      const scoped = withOrgScope(ctx.organization.id, tx);
      const lockedOrg = await scoped.lockOrgForUpdate();
      const effectivePlan = getEffectivePlan(lockedOrg ?? ctx.organization);

      if (effectivePlan === 'free') {
        const current = await scoped.countItems();
        if (current >= FREE_CLOUD_LIMITS.maxItems) {
          throw planLimitError('items', current, FREE_CLOUD_LIMITS.maxItems);
        }
      }

      const defaultProfile = await scoped.getDefaultProfile();
      const currencyCode = defaultProfile?.defaultCurrency.trim() || 'USD';

      const [inserted] = await tx
        .insert(schema.reusableItems)
        .values({
          organizationId: ctx.organization.id,
          name: input.name,
          description: input.description,
          unitType: input.unitType,
          currencyCode,
          defaultUnitPriceMu: toMinorUnits(input.defaultUnitPrice, currencyCode),
          taxable: input.taxable,
        })
        .returning();

      return inserted;
    });

    return jsonNoStore({ item: serializeItem(created) }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
