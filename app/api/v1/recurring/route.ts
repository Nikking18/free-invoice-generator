import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getEffectivePlan } from '../../../../lib/entitlements';
import {
  RECURRING_FREQUENCIES,
  advanceRecurringDate,
  isValidIsoDate,
  utcIsoDate,
} from '../../../../lib/server/arAutomation';
import { writeAuditLog } from '../../../../lib/server/audit';
import { ensureDbReady } from '../../../../lib/server/db';
import { withOrgScope } from '../../../../lib/server/db/orgScope';
import * as schema from '../../../../lib/server/db/schema';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseJsonBody,
} from '../../../../lib/server/http';
import { fromMinorUnits } from '../../../../lib/server/money';
import { assertPermission } from '../../../../lib/server/permissions';
import { enforceRateLimit } from '../../../../lib/server/rateLimit';
import { requireOrgContext } from '../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CreateRecurringSchema = z.object({
  sourceInvoiceId: z.string().uuid('Source invoice ID must be a valid UUID.'),
  frequency: z.enum(RECURRING_FREQUENCIES),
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
  autoSend: z.boolean().optional().default(false),
  active: z.boolean().optional().default(true),
});

function serializeSchedule(
  sched: typeof schema.recurringSchedules.$inferSelect,
  inv: {
    invoiceNumber: string;
    clientSnapshot: schema.ClientSnapshot;
    grandTotalMu: number;
    currencyCode: string;
    currencySymbol: string;
    status: string;
  } | null
) {
  const currencyCode = inv?.currencyCode.trim() || 'USD';
  return {
    id: sched.id,
    sourceInvoiceId: sched.sourceInvoiceId,
    invoiceNumber: inv?.invoiceNumber ?? '',
    clientName: inv?.clientSnapshot?.name ?? '',
    clientEmail: inv?.clientSnapshot?.email ?? '',
    grandTotal: inv ? fromMinorUnits(inv.grandTotalMu, currencyCode) : 0,
    currencyCode,
    currencySymbol: inv?.currencySymbol ?? '$',
    sourceStatus: inv?.status ?? '',
    frequency: sched.frequency,
    nextRunDate: sched.nextRunDate,
    endDate: sched.endDate ?? null,
    maxRuns: sched.maxRuns ?? null,
    autoSend: sched.autoSend,
    active: sched.active,
    lastRunAt: sched.lastRunAt ? sched.lastRunAt.toISOString() : null,
    runCount: sched.runCount,
    createdAt: sched.createdAt.toISOString(),
    updatedAt: sched.updatedAt.toISOString(),
  };
}

export async function GET(req: Request) {
  try {
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'invoice:read');

    const db = await ensureDbReady();
    const rows = await db
      .select({
        schedule: schema.recurringSchedules,
        invoice: {
          invoiceNumber: schema.invoices.invoiceNumber,
          clientSnapshot: schema.invoices.clientSnapshot,
          grandTotalMu: schema.invoices.grandTotalMu,
          currencyCode: schema.invoices.currencyCode,
          currencySymbol: schema.invoices.currencySymbol,
          status: schema.invoices.status,
        },
      })
      .from(schema.recurringSchedules)
      .leftJoin(
        schema.invoices,
        and(
          eq(schema.recurringSchedules.sourceInvoiceId, schema.invoices.id),
          eq(schema.invoices.organizationId, ctx.organization.id)
        )
      )
      .where(eq(schema.recurringSchedules.organizationId, ctx.organization.id))
      .orderBy(desc(schema.recurringSchedules.createdAt));

    return jsonNoStore({
      schedules: rows.map((row) => serializeSchedule(row.schedule, row.invoice)),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'invoice:privileged_state');

    await enforceRateLimit({
      key: `recurring-write:${ctx.organization.id}`,
      limit: 60,
      windowSeconds: 60,
      req,
    });

    const input = await parseJsonBody(req, CreateRecurringSchema, 16_000);
    const nextRunDate = input.nextRunDate ?? advanceRecurringDate(utcIsoDate(new Date()), input.frequency);
    const db = await ensureDbReady();

    const created = await db.transaction(async (tx) => {
      const scoped = withOrgScope(ctx.organization.id, tx);
      const lockedOrg = await scoped.lockOrgForUpdate();
      if (!lockedOrg) {
        throw new ApiError(404, 'not_found', 'Workspace not found.');
      }
      const effectivePlan = getEffectivePlan(lockedOrg);
      if (effectivePlan !== 'pro' && effectivePlan !== 'business') {
        throw new ApiError(
          403,
          'plan_required',
          'Recurring invoice schedules require Pro or Business.'
        );
      }

      const [sourceInvoice] = await tx
        .select({
          id: schema.invoices.id,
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
          scoped.whereOrg(
            schema.invoices,
            eq(schema.invoices.id, input.sourceInvoiceId)
          )
        )
        .limit(1);

      if (!sourceInvoice) {
        throw new ApiError(404, 'not_found', 'Source invoice not found.');
      }
      if (sourceInvoice.voidedAt || sourceInvoice.status === 'Cancelled') {
        throw new ApiError(409, 'already_voided', 'Voided or cancelled invoices cannot be scheduled for recurrence.');
      }
      const sourceDocType = sourceInvoice.issuerSnapshot?.documentType ?? 'invoice';
      if (sourceDocType === 'quote' || sourceDocType === 'estimate') {
        throw new ApiError(400, 'validation_error', 'Quotes and estimates cannot be scheduled as recurring invoices.');
      }

      const normalizedEndDate =
        input.endDate && input.endDate.trim() ? input.endDate.trim() : null;
      if (normalizedEndDate && normalizedEndDate < nextRunDate) {
        throw new ApiError(
          400,
          'validation_error',
          'endDate cannot be earlier than nextRunDate.'
        );
      }

      const [inserted] = await tx
        .insert(schema.recurringSchedules)
        .values({
          organizationId: ctx.organization.id,
          sourceInvoiceId: sourceInvoice.id,
          frequency: input.frequency,
          nextRunDate,
          endDate: normalizedEndDate,
          maxRuns: input.maxRuns ?? null,
          autoSend: input.autoSend,
          active: input.active,
          createdByUserId: ctx.user.id,
        })
        .returning();

      await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: 'recurring.schedule_created',
          entityType: 'recurring_schedule',
          entityId: inserted.id,
          diff: {
            sourceInvoiceId: sourceInvoice.id,
            invoiceNumber: sourceInvoice.invoiceNumber,
            frequency: inserted.frequency,
            nextRunDate: inserted.nextRunDate,
            endDate: inserted.endDate ?? null,
            maxRuns: inserted.maxRuns ?? null,
            autoSend: inserted.autoSend,
            active: inserted.active,
          },
          req,
        },
        tx
      );

      return serializeSchedule(inserted, sourceInvoice);
    });

    return jsonNoStore({ schedule: created }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
