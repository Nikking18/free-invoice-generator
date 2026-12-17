import { desc, eq } from 'drizzle-orm';
import { requireAdminContext } from '../../../../lib/server/admin';
import { ensureDbReady } from '../../../../lib/server/db';
import * as schema from '../../../../lib/server/db/schema';
import { handleApiError, jsonNoStore } from '../../../../lib/server/http';
import { fromMinorUnits } from '../../../../lib/server/money';
import { enforceRateLimit } from '../../../../lib/server/rateLimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const admin = await requireAdminContext(req);
    await enforceRateLimit({
      key: `admin:${admin.user.id}`,
      limit: 60,
      windowSeconds: 60,
      req,
    });
    const db = await ensureDbReady();

    const [billingEvents, deliveries, recentUsers, recentInvoices] = await Promise.all([
      db
        .select({
          id: schema.billingEvents.id,
          provider: schema.billingEvents.provider,
          type: schema.billingEvents.type,
          organizationId: schema.billingEvents.organizationId,
          organizationName: schema.organization.name,
          processedAt: schema.billingEvents.processedAt,
          payloadSummary: schema.billingEvents.payloadSummary,
        })
        .from(schema.billingEvents)
        .leftJoin(
          schema.organization,
          eq(schema.billingEvents.organizationId, schema.organization.id)
        )
        .orderBy(desc(schema.billingEvents.processedAt))
        .limit(50),
      db
        .select({
          id: schema.invoiceDeliveries.id,
          channel: schema.invoiceDeliveries.channel,
          recipient: schema.invoiceDeliveries.recipient,
          status: schema.invoiceDeliveries.status,
          errorMessage: schema.invoiceDeliveries.errorMessage,
          createdAt: schema.invoiceDeliveries.createdAt,
          organizationName: schema.organization.name,
          invoiceNumber: schema.invoices.invoiceNumber,
        })
        .from(schema.invoiceDeliveries)
        .innerJoin(
          schema.organization,
          eq(schema.invoiceDeliveries.organizationId, schema.organization.id)
        )
        .innerJoin(
          schema.invoices,
          eq(schema.invoiceDeliveries.invoiceId, schema.invoices.id)
        )
        .orderBy(desc(schema.invoiceDeliveries.createdAt))
        .limit(50),
      db
        .select({
          id: schema.user.id,
          name: schema.user.name,
          email: schema.user.email,
          clerkLinked: schema.user.clerkUserId,
          trialClaimedAt: schema.user.trialClaimedAt,
          createdAt: schema.user.createdAt,
        })
        .from(schema.user)
        .orderBy(desc(schema.user.createdAt))
        .limit(30),
      db
        .select({
          id: schema.invoices.id,
          invoiceNumber: schema.invoices.invoiceNumber,
          status: schema.invoices.status,
          currencyCode: schema.invoices.currencyCode,
          currencySymbol: schema.invoices.currencySymbol,
          grandTotalMu: schema.invoices.grandTotalMu,
          createdAt: schema.invoices.createdAt,
          lastViewedAt: schema.invoices.lastViewedAt,
          organizationName: schema.organization.name,
        })
        .from(schema.invoices)
        .innerJoin(
          schema.organization,
          eq(schema.invoices.organizationId, schema.organization.id)
        )
        .orderBy(desc(schema.invoices.createdAt))
        .limit(30),
    ]);

    return jsonNoStore({
      billingEvents: billingEvents.map((e) => ({
        id: e.id,
        provider: e.provider,
        type: e.type,
        organizationName: e.organizationName || '—',
        processedAt: e.processedAt.toISOString(),
        summary: e.payloadSummary,
      })),
      deliveries: deliveries.map((d) => ({
        id: d.id,
        channel: d.channel,
        recipient: d.recipient,
        status: d.status,
        errorMessage: d.errorMessage,
        organizationName: d.organizationName,
        invoiceNumber: d.invoiceNumber,
        createdAt: d.createdAt.toISOString(),
      })),
      recentUsers: recentUsers.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        clerkLinked: Boolean(u.clerkLinked),
        trialClaimed: Boolean(u.trialClaimedAt),
        createdAt: u.createdAt.toISOString(),
      })),
      recentInvoices: recentInvoices.map((inv) => {
        const code = inv.currencyCode.trim() || 'USD';
        return {
          id: inv.id,
          invoiceNumber: inv.invoiceNumber,
          status: inv.status,
          currencyCode: code,
          currencySymbol: inv.currencySymbol || '$',
          grandTotal: fromMinorUnits(inv.grandTotalMu, code),
          organizationName: inv.organizationName,
          createdAt: inv.createdAt.toISOString(),
          lastViewedAt: inv.lastViewedAt?.toISOString() ?? null,
        };
      }),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
