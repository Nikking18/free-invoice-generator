import { and, eq } from 'drizzle-orm';
import { writeAuditLog } from '../../../../../../../lib/server/audit';
import { buildAttachmentDownloadHeaders } from '../../../../../../../lib/server/attachments';
import { getDb } from '../../../../../../../lib/server/db';
import { withOrgScope } from '../../../../../../../lib/server/db/orgScope';
import * as schema from '../../../../../../../lib/server/db/schema';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseUuidParam,
} from '../../../../../../../lib/server/http';
import { assertPermission } from '../../../../../../../lib/server/permissions';
import { enforceRateLimit } from '../../../../../../../lib/server/rateLimit';
import { requireOrgContext } from '../../../../../../../lib/server/session';
import { getObjectStorage } from '../../../../../../../lib/server/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string; attachmentId: string }> };

export async function GET(req: Request, context: RouteContext) {
  try {
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'invoice:read');

    const { id, attachmentId } = await context.params;
    const validInvoiceId = parseUuidParam(id);
    const validAttachmentId = parseUuidParam(attachmentId);
    const db = getDb();

    const [row] = await db
      .select()
      .from(schema.invoiceAttachments)
      .where(
        ctx.scoped.whereOrg(
          schema.invoiceAttachments,
          eq(schema.invoiceAttachments.invoiceId, validInvoiceId),
          eq(schema.invoiceAttachments.id, validAttachmentId)
        )
      )
      .limit(1);

    if (!row) {
      throw new ApiError(404, 'not_found', 'Attachment not found.');
    }

    const stored = await getObjectStorage().get(row.storageKey);
    if (!stored) {
      throw new ApiError(404, 'not_found', 'Attachment file not found.');
    }

    return new Response(new Uint8Array(stored.body), {
      status: 200,
      headers: buildAttachmentDownloadHeaders(row.fileName, row.contentType),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request, context: RouteContext) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'invoice:write_draft');
    await enforceRateLimit({
      key: `att-del:${ctx.organization.id}`,
      limit: 60,
      windowSeconds: 300,
      req,
    });

    const { id, attachmentId } = await context.params;
    const validInvoiceId = parseUuidParam(id);
    const validAttachmentId = parseUuidParam(attachmentId);
    const db = getDb();

    const deleted = await db.transaction(async (tx) => {
      const scoped = withOrgScope(ctx.organization.id, tx);
      const [lockedInv] = await tx
        .select({
          id: schema.invoices.id,
          invoiceNumber: schema.invoices.invoiceNumber,
          voidedAt: schema.invoices.voidedAt,
          status: schema.invoices.status,
        })
        .from(schema.invoices)
        .where(scoped.whereOrg(schema.invoices, eq(schema.invoices.id, validInvoiceId)))
        .for('update')
        .limit(1);

      if (!lockedInv) {
        throw new ApiError(404, 'not_found', 'Invoice not found.');
      }
      if (lockedInv.voidedAt || lockedInv.status === 'Cancelled') {
        throw new ApiError(
          409,
          'already_voided',
          'Attachments cannot be removed from voided or cancelled invoices.'
        );
      }

      const [removed] = await tx
        .delete(schema.invoiceAttachments)
        .where(
          and(
            eq(schema.invoiceAttachments.organizationId, ctx.organization.id),
            eq(schema.invoiceAttachments.invoiceId, validInvoiceId),
            eq(schema.invoiceAttachments.id, validAttachmentId)
          )
        )
        .returning();

      if (!removed) {
        throw new ApiError(404, 'not_found', 'Attachment not found.');
      }

      await writeAuditLog(
        {
          organizationId: ctx.organization.id,
          actorUserId: ctx.user.id,
          actorType: 'user',
          actorRole: ctx.role,
          action: 'invoice.attachment_removed',
          entityType: 'invoice',
          entityId: validInvoiceId,
          diff: {
            invoiceNumber: lockedInv.invoiceNumber,
            attachmentId: validAttachmentId,
            fileName: removed.fileName,
          },
          req,
        },
        tx
      );

      return removed;
    });

    await getObjectStorage()
      .delete(deleted.storageKey)
      .catch((delErr) => {
        console.error('[attachments] post-commit storage delete failed:', delErr);
      });

    return jsonNoStore({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
