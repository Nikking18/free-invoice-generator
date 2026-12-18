import { and, count, desc, eq, gt, ilike, inArray, isNotNull, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import { getEffectivePlan, getTrialInfo } from '../../../../lib/entitlements';
import { estimateOrgMrrCents, requireAdminContext } from '../../../../lib/server/admin';
import { ensureDbReady } from '../../../../lib/server/db';
import * as schema from '../../../../lib/server/db/schema';
import { handleApiError, jsonNoStore } from '../../../../lib/server/http';
import { utcMonth } from '../../../../lib/server/monthlyQuota';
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
    const { searchParams } = new URL(req.url);
    const q = (searchParams.get('q') || '').trim().toLowerCase();
    const filter = (searchParams.get('filter') || 'all').trim().toLowerCase();
    const now = new Date();
    const thisMonth = utcMonth(now);

    // Push search & status filters directly into Postgres BEFORE applying LIMIT 250
    // so older workspaces remain searchable once the platform exceeds 250 signups.
    const whereClauses: SQL[] = [];
    if (filter === 'paused') {
      whereClauses.push(eq(schema.organization.emailSendingPaused, true));
    } else if (filter === 'past_due') {
      whereClauses.push(eq(schema.organization.subscriptionStatus, 'past_due'));
    } else if (filter === 'trialing') {
      whereClauses.push(
        and(isNotNull(schema.organization.trialEndsAt), gt(schema.organization.trialEndsAt, now))!
      );
    } else if (filter === 'business') {
      whereClauses.push(eq(schema.organization.plan, 'business'));
    } else if (filter === 'pro') {
      whereClauses.push(eq(schema.organization.plan, 'pro'));
    } else if (filter === 'free') {
      whereClauses.push(
        and(
          eq(schema.organization.plan, 'free'),
          or(isNull(schema.organization.trialEndsAt), lte(schema.organization.trialEndsAt, now))!
        )!
      );
    }

    if (q) {
      const escaped = q.replace(/[%_\\]/g, (m) => `\\${m}`);
      const pattern = `%${escaped}%`;
      whereClauses.push(
        or(
          ilike(schema.organization.name, pattern),
          ilike(schema.organization.slug, pattern),
          ilike(schema.organization.billingCustomerId, pattern),
          sql`EXISTS (
            SELECT 1 FROM "member" m
            INNER JOIN "user" u ON u.id = m.user_id
            WHERE m.organization_id = ${schema.organization.id}
              AND m.role = 'owner'
              AND (u.email ILIKE ${pattern} OR u.name ILIKE ${pattern})
          )`
        )!
      );
    }

    const orgs = await db
      .select()
      .from(schema.organization)
      .where(whereClauses.length > 0 ? and(...whereClauses) : undefined)
      .orderBy(desc(schema.organization.createdAt))
      .limit(250);

    if (orgs.length === 0) {
      return jsonNoStore({
        month: thisMonth,
        total: 0,
        workspaces: [],
      });
    }

    const orgIds = orgs.map((o) => o.id);

    const [
      owners,
      memberCounts,
      invoiceCounts,
      clientCounts,
      itemCounts,
      monthlyUsage,
    ] = await Promise.all([
      db
        .select({
          organizationId: schema.member.organizationId,
          email: schema.user.email,
          name: schema.user.name,
        })
        .from(schema.member)
        .innerJoin(schema.user, eq(schema.member.userId, schema.user.id))
        .where(
          and(
            eq(schema.member.role, 'owner'),
            inArray(schema.member.organizationId, orgIds)
          )
        ),
      db
        .select({ organizationId: schema.member.organizationId, total: count() })
        .from(schema.member)
        .where(inArray(schema.member.organizationId, orgIds))
        .groupBy(schema.member.organizationId),
      db
        .select({ organizationId: schema.invoices.organizationId, total: count() })
        .from(schema.invoices)
        .where(inArray(schema.invoices.organizationId, orgIds))
        .groupBy(schema.invoices.organizationId),
      db
        .select({ organizationId: schema.clients.organizationId, total: count() })
        .from(schema.clients)
        .where(inArray(schema.clients.organizationId, orgIds))
        .groupBy(schema.clients.organizationId),
      db
        .select({ organizationId: schema.reusableItems.organizationId, total: count() })
        .from(schema.reusableItems)
        .where(inArray(schema.reusableItems.organizationId, orgIds))
        .groupBy(schema.reusableItems.organizationId),
      db
        .select({
          organizationId: schema.usageMonthly.organizationId,
          pdfs: schema.usageMonthly.pdfExportsCount,
          emails: schema.usageMonthly.emailsSentCount,
        })
        .from(schema.usageMonthly)
        .where(
          and(
            eq(schema.usageMonthly.month, thisMonth),
            inArray(schema.usageMonthly.organizationId, orgIds)
          )
        ),
    ]);

    const ownerByOrg = new Map(owners.map((o) => [o.organizationId, o]));
    const membersByOrg = new Map(memberCounts.map((r) => [r.organizationId, Number(r.total)]));
    const invByOrg = new Map(invoiceCounts.map((r) => [r.organizationId, Number(r.total)]));
    const cliByOrg = new Map(clientCounts.map((r) => [r.organizationId, Number(r.total)]));
    const itmByOrg = new Map(itemCounts.map((r) => [r.organizationId, Number(r.total)]));
    const usageByOrg = new Map(monthlyUsage.map((r) => [r.organizationId, r]));

    const rows = orgs
      .map((org) => {
        const owner = ownerByOrg.get(org.id);
        const effectivePlan = getEffectivePlan(org, now);
        const trial = getTrialInfo(org, now);
        const usage = usageByOrg.get(org.id);

        return {
          id: org.id,
          name: org.name,
          type: org.type,
          ownerEmail: owner?.email || '—',
          ownerName: owner?.name || '',
          plan: org.plan,
          effectivePlan,
          subscriptionStatus: org.subscriptionStatus,
          isTrial: trial.active,
          trialDaysLeft: trial.daysRemaining,
          billingInterval: org.billingInterval,
          billingCustomerId: org.billingCustomerId,
          hasActiveSubscription: Boolean(
            org.billingSubscriptionId && org.subscriptionStatus !== 'canceled'
          ),
          estimatedMrrCents: estimateOrgMrrCents(org, now),
          seatsPurchased: org.seatsPurchased,
          activeMembers: membersByOrg.get(org.id) ?? 1,
          emailSendingPaused: org.emailSendingPaused,
          emailPauseReason: org.emailPauseReason,
          counts: {
            invoices: invByOrg.get(org.id) ?? 0,
            clients: cliByOrg.get(org.id) ?? 0,
            items: itmByOrg.get(org.id) ?? 0,
            pdfsThisMonth: usage?.pdfs ?? 0,
            emailsThisMonth: usage?.emails ?? 0,
          },
          createdAt: org.createdAt.toISOString(),
          currentPeriodEnd: org.currentPeriodEnd?.toISOString() ?? null,
        };
      })
      .filter((row) => {
        if (filter === 'free' && (row.effectivePlan !== 'free' || row.isTrial)) return false;
        if (filter === 'trialing' && !row.isTrial) return false;
        if (filter === 'pro' && (row.effectivePlan !== 'pro' || row.isTrial)) return false;
        if (filter === 'business' && row.effectivePlan !== 'business') return false;
        if (filter === 'past_due' && row.subscriptionStatus !== 'past_due') return false;
        if (filter === 'paused' && !row.emailSendingPaused) return false;

        if (!q) return true;
        return (
          row.name.toLowerCase().includes(q) ||
          row.ownerEmail.toLowerCase().includes(q) ||
          row.ownerName.toLowerCase().includes(q) ||
          (row.billingCustomerId || '').toLowerCase().includes(q)
        );
      });

    return jsonNoStore({
      month: thisMonth,
      total: rows.length,
      workspaces: rows,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
