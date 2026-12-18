import { count, eq, gte, sql } from 'drizzle-orm';
import { getDodoEnvironment, isDodoCatalogConfigured } from '../../../../lib/billing/plans';
import { getEffectivePlan, getTrialInfo } from '../../../../lib/entitlements';
import { estimateOrgMrrCents, requireAdminContext } from '../../../../lib/server/admin';
import { ensureDbReady } from '../../../../lib/server/db';
import * as schema from '../../../../lib/server/db/schema';
import { handleApiError, jsonNoStore } from '../../../../lib/server/http';
import { utcMonth } from '../../../../lib/server/monthlyQuota';
import { enforceRateLimit } from '../../../../lib/server/rateLimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function detectKeyMode(key: string | undefined, livePrefix: string, testPrefix: string): 'live' | 'test' | 'disabled' {
  if (!key) return 'disabled';
  if (key.startsWith(livePrefix)) return 'live';
  if (key.startsWith(testPrefix)) return 'test';
  return 'test';
}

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
    const now = new Date();
    const d7 = new Date(now.getTime() - 7 * 86_400_000);
    const d30 = new Date(now.getTime() - 30 * 86_400_000);
    const thisMonth = utcMonth(now);

    const [
      orgs,
      userTotals,
      newUsers7dRow,
      newUsers30dRow,
      invoiceTotals,
      invoices30dRow,
      clientTotals,
      itemTotals,
      monthlyUsageRows,
      deliveryBreakdown,
    ] = await Promise.all([
      db.select().from(schema.organization),
      db.select({ total: count() }).from(schema.user),
      db.select({ total: count() }).from(schema.user).where(gte(schema.user.createdAt, d7)),
      db.select({ total: count() }).from(schema.user).where(gte(schema.user.createdAt, d30)),
      db.select({ total: count() }).from(schema.invoices),
      db.select({ total: count() }).from(schema.invoices).where(gte(schema.invoices.createdAt, d30)),
      db.select({ total: count() }).from(schema.clients),
      db.select({ total: count() }).from(schema.reusableItems),
      db
        .select({
          pdfs: sql<number>`COALESCE(SUM(${schema.usageMonthly.pdfExportsCount}), 0)`,
          emails: sql<number>`COALESCE(SUM(${schema.usageMonthly.emailsSentCount}), 0)`,
        })
        .from(schema.usageMonthly)
        .where(eq(schema.usageMonthly.month, thisMonth)),
      db
        .select({
          channel: schema.invoiceDeliveries.channel,
          status: schema.invoiceDeliveries.status,
          total: count(),
        })
        .from(schema.invoiceDeliveries)
        .groupBy(schema.invoiceDeliveries.channel, schema.invoiceDeliveries.status),
    ]);

    let estimatedMrrCents = 0;
    let totalPaidSeats = 0;
    const planBreakdown = {
      free: 0,
      trialing: 0,
      pro: 0,
      business: 0,
      pastDue: 0,
      emailPaused: 0,
    };

    for (const org of orgs) {
      const effective = getEffectivePlan(org, now);
      const trial = getTrialInfo(org, now);

      if (org.emailSendingPaused) planBreakdown.emailPaused += 1;
      if (org.subscriptionStatus === 'past_due') planBreakdown.pastDue += 1;

      if (trial.active) {
        planBreakdown.trialing += 1;
      } else if (effective === 'business') {
        planBreakdown.business += 1;
        totalPaidSeats += org.seatsPurchased || 3;
      } else if (effective === 'pro') {
        planBreakdown.pro += 1;
        totalPaidSeats += 1;
      } else {
        planBreakdown.free += 1;
      }

      estimatedMrrCents += estimateOrgMrrCents(org, now);
    }

    let deliveriesTotal = 0;
    let emailsDelivered = 0;
    let emailsBouncedOrComplained = 0;
    let whatsappShares = 0;
    let linkShares = 0;

    for (const row of deliveryBreakdown) {
      const n = Number(row.total ?? 0);
      deliveriesTotal += n;
      if (row.channel === 'email') {
        if (row.status === 'delivered' || row.status === 'opened') emailsDelivered += n;
        if (row.status === 'bounced' || row.status === 'complained') emailsBouncedOrComplained += n;
      } else if (row.channel === 'whatsapp') {
        whatsappShares += n;
      } else if (row.channel === 'link') {
        linkShares += n;
      }
    }

    return jsonNoStore({
      adminEmail: admin.user.email,
      generatedAt: now.toISOString(),
      month: thisMonth,
      kpis: {
        estimatedMrrCents,
        totalUsers: Number(userTotals[0]?.total ?? 0),
        newUsers7d: Number(newUsers7dRow[0]?.total ?? 0),
        newUsers30d: Number(newUsers30dRow[0]?.total ?? 0),
        totalWorkspaces: orgs.length,
        planBreakdown,
        totalPaidSeats,
        totalInvoices: Number(invoiceTotals[0]?.total ?? 0),
        invoices30d: Number(invoices30dRow[0]?.total ?? 0),
        totalClients: Number(clientTotals[0]?.total ?? 0),
        totalItems: Number(itemTotals[0]?.total ?? 0),
        pdfsThisMonth: Number(monthlyUsageRows[0]?.pdfs ?? 0),
        emailsSentThisMonth: Number(monthlyUsageRows[0]?.emails ?? 0),
        deliveriesTotal,
        emailsDelivered,
        emailsBouncedOrComplained,
        whatsappShares,
        linkShares,
      },
      systemHealth: {
        clerk: {
          configured: Boolean(
            process.env.CLERK_SECRET_KEY && process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
          ),
          mode: detectKeyMode(
            process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
            'pk_live_',
            'pk_test_'
          ),
        },
        billing: {
          provider: 'dodo',
          configured: Boolean(process.env.DODO_PAYMENTS_API_KEY?.trim()),
          mode: !process.env.DODO_PAYMENTS_API_KEY?.trim()
            ? 'disabled'
            : getDodoEnvironment() === 'live_mode'
              ? 'live'
              : 'test',
          catalogConfigured: isDodoCatalogConfigured(),
          webhookConfigured: Boolean(process.env.DODO_PAYMENTS_WEBHOOK_KEY?.trim()),
        },
        database: {
          connected: true,
        },
        redis: {
          configured: Boolean(
            process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL
          ),
        },
        resend: {
          configured: Boolean(process.env.RESEND_API_KEY),
          webhookConfigured: Boolean(process.env.RESEND_WEBHOOK_SECRET),
          domain: process.env.RESEND_EMAIL_DOMAIN || 'mail.freeinvoice.live',
        },
        storage: {
          configured: Boolean(
            process.env.BLOB_READ_WRITE_TOKEN || process.env.R2_BUCKET_NAME
          ),
          provider: process.env.R2_BUCKET_NAME
            ? 'Cloudflare R2'
            : process.env.BLOB_READ_WRITE_TOKEN
              ? 'Vercel Private Blob'
              : 'Local Dev',
        },
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
