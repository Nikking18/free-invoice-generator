import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getEntitlements } from '../../../../../../lib/entitlements';
import { writeAuditLog } from '../../../../../../lib/server/audit';
import { getDb } from '../../../../../../lib/server/db';
import * as schema from '../../../../../../lib/server/db/schema';
import { sanitizePlainTextNote } from '../../../../../../lib/server/delivery';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseJsonBody,
  parseUuidParam,
} from '../../../../../../lib/server/http';
import { enforceRateLimit } from '../../../../../../lib/server/rateLimit';
import { assertPermission } from '../../../../../../lib/server/permissions';
import { requireOrgContext } from '../../../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SHARE_EVENT_BURST_LIMIT = 60;
const SHARE_EVENT_BURST_WINDOW_SECONDS = 60;

const ShareEventSchema = z.object({
  channel: z.enum(['whatsapp', 'link']),
  recipient: z.string().trim().max(120).optional().default(''),
  note: z.string().max(500).optional().default(''),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'invoice:send');
    await enforceRateLimit({
      key: `share-event:${ctx.organization.id}`,
      limit: SHARE_EVENT_BURST_LIMIT,
      windowSeconds: SHARE_EVENT_BURST_WINDOW_SECONDS,
      req,
    });

    const entitlements = getEntitlements(ctx.effectivePlan);
    if (!entitlements.whatsapp) {
      throw new ApiError(
        403,
        'plan_required',
        'Direct WhatsApp sharing and hosted links are included in Pro and Business plans.'
      );
    }

    const { id } = await context.params;
    const invoiceId = parseUuidParam(id);
    const input = await parseJsonBody(req, ShareEventSchema, 8_000);

    const db = getDb();
    const [inv] = await db
      .select({
        id: schema.invoices.id,
        invoiceNumber: schema.invoices.invoiceNumber,
        status: schema.invoices.status,
        voidedAt: schema.invoices.voidedAt,
      })
      .from(schema.invoices)
      .where(
        and(
          eq(schema.invoices.id, invoiceId),
          eq(schema.invoices.organizationId, ctx.organization.id)
        )
      )
      .limit(1);

    if (!inv) {
      throw new ApiError(404, 'not_found', 'Invoice not found.');
    }
    if (inv.voidedAt) {
      throw new ApiError(
        409,
        'already_voided',
        'Voided invoices cannot be shared with clients.'
      );
    }

    const now = new Date();
    const [delivery] = await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(schema.invoiceDeliveries)
        .values({
          organizationId: ctx.organization.id,
          invoiceId: inv.id,
          channel: input.channel,
          recipient: input.recipient || (input.channel === 'whatsapp' ? 'WhatsApp' : 'Hosted link'),
          status: 'sent',
          note: sanitizePlainTextNote(input.note),
          createdByUserId: ctx.user.id,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      await tx
        .update(schema.invoices)
        .set({
          ...(inv.status === 'Draft' ? { status: 'Sent' as const } : {}),
          sentAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(schema.invoices.id, inv.id),
            eq(schema.invoices.organizationId, ctx.organization.id)
          )
        );

      await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: 'invoice.shared',
          entityType: 'invoice',
          entityId: inv.id,
          diff: {
            invoiceNumber: inv.invoiceNumber,
            channel: input.channel,
            previousStatus: inv.status,
            nextStatus: inv.status === 'Draft' ? 'Sent' : inv.status,
          },
          req,
        },
        tx
      );

      return inserted;
    });

    return jsonNoStore({
      ok: true,
      newStatus: inv.status === 'Draft' ? 'Sent' : inv.status,
      delivery: {
        id: delivery.id,
        channel: delivery.channel,
        recipient: delivery.recipient,
        status: delivery.status,
        note: delivery.note,
        createdAt: delivery.createdAt.toISOString(),
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
