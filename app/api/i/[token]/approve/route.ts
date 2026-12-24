import { eq } from 'drizzle-orm';
import { getEffectivePlan } from '../../../../../lib/entitlements';
import { writeAuditLog } from '../../../../../lib/server/audit';
import { ensureDbReady } from '../../../../../lib/server/db';
import * as schema from '../../../../../lib/server/db/schema';
import {
  ApiError,
  handleApiError,
  jsonNoStore,
  parseJsonBody,
} from '../../../../../lib/server/http';
import { clientIp, dailyIpHash } from '../../../../../lib/server/ip';
import { enforceRateLimit, ipRateLimitIdentifier } from '../../../../../lib/server/rateLimit';
import { EstimateApproveSchema } from '../../../../../lib/server/schemas';
import { validateAndSanitizeEstimateSignature } from '../../../../../lib/server/signatures';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  req: Request,
  context: { params: Promise<{ token: string }> }
) {
  try {
    await enforceRateLimit({
      key: `pubapprove:${ipRateLimitIdentifier(req)}`,
      limit: 15,
      windowSeconds: 300,
      req,
    });

    const { token } = await context.params;
    if (!token || token.length < 16 || token.length > 120) {
      throw new ApiError(404, 'not_found', 'Quote or estimate link not found.');
    }

    const input = await parseJsonBody(req, EstimateApproveSchema, 260_000);
    const sig = await validateAndSanitizeEstimateSignature(input);
    const signedIpHash = dailyIpHash(clientIp(req.headers));

    const db = await ensureDbReady();
    const now = new Date();

    const approved = await db.transaction(async (tx) => {
      const [row] = await tx
        .select({
          invoice: schema.invoices,
          org: schema.organization,
        })
        .from(schema.invoices)
        .innerJoin(
          schema.organization,
          eq(schema.invoices.organizationId, schema.organization.id)
        )
        .where(eq(schema.invoices.publicToken, token))
        .for('update')
        .limit(1);

      if (!row) {
        throw new ApiError(404, 'not_found', 'Quote or estimate link not found.');
      }

      const effectivePlan = getEffectivePlan(row.org);
      if (!row.invoice.sentAt && (row.invoice.status === 'Draft' || effectivePlan === 'free')) {
        throw new ApiError(404, 'not_found', 'Quote or estimate link not found.');
      }

      const docType = row.invoice.issuerSnapshot?.documentType ?? 'invoice';
      if (docType !== 'quote' && docType !== 'estimate') {
        throw new ApiError(
          400,
          'validation_error',
          'Only quotes or estimates can be approved.'
        );
      }

      if (row.invoice.voidedAt || row.invoice.status === 'Cancelled') {
        throw new ApiError(
          409,
          'already_voided',
          'This quote or estimate has been voided and cannot be approved.'
        );
      }

      if (row.invoice.estimateApprovedAt) {
        throw new ApiError(
          409,
          'conflict',
          'This quote or estimate has already been approved.'
        );
      }

      const [updated] = await tx
        .update(schema.invoices)
        .set({
          estimateApprovedAt: now,
          estimateApprovedBy: sig.approverName,
          estimateSignatureType: sig.signatureType,
          estimateSignatureData: sig.signatureData,
          estimateSignerTitle: sig.signerTitle,
          estimateSignerEmail: sig.signerEmail,
          estimateSignedIpHash: signedIpHash,
          updatedAt: now,
        })
        .where(eq(schema.invoices.id, row.invoice.id))
        .returning();

      await writeAuditLog(
        {
          organizationId: row.invoice.organizationId,
          actorUserId: null,
          actorType: 'system',
          actorRole: 'client',
          action: 'estimate.approved',
          entityType: 'invoice',
          entityId: row.invoice.id,
          diff: {
            invoiceNumber: row.invoice.invoiceNumber,
            documentType: docType,
            approverName: sig.approverName,
            signatureType: sig.signatureType,
            ...(sig.signerTitle ? { signerTitle: sig.signerTitle } : {}),
            approvedAt: now.toISOString(),
          },
          req,
        },
        tx
      );

      return updated;
    });

    return jsonNoStore({
      ok: true,
      invoiceNumber: approved.invoiceNumber,
      approvedAt: now.toISOString(),
      approvedBy: sig.approverName,
      signatureType: sig.signatureType,
      signatureData: sig.signatureData,
      signerTitle: sig.signerTitle,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
