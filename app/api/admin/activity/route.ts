import { desc, eq, ne } from 'drizzle-orm';
import { requireAdminContext } from '../../../../lib/server/admin';
import { ensureDbReady } from '../../../../lib/server/db';
import * as schema from '../../../../lib/server/db/schema';
import { handleApiError, jsonNoStore } from '../../../../lib/server/http';
import { fromMinorUnits } from '../../../../lib/server/money';
import { enforceRateLimit } from '../../../../lib/server/rateLimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface UnifiedActivityEvent {
  id: string;
  kind: 'signup' | 'upgrade' | 'delivery' | 'pause';
  title: string;
  detail: string;
  organizationName: string;
  status: 'ok' | 'warn' | 'error';
  timestamp: string;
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

    const [
      billingEvents,
      deliveries,
      recentUsers,
      recentInvoices,
      pausedWorkspaces,
      recentUpgrades,
    ] = await Promise.all([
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
      db
        .select({
          id: schema.organization.id,
          name: schema.organization.name,
          plan: schema.organization.plan,
          emailPauseReason: schema.organization.emailPauseReason,
          updatedAt: schema.organization.updatedAt,
        })
        .from(schema.organization)
        .where(eq(schema.organization.emailSendingPaused, true))
        .orderBy(desc(schema.organization.updatedAt))
        .limit(30),
      db
        .select({
          id: schema.organization.id,
          name: schema.organization.name,
          plan: schema.organization.plan,
          subscriptionStatus: schema.organization.subscriptionStatus,
          seatsPurchased: schema.organization.seatsPurchased,
          trialEndsAt: schema.organization.trialEndsAt,
          updatedAt: schema.organization.updatedAt,
        })
        .from(schema.organization)
        .where(ne(schema.organization.plan, 'free'))
        .orderBy(desc(schema.organization.updatedAt))
        .limit(30),
    ]);

    const recentActivity: UnifiedActivityEvent[] = [];

    for (const u of recentUsers) {
      recentActivity.push({
        id: `signup:${u.id}`,
        kind: 'signup',
        title: 'Account registered',
        detail: `${u.email}${u.clerkLinked ? ' · Clerk SSO' : ''}${u.trialClaimedAt ? ' · Trial claimed' : ''}`,
        organizationName: u.name || u.email,
        status: 'ok',
        timestamp: u.createdAt.toISOString(),
      });
    }

    for (const ev of billingEvents) {
      const eventType = ev.type.toLowerCase();
      const isWarn =
        eventType.includes('failed') ||
        eventType.includes('deleted') ||
        eventType.includes('canceled') ||
        eventType.includes('cancelled') ||
        eventType.includes('expired') ||
        eventType.includes('past_due') ||
        eventType.includes('on_hold');
      recentActivity.push({
        id: `billing:${ev.id}`,
        kind: 'upgrade',
        title: `Billing webhook: ${ev.type}`,
        detail: `${ev.provider} · ${ev.id}`,
        organizationName: ev.organizationName || '—',
        status: isWarn ? 'warn' : 'ok',
        timestamp: ev.processedAt.toISOString(),
      });
    }

    for (const org of recentUpgrades) {
      const isTrial = Boolean(
        org.subscriptionStatus === 'trialing' &&
          org.trialEndsAt &&
          org.trialEndsAt.getTime() > now.getTime()
      );
      const planLabel = isTrial
        ? 'Pro Trial'
        : org.plan === 'business'
          ? `Business (${org.seatsPurchased} seats)`
          : 'Pro';
      recentActivity.push({
        id: `plan:${org.id}`,
        kind: 'upgrade',
        title: `Workspace on ${planLabel}`,
        detail: `Status: ${org.subscriptionStatus}`,
        organizationName: org.name,
        status: org.subscriptionStatus === 'past_due' ? 'warn' : 'ok',
        timestamp: org.updatedAt.toISOString(),
      });
    }

    for (const d of deliveries) {
      const statusTone: 'ok' | 'warn' | 'error' =
        d.status === 'bounced' || d.status === 'complained'
          ? 'error'
          : d.status === 'failed'
            ? 'warn'
            : 'ok';
      recentActivity.push({
        id: `delivery:${d.id}`,
        kind: 'delivery',
        title: `${d.channel.toUpperCase()} invoice ${d.status}`,
        detail: `#${d.invoiceNumber} → ${d.recipient}${d.errorMessage ? ` (${d.errorMessage})` : ''}`,
        organizationName: d.organizationName,
        status: statusTone,
        timestamp: d.createdAt.toISOString(),
      });
    }

    for (const p of pausedWorkspaces) {
      recentActivity.push({
        id: `pause:${p.id}`,
        kind: 'pause',
        title: 'Email sending paused',
        detail:
          p.emailPauseReason ||
          'Email sending paused by support or abuse protection.',
        organizationName: p.name,
        status: 'error',
        timestamp: p.updatedAt.toISOString(),
      });
    }

    recentActivity.sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );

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
      pausedWorkspaces: pausedWorkspaces.map((p) => ({
        id: p.id,
        name: p.name,
        plan: p.plan,
        reason: p.emailPauseReason,
        updatedAt: p.updatedAt.toISOString(),
      })),
      recentUpgrades: recentUpgrades.map((org) => ({
        id: org.id,
        name: org.name,
        plan: org.plan,
        subscriptionStatus: org.subscriptionStatus,
        seatsPurchased: org.seatsPurchased,
        trialEndsAt: org.trialEndsAt?.toISOString() ?? null,
        updatedAt: org.updatedAt.toISOString(),
      })),
      recentActivity: recentActivity.slice(0, 60),
      auditLogInfo: {
        storage: 'audit_logs',
        logPrefix: '[admin-audit]',
        description:
          'All founder console mutations (plan changes, email pauses, and quota resets) are persisted to the append-only audit_logs table and mirrored as structured [admin-audit] JSON entries in server logs.',
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
