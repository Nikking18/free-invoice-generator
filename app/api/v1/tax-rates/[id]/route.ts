import { and, eq, isNull, ne } from 'drizzle-orm';
import { writeAuditLog } from '../../../../../lib/server/audit';
import { getDb } from '../../../../../lib/server/db';
import { withOrgScope } from '../../../../../lib/server/db/orgScope';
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
import { requireOrgContext } from '../../../../../lib/server/session';
import {
  TaxRateUpdateSchema,
  resolveTaxRateNumbers,
  serializeTaxRate,
} from '../../../../../lib/server/taxRates';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(req: Request, context: RouteContext) {
  try {
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'tax_rate:read');

    const { id } = await context.params;
    const validId = parseUuidParam(id);

    const [row] = await getDb()
      .select()
      .from(schema.taxRates)
      .where(
        and(
          eq(schema.taxRates.organizationId, ctx.organization.id),
          eq(schema.taxRates.id, validId)
        )
      )
      .limit(1);

    if (!row) {
      throw new ApiError(404, 'not_found', 'Tax rate not found.');
    }

    return jsonNoStore({ taxRate: serializeTaxRate(row) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: Request, context: RouteContext) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'tax_rate:write');

    const { id } = await context.params;
    const validId = parseUuidParam(id);
    const input = await parseJsonBody(req, TaxRateUpdateSchema, 32_000);
    const db = getDb();

    const updated = await db.transaction(async (tx) => {
      await withOrgScope(ctx.organization.id, tx).lockOrgForUpdate();

      const [existing] = await tx
        .select()
        .from(schema.taxRates)
        .where(
          and(
            eq(schema.taxRates.organizationId, ctx.organization.id),
            eq(schema.taxRates.id, validId)
          )
        )
        .limit(1);

      if (!existing) {
        throw new ApiError(404, 'not_found', 'Tax rate not found.');
      }

      if (existing.archivedAt) {
        throw new ApiError(409, 'conflict', 'Archived tax rates cannot be edited.');
      }

      const hasRateUpdate =
        input.rateBps !== undefined ||
        input.ratePpm !== undefined ||
        input.ratePercent !== undefined;
      const nextRates = hasRateUpdate
        ? resolveTaxRateNumbers(input)
        : {
            rateBps: existing.rateBps,
            ratePpm: existing.ratePpm ?? existing.rateBps * 100,
          };

      const nextIsDefault = input.isDefault ?? existing.isDefault;
      const now = new Date();

      if (nextIsDefault) {
        await tx
          .update(schema.taxRates)
          .set({ isDefault: false, updatedAt: now })
          .where(
            and(
              eq(schema.taxRates.organizationId, ctx.organization.id),
              eq(schema.taxRates.isDefault, true),
              isNull(schema.taxRates.archivedAt),
              ne(schema.taxRates.id, validId)
            )
          );
      }

      const [saved] = await tx
        .update(schema.taxRates)
        .set({
          name: input.name ?? existing.name,
          regionCode: input.regionCode ?? existing.regionCode,
          rateBps: nextRates.rateBps,
          ratePpm: nextRates.ratePpm,
          taxType: input.taxType ?? existing.taxType,
          statutoryNote: input.statutoryNote ?? existing.statutoryNote,
          isDefault: nextIsDefault,
          updatedAt: now,
        })
        .where(
          and(
            eq(schema.taxRates.organizationId, ctx.organization.id),
            eq(schema.taxRates.id, validId),
            isNull(schema.taxRates.archivedAt)
          )
        )
        .returning();

      if (!saved) {
        throw new ApiError(409, 'conflict', 'Archived tax rates cannot be edited.');
      }

      await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: 'tax_rate.updated',
          entityType: 'tax_rate',
          entityId: saved.id,
          diff: {
            before: {
              name: existing.name,
              regionCode: existing.regionCode,
              rateBps: existing.rateBps,
              ratePpm: existing.ratePpm,
              taxType: existing.taxType,
              isDefault: existing.isDefault,
            },
            after: {
              name: saved.name,
              regionCode: saved.regionCode,
              rateBps: saved.rateBps,
              ratePpm: saved.ratePpm,
              taxType: saved.taxType,
              isDefault: saved.isDefault,
            },
          },
          req,
        },
        tx
      );

      return saved;
    });

    return jsonNoStore({ taxRate: serializeTaxRate(updated) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request, context: RouteContext) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'tax_rate:write');

    const { id } = await context.params;
    const validId = parseUuidParam(id);
    const db = getDb();

    const archived = await db.transaction(async (tx) => {
      await withOrgScope(ctx.organization.id, tx).lockOrgForUpdate();

      const [existing] = await tx
        .select()
        .from(schema.taxRates)
        .where(
          and(
            eq(schema.taxRates.organizationId, ctx.organization.id),
            eq(schema.taxRates.id, validId)
          )
        )
        .limit(1);

      if (!existing) {
        throw new ApiError(404, 'not_found', 'Tax rate not found.');
      }

      if (existing.archivedAt) {
        throw new ApiError(409, 'conflict', 'Tax rate is already archived.');
      }

      const now = new Date();
      const [saved] = await tx
        .update(schema.taxRates)
        .set({
          archivedAt: now,
          isDefault: false,
          updatedAt: now,
        })
        .where(
          and(
            eq(schema.taxRates.organizationId, ctx.organization.id),
            eq(schema.taxRates.id, validId),
            isNull(schema.taxRates.archivedAt)
          )
        )
        .returning();

      if (!saved) {
        throw new ApiError(409, 'conflict', 'Archived tax rates cannot be edited.');
      }

      await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: 'tax_rate.archived',
          entityType: 'tax_rate',
          entityId: saved.id,
          diff: {
            name: existing.name,
            regionCode: existing.regionCode,
            rateBps: existing.rateBps,
            ratePpm: existing.ratePpm,
          },
          req,
        },
        tx
      );

      return saved;
    });

    return jsonNoStore({ ok: true, taxRate: serializeTaxRate(archived) });
  } catch (err) {
    return handleApiError(err);
  }
}
