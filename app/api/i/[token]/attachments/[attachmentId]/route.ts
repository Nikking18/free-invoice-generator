import { and, eq } from 'drizzle-orm';
import { buildAttachmentDownloadHeaders } from '../../../../../../lib/server/attachments';
import { ensureDbReady } from '../../../../../../lib/server/db';
import * as schema from '../../../../../../lib/server/db/schema';
import { loadPublicInvoiceByToken } from '../../../../../../lib/server/delivery';
import {
  ApiError,
  handleApiError,
  parseUuidParam,
} from '../../../../../../lib/server/http';
import { enforceRateLimit, ipRateLimitIdentifier } from '../../../../../../lib/server/rateLimit';
import { getObjectStorage } from '../../../../../../lib/server/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ token: string; attachmentId: string }> };

export async function GET(req: Request, context: RouteContext) {
  try {
    await enforceRateLimit({
      key: `pubatt:${ipRateLimitIdentifier(req)}`,
      limit: 30,
      windowSeconds: 300,
      req,
    });

    const { token, attachmentId } = await context.params;
    const validAttachmentId = parseUuidParam(attachmentId);

    const bundle = await loadPublicInvoiceByToken(token);
    if (!bundle) {
      throw new ApiError(404, 'not_found', 'Invoice link not found.');
    }

    const db = await ensureDbReady();
    const [attachment] = await db
      .select()
      .from(schema.invoiceAttachments)
      .where(
        and(
          eq(schema.invoiceAttachments.organizationId, bundle.organizationId),
          eq(schema.invoiceAttachments.invoiceId, bundle.invoice.id),
          eq(schema.invoiceAttachments.id, validAttachmentId)
        )
      )
      .limit(1);

    if (!attachment) {
      throw new ApiError(404, 'not_found', 'Attachment not found.');
    }

    const stored = await getObjectStorage().get(attachment.storageKey);
    if (!stored) {
      throw new ApiError(404, 'not_found', 'Attachment file not found.');
    }

    return new Response(new Uint8Array(stored.body), {
      status: 200,
      headers: buildAttachmentDownloadHeaders(
        attachment.fileName,
        attachment.contentType
      ),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
