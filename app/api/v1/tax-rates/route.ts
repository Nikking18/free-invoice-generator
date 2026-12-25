import { and, asc, eq, isNull } from 'drizzle-orm';
import { writeAuditLog } from '../../../../lib/server/audit';
import { getDb } from '../../../../lib/server/db';
import { withOrgScope } from '../../../../lib/server/db/orgScope';
import * as schema from '../../../../lib/server/db/schema';
import {
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseJsonBody,
} from '../../../../lib/server/http';
import { assertPermission } from '../../../../lib/server/permissions';
import { enforceRateLimit } from '../../../../lib/server/rateLimit';
import { requireOrgContext } from '../../../../lib/server/session';
import {
  TaxRateWriteSchema,
  resolveTaxRateNumbers,
  serializeTaxRate,
} from '../../../../lib/server/taxRates';
import { TAX_RATE_PRESETS } from '../../../../lib/taxRatePresets';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'tax_rate:read');

    const url = new URL(req.url);
    const includeArchived = url.searchParams.get('includeArchived') === 'true';

    const whereClause = includeArchived
      ? eq(schema.taxRates.organizationId, ctx.organization.id)
      : and(
          eq(schema.taxRates.organizationId, ctx.organization.id),
          isNull(schema.taxRates.archivedAt)
        );

    const rows = await getDb()
      .select()
      .from(schema.taxRates)
      .where(whereClause)
      .orderBy(asc(schema.taxRates.name));

    return jsonNoStore({
      taxRates: rows.map(serializeTaxRate),
      presets: TAX_RATE_PRESETS,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'tax_rate:write');

    await enforceRateLimit({
      key: `tax-rates-write:${ctx.organization.id}`,
      limit: 60,
      windowSeconds: 60,
      req,
    });

    const input = await parseJsonBody(req, TaxRateWriteSchema, 32_000);
    const { rateBps, ratePpm } = resolveTaxRateNumbers(input);
    const db = getDb();

    const created = await db.transaction(async (tx) => {
      await withOrgScope(ctx.organization.id, tx).lockOrgForUpdate();

      if (input.isDefault) {
        await tx
          .update(schema.taxRates)
          .set({ isDefault: false, updatedAt: new Date() })
          .where(
            and(
              eq(schema.taxRates.organizationId, ctx.organization.id),
              eq(schema.taxRates.isDefault, true),
              isNull(schema.taxRates.archivedAt)
            )
          );
      }

      const [inserted] = await tx
        .insert(schema.taxRates)
        .values({
          organizationId: ctx.organization.id,
          name: input.name,
          regionCode: input.regionCode,
          rateBps,
          ratePpm,
          taxType: input.taxType,
          calculationMode: input.calculationMode,
          statutoryNote: input.statutoryNote,
          isDefault: input.isDefault,
        })
        .returning();

      await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: 'tax_rate.created',
          entityType: 'tax_rate',
          entityId: inserted.id,
          diff: {
            name: inserted.name,
            regionCode: inserted.regionCode,
            rateBps: inserted.rateBps,
            ratePpm: inserted.ratePpm,
            taxType: inserted.taxType,
            isDefault: inserted.isDefault,
          },
          req,
        },
        tx
      );

      return inserted;
    });

    return jsonNoStore({ taxRate: serializeTaxRate(created) }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
