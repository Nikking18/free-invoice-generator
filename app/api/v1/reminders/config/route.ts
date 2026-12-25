import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { writeAuditLog } from '../../../../../lib/server/audit';
import { ensureDbReady } from '../../../../../lib/server/db';
import * as schema from '../../../../../lib/server/db/schema';
import {
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseJsonBody,
} from '../../../../../lib/server/http';
import { assertPermission } from '../../../../../lib/server/permissions';
import { enforceRateLimit } from '../../../../../lib/server/rateLimit';
import { requireOrgContext } from '../../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DEFAULT_REMINDER_OFFSETS = [-3, 1, 7, 14] as const;

const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

const ReminderConfigSchema = z
  .object({
    offsets: z
      .array(z.number().int().min(-60).max(180))
      .min(1, 'Select at least 1 reminder day offset.')
      .max(8, 'Configure up to 8 reminder offsets.')
      .transform((arr) => [...new Set(arr)].sort((a, b) => a - b))
      .optional(),
    subjectTemplate: z
      .string()
      .max(200)
      .optional()
      .transform((v) =>
        v === undefined
          ? undefined
          : v.replace(/[\r\n\u0000-\u001F\u007F]+/g, ' ').trim() || undefined
      ),
    bodyTemplate: z
      .string()
      .max(1000)
      .optional()
      .transform((v) =>
        v === undefined
          ? undefined
          : v.replace(CONTROL_CHARS_RE, '').trim() || undefined
      ),
    resetToDefault: z.boolean().optional(),
  })
  .refine(
    (data) => data.resetToDefault === true || (Array.isArray(data.offsets) && data.offsets.length > 0),
    {
      path: ['offsets'],
      message: 'Provide at least 1 reminder day offset or set resetToDefault=true.',
    }
  );

export async function GET(req: Request) {
  try {
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'invoice:read');

    const db = await ensureDbReady();
    const [orgRow] = await db
      .select({ reminderConfigJson: schema.organization.reminderConfigJson })
      .from(schema.organization)
      .where(eq(schema.organization.id, ctx.organization.id))
      .limit(1);

    const saved = orgRow?.reminderConfigJson ?? null;
    const config: schema.ReminderConfig =
      saved && Array.isArray(saved.offsets) && saved.offsets.length > 0
        ? saved
        : { offsets: [...DEFAULT_REMINDER_OFFSETS] };

    return jsonNoStore({
      config,
      isCustom: Boolean(saved),
      defaultOffsets: [...DEFAULT_REMINDER_OFFSETS],
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: Request) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'profile:write');

    await enforceRateLimit({
      key: `reminders-config:${ctx.organization.id}`,
      limit: 30,
      windowSeconds: 60,
      req,
    });

    const input = await parseJsonBody(req, ReminderConfigSchema, 8_000);
    const db = await ensureDbReady();

    const nextConfig: schema.ReminderConfig | null = input.resetToDefault
      ? null
      : {
          offsets: input.offsets ?? [...DEFAULT_REMINDER_OFFSETS],
          ...(input.subjectTemplate ? { subjectTemplate: input.subjectTemplate } : {}),
          ...(input.bodyTemplate ? { bodyTemplate: input.bodyTemplate } : {}),
        };

    await db.transaction(async (tx) => {
      await tx
        .update(schema.organization)
        .set({
          reminderConfigJson: nextConfig,
          updatedAt: new Date(),
        })
        .where(eq(schema.organization.id, ctx.organization.id));

      await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: 'organization.reminder_config_updated',
          entityType: 'organization',
          entityId: ctx.organization.id,
          diff: {
            resetToDefault: Boolean(input.resetToDefault),
            offsets: nextConfig?.offsets ?? [...DEFAULT_REMINDER_OFFSETS],
            hasCustomSubject: Boolean(nextConfig?.subjectTemplate),
            hasCustomBody: Boolean(nextConfig?.bodyTemplate),
          },
          req,
        },
        tx
      );
    });

    return jsonNoStore({
      config: nextConfig ?? { offsets: [...DEFAULT_REMINDER_OFFSETS] },
      isCustom: Boolean(nextConfig),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
