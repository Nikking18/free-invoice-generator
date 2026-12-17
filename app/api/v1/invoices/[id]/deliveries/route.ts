import { and, desc, eq } from 'drizzle-orm';
import { getEntitlements } from '../../../../../../lib/entitlements';
import { getDb } from '../../../../../../lib/server/db';
import * as schema from '../../../../../../lib/server/db/schema';
import {
  countEmailsSentToday,
  getDailyEmailLimit,
} from '../../../../../../lib/server/delivery';
import {
  ApiError,
  handleApiError,
  jsonNoStore,
  parseUuidParam,
} from '../../../../../../lib/server/http';
import { requireOrgContext } from '../../../../../../lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function resolveAppOrigin(req: Request): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL || process.env.BETTER_AUTH_URL;
  if (configured) return configured.replace(/\/+$/, '');
  return new URL(req.url).origin;
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireOrgContext(req);
    const { id } = await context.params;
    const invoiceId = parseUuidParam(id);

    const db = getDb();
    const [invRow] = await db
      .select({
        id: schema.invoices.id,
        publicToken: schema.invoices.publicToken,
        status: schema.invoices.status,
        sentAt: schema.invoices.sentAt,
        lastViewedAt: schema.invoices.lastViewedAt,
      })
      .from(schema.invoices)
      .where(
        and(
          eq(schema.invoices.id, invoiceId),
          eq(schema.invoices.organizationId, ctx.organization.id)
        )
      )
      .limit(1);

    if (!invRow) {
      throw new ApiError(404, 'not_found', 'Invoice not found.');
    }

    const [deliveries, profileRow, sentToday] = await Promise.all([
      db
        .select()
        .from(schema.invoiceDeliveries)
        .where(
          and(
            eq(schema.invoiceDeliveries.invoiceId, invoiceId),
            eq(schema.invoiceDeliveries.organizationId, ctx.organization.id)
          )
        )
        .orderBy(desc(schema.invoiceDeliveries.createdAt))
        .limit(50),
      ctx.scoped.getDefaultProfile(),
      countEmailsSentToday(ctx.organization.id),
    ]);

    const businessEmail = (profileRow?.email || ctx.user.email).trim().toLowerCase();
    const replyToVerified =
      businessEmail === ctx.user.email.trim().toLowerCase() ||
      Boolean(profileRow?.emailVerified);
    const dailyLimit = getDailyEmailLimit(ctx.organization.createdAt);
    const entitlements = getEntitlements(ctx.effectivePlan);

    return jsonNoStore({
      publicToken: invRow.publicToken,
      publicUrl: `${resolveAppOrigin(req)}/i/${invRow.publicToken}`,
      status: invRow.status,
      sentAt: invRow.sentAt?.toISOString() ?? null,
      lastViewedAt: invRow.lastViewedAt?.toISOString() ?? null,
      canSend: entitlements.email,
      emailSendingPaused: ctx.organization.emailSendingPaused,
      replyToEmail: businessEmail,
      replyToVerified,
      dailyEmailLimit: dailyLimit,
      emailsSentToday: sentToday,
      dailyEmailRemaining: Math.max(0, dailyLimit - sentToday),
      deliveries: deliveries.map((d) => ({
        id: d.id,
        channel: d.channel,
        recipient: d.recipient,
        status: d.status,
        note: d.note,
        errorMessage: d.errorMessage,
        createdAt: d.createdAt.toISOString(),
        updatedAt: d.updatedAt.toISOString(),
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
