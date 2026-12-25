import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getEffectivePlan } from '../../../../../lib/entitlements';
import { RECURRING_FREQUENCIES, isValidIsoDate } from '../../../../../lib/server/arAutomation';
import { writeAuditLog } from '../../../../../lib/server/audit';
import { ensureDbReady } from '../../../../../lib/server/db';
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
import { fromMinorUnits } from '../../../../../lib/server/money';
import { assertPermission } from '../../../../../lib/server/permissions';
import { requireOrgContext } from '../../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

const UpdateRecurringSchema = z
  .object({
    frequency: z.enum(RECURRING_FREQUENCIES).optional(),
    nextRunDate: z
      .string()
      .trim()
      .refine(isValidIsoDate, 'nextRunDate must be a valid YYYY-MM-DD calendar date.')
      .optional(),
    endDate: z
      .union([
        z.literal(''),
        z.string().trim().refine(isValidIsoDate, 'endDate must be a valid YYYY-MM-DD calendar date.'),
      ])
      .nullable()
      .optional(),
    maxRuns: z.number().int().min(1).max(1000).nullable().optional(),
    autoSend: z.boolean().optional(),
    active: z.boolean().optional(),
  })
  .refine(
    (obj) =>
      obj.frequency !== undefined ||
      obj.nextRunDate !== undefined ||
      obj.endDate !== undefined ||
      obj.maxRuns !== undefined ||
      obj.autoSend !== undefined ||
      obj.active !== undefined,
    'Provide at least one field to update.'
  );

export async function PATCH(req: Request, context: RouteContext) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'invoice:privileged_state');

    const { id } = await context.params;
    const validId = parseUuidParam(id);
    const input = await parseJsonBody(req, UpdateRecurringSchema, 8_000);
    const db = await ensureDbReady();
    const now = new Date();

    const updated = await db.transaction(async (tx) => {
      const scoped = withOrgScope(ctx.organization.id, tx);
      const lockedOrg = await scoped.lockOrgForUpdate();
      if (!lockedOrg) {
        throw new ApiError(404, 'not_found', 'Workspace not found.');
      }

      const [existing] = await tx
        .select()
        .from(schema.recurringSchedules)
        .where(
          and(
            eq(schema.recurringSchedules.id, validId),
            eq(schema.recurringSchedules.organizationId, ctx.organization.id)
          )
        )
        .for('update')
        .limit(1);

      if (!existing) {
        throw new ApiError(404, 'not_found', 'Recurring schedule not found.');
      }

      const effectivePlan = getEffectivePlan(lockedOrg);
      const nextAutoSend = input.autoSend ?? existing.autoSend;
      const nextActive = input.active ?? existing.active;
      const isPauseOnly =
        input.active === false &&
        input.autoSend === undefined &&
        input.frequency === undefined &&
        input.nextRunDate === undefined &&
        input.endDate === undefined &&
        input.maxRuns === undefined;
      if (effectivePlan !== 'pro' && effectivePlan !== 'business' && !isPauseOnly) {
        throw new ApiError(
          403,
          'plan_required',
          'Recurring invoice schedules require Pro or Business.'
        );
      }
      const [sourceInv] = await tx
        .select({
          invoiceNumber: schema.invoices.invoiceNumber,
          clientSnapshot: schema.invoices.clientSnapshot,
          issuerSnapshot: schema.invoices.issuerSnapshot,
          grandTotalMu: schema.invoices.grandTotalMu,
          currencyCode: schema.invoices.currencyCode,
          currencySymbol: schema.invoices.currencySymbol,
          status: schema.invoices.status,
          voidedAt: schema.invoices.voidedAt,
        })
        .from(schema.invoices)
        .where(
          and(
            eq(schema.invoices.id, existing.sourceInvoiceId),
            eq(schema.invoices.organizationId, ctx.organization.id)
          )
        )
        .limit(1);

      if (nextActive && sourceInv) {
        if (sourceInv.voidedAt || sourceInv.status === 'Cancelled') {
          throw new ApiError(409, 'already_voided', 'Cannot resume a recurring schedule for a voided or cancelled invoice.');
        }
        const docType = sourceInv.issuerSnapshot?.documentType ?? 'invoice';
        if (docType === 'quote' || docType === 'estimate') {
          throw new ApiError(400, 'validation_error', 'Quotes and estimates cannot be scheduled as recurring invoices.');
        }
      }

      const nextEndDate =
        input.endDate === undefined
          ? existing.endDate
          : input.endDate && input.endDate.trim()
            ? input.endDate.trim()
            : null;
      const nextMaxRuns =
        input.maxRuns === undefined ? existing.maxRuns : input.maxRuns;
      const resolvedNextRunDate = input.nextRunDate ?? existing.nextRunDate;
      if (nextEndDate && nextEndDate < resolvedNextRunDate) {
        throw new ApiError(
          400,
          'validation_error',
          'endDate cannot be earlier than nextRunDate.'
        );
      }

      const [saved] = await tx
        .update(schema.recurringSchedules)
        .set({
          frequency: input.frequency ?? existing.frequency,
          nextRunDate: resolvedNextRunDate,
          endDate: nextEndDate,
          maxRuns: nextMaxRuns,
          autoSend: nextAutoSend,
          active: nextActive,
          updatedAt: now,
        })
        .where(
          and(
            eq(schema.recurringSchedules.id, validId),
            eq(schema.recurringSchedules.organizationId, ctx.organization.id)
          )
        )
        .returning();

      const inv = sourceInv;

      await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: 'recurring.schedule_updated',
          entityType: 'recurring_schedule',
          entityId: validId,
          diff: {
            previous: {
              frequency: existing.frequency,
              nextRunDate: existing.nextRunDate,
              endDate: existing.endDate ?? null,
              maxRuns: existing.maxRuns ?? null,
              autoSend: existing.autoSend,
              active: existing.active,
            },
            next: {
              frequency: saved.frequency,
              nextRunDate: saved.nextRunDate,
              endDate: saved.endDate ?? null,
              maxRuns: saved.maxRuns ?? null,
              autoSend: saved.autoSend,
              active: saved.active,
            },
          },
          req,
        },
        tx
      );

      const currencyCode = inv?.currencyCode.trim() || 'USD';
      return {
        id: saved.id,
        sourceInvoiceId: saved.sourceInvoiceId,
        invoiceNumber: inv?.invoiceNumber ?? '',
        clientName: inv?.clientSnapshot?.name ?? '',
        clientEmail: inv?.clientSnapshot?.email ?? '',
        grandTotal: inv ? fromMinorUnits(inv.grandTotalMu, currencyCode) : 0,
        currencyCode,
        currencySymbol: inv?.currencySymbol ?? '$',
        sourceStatus: inv?.status ?? '',
        frequency: saved.frequency,
        nextRunDate: saved.nextRunDate,
        endDate: saved.endDate ?? null,
        maxRuns: saved.maxRuns ?? null,
        autoSend: saved.autoSend,
        active: saved.active,
        lastRunAt: saved.lastRunAt ? saved.lastRunAt.toISOString() : null,
        runCount: saved.runCount,
        createdAt: saved.createdAt.toISOString(),
        updatedAt: saved.updatedAt.toISOString(),
      };
    });

    return jsonNoStore({ schedule: updated });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request, context: RouteContext) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'invoice:privileged_state');

    const { id } = await context.params;
    const validId = parseUuidParam(id);
    const db = await ensureDbReady();

    await db.transaction(async (tx) => {
      const [deleted] = await tx
        .delete(schema.recurringSchedules)
        .where(
          and(
            eq(schema.recurringSchedules.id, validId),
            eq(schema.recurringSchedules.organizationId, ctx.organization.id)
          )
        )
        .returning();

      if (!deleted) {
        throw new ApiError(404, 'not_found', 'Recurring schedule not found.');
      }

      await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: 'recurring.schedule_deleted',
          entityType: 'recurring_schedule',
          entityId: validId,
          diff: {
            sourceInvoiceId: deleted.sourceInvoiceId,
            frequency: deleted.frequency,
            nextRunDate: deleted.nextRunDate,
            runCount: deleted.runCount,
          },
          req,
        },
        tx
      );
    });

    return jsonNoStore({ ok: true, id: validId });
  } catch (err) {
    return handleApiError(err);
  }
}
