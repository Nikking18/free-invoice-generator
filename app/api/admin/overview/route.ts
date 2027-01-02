import { count, eq, gte, sql } from 'drizzle-orm';
import {
  BUSINESS_EXTRA_SEAT_MONTHLY_CENTS,
  BUSINESS_EXTRA_SEAT_YEARLY_CENTS,
  BUSINESS_INCLUDED_SEATS,
  getDodoEnvironment,
  isDodoCatalogConfigured,
  PLAN_PRICING,
} from '../../../../lib/billing/plans';
import { requireSuperAdmin } from '../../../../lib/server/admin';
import { ensureDbReady } from '../../../../lib/server/db';
import * as schema from '../../../../lib/server/db/schema';
import { handleApiError, jsonNoStore } from '../../../../lib/server/http';
import { utcMonth } from '../../../../lib/server/monthlyQuota';
import { evaluateProductionEnvReadiness } from '../../../../lib/server/prodEnvCheck';
import { enforceRateLimit, ipRateLimitIdentifier } from '../../../../lib/server/rateLimit';
import { isStripeConnectConfigured } from '../../../../lib/server/stripeConnect';
import { isTurnstileConfigured } from '../../../../lib/server/turnstile';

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
    await enforceRateLimit({
      key: `admin-probe:${ipRateLimitIdentifier(req)}`,
      limit: 120,
      windowSeconds: 60,
      req,
    });
    const admin = await requireSuperAdmin(req);
    await enforceRateLimit({
      key: `admin:${admin.user.id}`,
      limit: 60,
      windowSeconds: 60,
      req,
    });
    const db = await ensureDbReady();
    const prodReadiness = evaluateProductionEnvReadiness();
    const now = new Date();
    const nowIso = now.toISOString();
    const d7 = new Date(now.getTime() - 7 * 86_400_000);
    const d30 = new Date(now.getTime() - 30 * 86_400_000);
    const thisMonth = utcMonth(now);

    const orgBuckets = db.$with('org_buckets').as(
      db
        .select({
          plan: schema.organization.plan,
          subscriptionStatus: schema.organization.subscriptionStatus,
          billingInterval: schema.organization.billingInterval,
          emailSendingPaused: schema.organization.emailSendingPaused,
          hasSubscription:
            sql<boolean>`(${schema.organization.billingSubscriptionId} IS NOT NULL AND ${schema.organization.billingSubscriptionId} <> '')`.as(
              'has_subscription'
            ),
          trialActive:
            sql<boolean>`(${schema.organization.subscriptionStatus} = 'trialing' AND ${schema.organization.trialEndsAt} IS NOT NULL AND ${schema.organization.trialEndsAt} > ${nowIso}::timestamptz)`.as(
              'trial_active'
            ),
          graceActive:
            sql<boolean>`(${schema.organization.subscriptionStatus} = 'past_due' AND ${schema.organization.gracePeriodEndsAt} IS NOT NULL AND ${schema.organization.gracePeriodEndsAt} > ${nowIso}::timestamptz)`.as(
              'grace_active'
            ),
          effectiveBusinessSeats:
            sql<number>`CASE WHEN ${schema.organization.seatsPurchased} > 0 THEN ${schema.organization.seatsPurchased} ELSE ${BUSINESS_INCLUDED_SEATS} END`.as(
              'effective_business_seats'
            ),
        })
        .from(schema.organization)
    );

    const [
      orgAggregates,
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
      db
        .with(orgBuckets)
        .select({
          plan: orgBuckets.plan,
          subscriptionStatus: orgBuckets.subscriptionStatus,
          billingInterval: orgBuckets.billingInterval,
          emailSendingPaused: orgBuckets.emailSendingPaused,
          hasSubscription: orgBuckets.hasSubscription,
          trialActive: orgBuckets.trialActive,
          graceActive: orgBuckets.graceActive,
          orgCount: count(),
          businessSeatsSum: sql<number>`COALESCE(SUM(${orgBuckets.effectiveBusinessSeats}), 0)`,
          extraBusinessSeatsSum: sql<number>`COALESCE(SUM(GREATEST(0, ${orgBuckets.effectiveBusinessSeats} - ${BUSINESS_INCLUDED_SEATS})), 0)`,
        })
        .from(orgBuckets)
        .groupBy(
          orgBuckets.plan,
          orgBuckets.subscriptionStatus,
          orgBuckets.billingInterval,
          orgBuckets.emailSendingPaused,
          orgBuckets.hasSubscription,
          orgBuckets.trialActive,
          orgBuckets.graceActive
        ),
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

    let totalWorkspaces = 0;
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

    for (const row of orgAggregates) {
      const n = Number(row.orgCount ?? 0);
      if (n <= 0) continue;
      totalWorkspaces += n;

      const trialActive = Boolean(row.trialActive);
      const graceActive = Boolean(row.graceActive);
      const hasSubscription = Boolean(row.hasSubscription);

      if (row.emailSendingPaused) planBreakdown.emailPaused += n;
      if (row.subscriptionStatus === 'past_due') planBreakdown.pastDue += n;

      let effective: 'free' | 'pro' | 'business' = 'free';
      if (row.plan !== 'free') {
        if (row.subscriptionStatus === 'active') {
          effective = row.plan;
        } else if (row.subscriptionStatus === 'trialing' && trialActive) {
          effective = row.plan;
        } else if (row.subscriptionStatus === 'past_due' && graceActive) {
          effective = row.plan;
        }
      }

      if (trialActive) {
        planBreakdown.trialing += n;
      } else if (effective === 'business') {
        planBreakdown.business += n;
        totalPaidSeats += Number(row.businessSeatsSum ?? 0);
      } else if (effective === 'pro') {
        planBreakdown.pro += n;
        totalPaidSeats += n;
      } else {
        planBreakdown.free += n;
      }

      if (
        hasSubscription &&
        row.subscriptionStatus !== 'trialing' &&
        row.subscriptionStatus !== 'canceled'
      ) {
        const isYearly = row.billingInterval === 'year';
        if (effective === 'pro') {
          const unitMrr = isYearly
            ? Math.round(PLAN_PRICING.pro.yearlyCents / 12)
            : PLAN_PRICING.pro.monthlyCents;
          estimatedMrrCents += n * unitMrr;
        } else if (effective === 'business') {
          const baseMrr = isYearly
            ? Math.round(PLAN_PRICING.business.yearlyCents / 12)
            : PLAN_PRICING.business.monthlyCents;
          const perExtraSeat = isYearly
            ? Math.round(BUSINESS_EXTRA_SEAT_YEARLY_CENTS / 12)
            : BUSINESS_EXTRA_SEAT_MONTHLY_CENTS;
          const extraSeats = Number(row.extraBusinessSeatsSum ?? 0);
          estimatedMrrCents += n * baseMrr + extraSeats * perExtraSeat;
        }
      }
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

    const stripeSecretKey = process.env.STRIPE_SECRET_KEY?.trim();

    return jsonNoStore({
      adminEmail: admin.user.email,
      generatedAt: now.toISOString(),
      month: thisMonth,
      kpis: {
        estimatedMrrCents,
        totalUsers: Number(userTotals[0]?.total ?? 0),
        newUsers7d: Number(newUsers7dRow[0]?.total ?? 0),
        newUsers30d: Number(newUsers30dRow[0]?.total ?? 0),
        totalWorkspaces,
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
          mode: (() => {
            if (!process.env.DODO_PAYMENTS_API_KEY?.trim()) return 'disabled' as const;
            try {
              return getDodoEnvironment() === 'live_mode' ? ('live' as const) : ('test' as const);
            } catch {
              return 'misconfigured' as const;
            }
          })(),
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
          domain: process.env.RESEND_EMAIL_DOMAIN || 'mail.egretbill.com',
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
        turnstile: {
          configured: isTurnstileConfigured(),
          siteKeyConfigured: Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim()),
          hostnamesConfigured: Boolean(process.env.TURNSTILE_HOSTNAMES?.trim()),
        },
        stripeConnect: {
          configured: isStripeConnectConfigured(),
          secretKeyConfigured: Boolean(stripeSecretKey),
          webhookConfigured: Boolean(process.env.STRIPE_WEBHOOK_SECRET?.trim()),
          mode: detectKeyMode(stripeSecretKey, 'sk_live_', 'sk_test_'),
        },
        arCron: {
          configured: Boolean(process.env.CRON_SECRET?.trim()),
          schedule: '0 13 * * *',
        },
        autopilot: prodReadiness.autopilot,
        productionReadiness: {
          ready: prodReadiness.ready,
          missing: prodReadiness.missing,
          warnings: prodReadiness.warnings,
        },
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
