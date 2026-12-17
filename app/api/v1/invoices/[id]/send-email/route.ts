import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { formatCurrency, formatDate, getInvoiceCurrency } from '../../../../../../lib/calculations';
import { getEntitlements } from '../../../../../../lib/entitlements';
import { policyFor, renderInvoicePdf } from '../../../../../../lib/pdf/render';
import { getDb } from '../../../../../../lib/server/db';
import * as schema from '../../../../../../lib/server/db/schema';
import {
  countEmailsSentToday,
  getDailyEmailLimit,
  sanitizePlainTextNote,
} from '../../../../../../lib/server/delivery';
import { sendInvoiceEmail } from '../../../../../../lib/server/email';
import {
  ApiError,
  assertSameOrigin,
  handleApiError,
  jsonNoStore,
  parseJsonBody,
  parseUuidParam,
} from '../../../../../../lib/server/http';
import { utcMonth } from '../../../../../../lib/server/monthlyQuota';
import { safeFileName } from '../../../../../../lib/server/renderRequest';
import { serializeInvoice, serializeProfile } from '../../../../../../lib/server/serializers';
import { assertOrgRole, requireOrgContext } from '../../../../../../lib/server/session';
import { getObjectStorage } from '../../../../../../lib/server/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SendEmailSchema = z.object({
  to: z.string().trim().toLowerCase().email('Please enter a valid client email address.'),
  note: z.string().max(1500).optional().default(''),
});

function resolveAppOrigin(req: Request): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL || process.env.BETTER_AUTH_URL;
  if (configured) return configured.replace(/\/+$/, '');
  return new URL(req.url).origin;
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOrigin(req);
    const ctx = await requireOrgContext(req);
    assertOrgRole(ctx, ['owner', 'admin', 'member']);

    const entitlements = getEntitlements(ctx.effectivePlan);
    if (!entitlements.email) {
      throw new ApiError(
        403,
        'plan_required',
        'Direct invoice emailing is included in Pro and Business plans. Upgrade to send invoices with PDF attachments.'
      );
    }

    if (ctx.organization.emailSendingPaused) {
      throw new ApiError(
        403,
        'sending_paused',
        ctx.organization.emailPauseReason ||
          'Email sending for this workspace is temporarily paused due to recent bounces or spam complaints.'
      );
    }

    const { id } = await context.params;
    const invoiceId = parseUuidParam(id);
    const input = await parseJsonBody(req, SendEmailSchema, 16_000);

    const [record, profileRow] = await Promise.all([
      ctx.scoped.getInvoiceWithItems(invoiceId),
      ctx.scoped.getDefaultProfile(),
    ]);

    if (!record) {
      throw new ApiError(404, 'not_found', 'Invoice not found.');
    }

    // Verified Reply-To guardrail:
    // Business email must either be explicitly verified OR match the signed-in user's verified login email.
    const businessEmail = (profileRow?.email || ctx.user.email).trim().toLowerCase();
    const replyToVerified =
      businessEmail === ctx.user.email.trim().toLowerCase() ||
      Boolean(profileRow?.emailVerified);

    if (!replyToVerified) {
      throw new ApiError(
        403,
        'email_unverified',
        `Please verify your business Reply-To email (${businessEmail}) before sending client invoices.`,
        { email: businessEmail }
      );
    }

    // Tiered daily anti-spam warm-up quota (20/day wk1 -> 100/day wk2-4 -> 250/day day 30+)
    const now = new Date();
    const dailyLimit = getDailyEmailLimit(ctx.organization.createdAt, now);
    const sentToday = await countEmailsSentToday(ctx.organization.id, now);
    if (sentToday >= dailyLimit) {
      throw new ApiError(
        429,
        'daily_send_limit',
        `You have reached today's email sending limit (${dailyLimit}/day). Limits expand automatically as your account ages.`,
        { dailyLimit, sentToday }
      );
    }

    const invoice = serializeInvoice(record.invoice, record.lineItems);
    const profile = serializeProfile(profileRow);

    // Fetch private logo so Pro/Business PDFs include the business logo
    let logoBase64 = '';
    if (entitlements.logoOnExport && profileRow?.logoStorageKey) {
      try {
        const stored = await getObjectStorage().get(profileRow.logoStorageKey);
        if (stored) {
          logoBase64 = `data:image/png;base64,${stored.body.toString('base64')}`;
        }
      } catch (err) {
        console.error('[send-email] logo fetch failed:', err);
      }
    }
    profile.logoBase64 = logoBase64;

    const pdfBuffer = await renderInvoicePdf(invoice, profile, policyFor(ctx.effectivePlan));
    const { code, symbol } = getInvoiceCurrency(invoice, profile);
    const amountFormatted = formatCurrency(
      invoice.balanceDue > 0 ? invoice.balanceDue : invoice.grandTotal,
      code,
      symbol
    );
    const dueDateFormatted = invoice.dueDate ? formatDate(invoice.dueDate) : '';
    const hostedUrl = `${resolveAppOrigin(req)}/i/${record.invoice.publicToken}`;
    const cleanNote = sanitizePlainTextNote(input.note);

    const { id: providerMessageId } = await sendInvoiceEmail({
      to: input.to,
      replyTo: businessEmail,
      businessName: profile.name || ctx.organization.name || 'FreeInvoice User',
      invoiceNumber: invoice.invoiceNumber,
      amountFormatted,
      dueDateFormatted,
      hostedUrl,
      paymentLink: invoice.paymentLink || undefined,
      personalNote: cleanNote || undefined,
      pdfFilename: safeFileName(invoice.invoiceNumber),
      pdfBuffer,
    });

    const db = getDb();
    const month = utcMonth(now);

    const [delivery] = await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(schema.invoiceDeliveries)
        .values({
          organizationId: ctx.organization.id,
          invoiceId: record.invoice.id,
          channel: 'email',
          recipient: input.to,
          providerMessageId,
          status: 'sent',
          note: cleanNote,
          createdByUserId: ctx.user.id,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      // Update invoice status Draft -> Sent and record sentAt
      await tx
        .update(schema.invoices)
        .set({
          ...(record.invoice.status === 'Draft' ? { status: 'Sent' as const } : {}),
          sentAt: now,
          updatedAt: now,
        })
        .where(eq(schema.invoices.id, record.invoice.id));

      // Increment monthly emailsSentCount
      await tx
        .insert(schema.usageMonthly)
        .values({
          organizationId: ctx.organization.id,
          month,
          pdfExportsCount: 0,
          emailsSentCount: 1,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [schema.usageMonthly.organizationId, schema.usageMonthly.month],
          set: {
            emailsSentCount: sql`${schema.usageMonthly.emailsSentCount} + 1`,
            updatedAt: now,
          },
        });

      return inserted;
    });

    return jsonNoStore({
      ok: true,
      hostedUrl,
      dailyRemaining: Math.max(0, dailyLimit - (sentToday + 1)),
      delivery: {
        id: delivery.id,
        channel: delivery.channel,
        recipient: delivery.recipient,
        status: delivery.status,
        note: delivery.note,
        createdAt: delivery.createdAt.toISOString(),
      },
      newStatus: record.invoice.status === 'Draft' ? 'Sent' : record.invoice.status,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
