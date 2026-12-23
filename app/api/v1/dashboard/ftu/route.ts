import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { writeAuditLog } from '../../../../../lib/server/audit';
import { getDb } from '../../../../../lib/server/db';
import * as schema from '../../../../../lib/server/db/schema';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseJsonBody,
} from '../../../../../lib/server/http';
import { assertPermission } from '../../../../../lib/server/permissions';
import { sanitizeSafeUrl } from '../../../../../lib/server/schemas';
import { requireOrgContext } from '../../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const FtuUpdateSchema = z
  .object({
    dismissed: z.boolean().optional(),
    reviewLinkUrl: z
      .string()
      .trim()
      .max(500)
      .nullable()
      .optional(),
  })
  .refine(
    (data) => data.dismissed !== undefined || data.reviewLinkUrl !== undefined,
    { message: 'Provide dismissed or reviewLinkUrl.' }
  );

export async function GET(req: Request) {
  try {
    const ctx = await requireOrgContext(req);
    return jsonNoStore({
      dismissed: Boolean(ctx.organization.ftuChecklistDismissedAt),
      dismissedAt: ctx.organization.ftuChecklistDismissedAt
        ? ctx.organization.ftuChecklistDismissedAt.toISOString()
        : null,
      reviewLinkUrl: ctx.organization.reviewLinkUrl ?? null,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'profile:write');

    const input = await parseJsonBody(req, FtuUpdateSchema, 8_000);
    const patch: Partial<typeof schema.organization.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (input.dismissed !== undefined) {
      patch.ftuChecklistDismissedAt = input.dismissed ? new Date() : null;
    }

    if (input.reviewLinkUrl !== undefined) {
      if (input.reviewLinkUrl === null || input.reviewLinkUrl === '') {
        patch.reviewLinkUrl = null;
      } else {
        const safe = sanitizeSafeUrl(input.reviewLinkUrl, ['https:']);
        if (!safe) {
          throw new ApiError(
            400,
            'validation_error',
            'Review link URL must be a valid https:// URL.'
          );
        }
        patch.reviewLinkUrl = safe;
      }
    }

    const db = getDb();
    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(schema.organization)
        .set(patch)
        .where(eq(schema.organization.id, ctx.organization.id))
        .returning({
          ftuChecklistDismissedAt: schema.organization.ftuChecklistDismissedAt,
          reviewLinkUrl: schema.organization.reviewLinkUrl,
        });

      if (!row) {
        throw new ApiError(404, 'not_found', 'Workspace not found.');
      }

      await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: 'workspace.ftu_updated',
          entityType: 'organization',
          entityId: ctx.organization.id,
          diff: {
            ...(input.dismissed !== undefined ? { dismissed: input.dismissed } : {}),
            ...(input.reviewLinkUrl !== undefined
              ? { reviewLinkUrl: row.reviewLinkUrl }
              : {}),
          },
          req,
        },
        tx
      );

      return row;
    });

    return jsonNoStore({
      ok: true,
      dismissed: Boolean(updated.ftuChecklistDismissedAt),
      dismissedAt: updated.ftuChecklistDismissedAt
        ? updated.ftuChecklistDismissedAt.toISOString()
        : null,
      reviewLinkUrl: updated.reviewLinkUrl ?? null,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
