import { and, asc, count, eq } from 'drizzle-orm';
import { writeAuditLog } from '../../../../../../lib/server/audit';
import {
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENT_CONTENT_LENGTH,
  MAX_ATTACHMENTS_PER_INVOICE,
  makeAttachmentStorageKey,
  sanitizeAttachmentFileName,
  validateAttachmentBuffer,
} from '../../../../../../lib/server/attachments';
import { getDb } from '../../../../../../lib/server/db';
import { withOrgScope } from '../../../../../../lib/server/db/orgScope';
import * as schema from '../../../../../../lib/server/db/schema';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseUuidParam,
} from '../../../../../../lib/server/http';
import { assertPermission } from '../../../../../../lib/server/permissions';
import { enforceRateLimit } from '../../../../../../lib/server/rateLimit';
import { serializeAttachment } from '../../../../../../lib/server/serializers';
import { requireOrgContext } from '../../../../../../lib/server/session';
import { getObjectStorage } from '../../../../../../lib/server/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(req: Request, context: RouteContext) {
  try {
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'invoice:read');

    const { id } = await context.params;
    const validId = parseUuidParam(id);
    const db = getDb();

    const [inv] = await db
      .select({ id: schema.invoices.id })
      .from(schema.invoices)
      .where(ctx.scoped.whereOrg(schema.invoices, eq(schema.invoices.id, validId)))
      .limit(1);

    if (!inv) {
      throw new ApiError(404, 'not_found', 'Invoice not found.');
    }

    const rows = await db
      .select()
      .from(schema.invoiceAttachments)
      .where(
        ctx.scoped.whereOrg(
          schema.invoiceAttachments,
          eq(schema.invoiceAttachments.invoiceId, validId)
        )
      )
      .orderBy(asc(schema.invoiceAttachments.createdAt));

    return jsonNoStore({
      attachments: rows.map(serializeAttachment),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request, context: RouteContext) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'invoice:write_draft');
    await enforceRateLimit({
      key: `att-upload:${ctx.organization.id}`,
      limit: 30,
      windowSeconds: 300,
      req,
    });

    const contentLength = Number(req.headers.get('content-length') ?? 0);
    if (Number.isFinite(contentLength) && contentLength > MAX_ATTACHMENT_CONTENT_LENGTH) {
      throw new ApiError(
        413,
        'payload_too_large',
        'Attachment file must be 5 MB or smaller.'
      );
    }

    const { id } = await context.params;
    const validId = parseUuidParam(id);

    const contentTypeHeader = (req.headers.get('content-type') || '').toLowerCase();
    if (!contentTypeHeader.includes('multipart/form-data')) {
      throw new ApiError(
        400,
        'validation_error',
        'Upload attachments using multipart/form-data with a file field.'
      );
    }

    const formData = await req.formData();
    const file = formData.get('file');
    if (!file || typeof file === 'string' || typeof file.arrayBuffer !== 'function') {
      throw new ApiError(400, 'validation_error', 'Attachment file field is required.');
    }

    if (file.size > MAX_ATTACHMENT_BYTES) {
      throw new ApiError(
        413,
        'payload_too_large',
        'Attachment file must be 5 MB or smaller.'
      );
    }

    const buf = Buffer.from(await file.arrayBuffer());
    if (buf.byteLength > MAX_ATTACHMENT_BYTES) {
      throw new ApiError(
        413,
        'payload_too_large',
        'Attachment file must be 5 MB or smaller.'
      );
    }

    const db = getDb();
    const [preCheckInv] = await db
      .select({
        id: schema.invoices.id,
        voidedAt: schema.invoices.voidedAt,
        status: schema.invoices.status,
      })
      .from(schema.invoices)
      .where(ctx.scoped.whereOrg(schema.invoices, eq(schema.invoices.id, validId)))
      .limit(1);

    if (!preCheckInv) {
      throw new ApiError(404, 'not_found', 'Invoice not found.');
    }
    if (preCheckInv.voidedAt || preCheckInv.status === 'Cancelled') {
      throw new ApiError(
        409,
        'already_voided',
        'Attachments cannot be added to voided or cancelled invoices.'
      );
    }

    const sniffed = await validateAttachmentBuffer(buf);
    const safeName = sanitizeAttachmentFileName(file.name, sniffed.ext);
    const storageKey = makeAttachmentStorageKey(ctx.organization.id, validId, sniffed.ext);
    const storage = getObjectStorage();

    await storage.put(storageKey, buf, sniffed.contentType);

    let inserted: typeof schema.invoiceAttachments.$inferSelect;
    try {
      inserted = await db.transaction(async (tx) => {
        const scoped = withOrgScope(ctx.organization.id, tx);
        const [lockedInv] = await tx
          .select({
            id: schema.invoices.id,
            invoiceNumber: schema.invoices.invoiceNumber,
            voidedAt: schema.invoices.voidedAt,
            status: schema.invoices.status,
          })
          .from(schema.invoices)
          .where(scoped.whereOrg(schema.invoices, eq(schema.invoices.id, validId)))
          .for('update')
          .limit(1);

        if (!lockedInv) {
          throw new ApiError(404, 'not_found', 'Invoice not found.');
        }
        if (lockedInv.voidedAt || lockedInv.status === 'Cancelled') {
          throw new ApiError(
            409,
            'already_voided',
            'Attachments cannot be added to voided or cancelled invoices.'
          );
        }

        const [attCountRow] = await tx
          .select({ total: count() })
          .from(schema.invoiceAttachments)
          .where(
            and(
              eq(schema.invoiceAttachments.organizationId, ctx.organization.id),
              eq(schema.invoiceAttachments.invoiceId, validId)
            )
          );

        if (Number(attCountRow?.total ?? 0) >= MAX_ATTACHMENTS_PER_INVOICE) {
          throw new ApiError(
            400,
            'validation_error',
            `Maximum of ${MAX_ATTACHMENTS_PER_INVOICE} attachments per invoice reached.`
          );
        }

        const [row] = await tx
          .insert(schema.invoiceAttachments)
          .values({
            organizationId: ctx.organization.id,
            invoiceId: validId,
            storageKey,
            fileName: safeName,
            contentType: sniffed.contentType,
            sizeBytes: sniffed.sizeBytes,
            sha256: sniffed.sha256,
            uploadedByUserId: ctx.user.id,
          })
          .returning();

        await writeAuditLog(
          {
            organizationId: ctx.organization.id,
            actorUserId: ctx.user.id,
            actorType: 'user',
            actorRole: ctx.role,
            action: 'invoice.attachment_added',
            entityType: 'invoice',
            entityId: validId,
            diff: {
              invoiceNumber: lockedInv.invoiceNumber,
              attachmentId: row.id,
              fileName: safeName,
              contentType: sniffed.contentType,
              sizeBytes: sniffed.sizeBytes,
            },
            req,
          },
          tx
        );

        return row;
      });
    } catch (dbErr) {
      await storage.delete(storageKey).catch((delErr) => {
        console.error('[attachments] rollback storage delete failed:', delErr);
      });
      throw dbErr;
    }

    return jsonNoStore({ attachment: serializeAttachment(inserted) }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
