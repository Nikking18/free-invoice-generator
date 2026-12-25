import { desc, eq, ne } from 'drizzle-orm';
import { requireSuperAdmin } from '../../../../lib/server/admin';
import { ensureDbReady } from '../../../../lib/server/db';
import * as schema from '../../../../lib/server/db/schema';
import { handleApiError, jsonNoStore } from '../../../../lib/server/http';
import { fromMinorUnits } from '../../../../lib/server/money';
import { enforceRateLimit } from '../../../../lib/server/rateLimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface UnifiedActivityEvent {
  id: string;
  kind: 'signup' | 'upgrade' | 'delivery' | 'pause' | 'webhook';
  title: string;
  detail: string;
  organizationName: string;
  status: 'ok' | 'warn' | 'error';
  timestamp: string;
}

function formatWebhookProviderLabel(provider: string): string {
  switch (provider.toLowerCase()) {
    case 'dodo':
      return 'Dodo';
    case 'resend':
      return 'Resend';
    case 'stripe_connect':
      return 'Stripe Connect';
    case 'paddle':
      return 'Paddle';
    default:
      return provider;
  }
}

function classifyWebhookActivityStatus(ev: {
  eventType: string;
  status: string;
  signatureValid: boolean;
}): 'ok' | 'warn' | 'error' {
  const eventType = ev.eventType.toLowerCase();
  if (
    ev.status === 'failed' ||
    !ev.signatureValid ||
    eventType.includes('dispute') ||
    eventType.includes('bounced') ||
    eventType.includes('complained') ||
    eventType.includes('payment_failed') ||
    eventType.includes('.failed')
  ) {
    return 'error';
  }
  if (
    ev.status === 'ignored_stale' ||
    eventType.includes('failed') ||
    eventType.includes('deleted') ||
    eventType.includes('canceled') ||
    eventType.includes('cancelled') ||
    eventType.includes('expired') ||
    eventType.includes('past_due') ||
    eventType.includes('on_hold') ||
    eventType.includes('refund')
  ) {
    return 'warn';
  }
  return 'ok';
}

export async function GET(req: Request) {
  try {
    const admin = await requireSuperAdmin(req);
    await enforceRateLimit({
      key: `admin:${admin.user.id}`,
      limit: 60,
      windowSeconds: 60,
      req,
    });
    const db = await ensureDbReady();
    const now = new Date();

    const [
      webhookEvents,
      billingEvents,
      deliveries,
      recentUsers,
      recentInvoices,
      pausedWorkspaces,
      recentUpgrades,
    ] = await Promise.all([
      db
        .select({
          id: schema.webhookEvents.id,
          provider: schema.webhookEvents.provider,
          providerEventId: schema.webhookEvents.providerEventId,
          eventType: schema.webhookEvents.eventType,
          organizationId: schema.webhookEvents.organizationId,
          organizationName: schema.organization.name,
          status: schema.webhookEvents.status,
          signatureValid: schema.webhookEvents.signatureValid,
          attempts: schema.webhookEvents.attempts,
          lastError: schema.webhookEvents.lastError,
          payloadSummary: schema.webhookEvents.payloadSummary,
          eventTimestamp: schema.webhookEvents.eventTimestamp,
          receivedAt: schema.webhookEvents.receivedAt,
          processedAt: schema.webhookEvents.processedAt,
        })
        .from(schema.webhookEvents)
        .leftJoin(
          schema.organization,
          eq(schema.webhookEvents.organizationId, schema.organization.id)
        )
        .orderBy(desc(schema.webhookEvents.receivedAt))
        .limit(100),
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

    const legacyBillingKeys = new Set<string>();
    for (const ev of billingEvents) {
      legacyBillingKeys.add(`${ev.provider}:${ev.id}`);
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

    for (const ev of webhookEvents) {
      // Avoid duplicating already-succeeded dual-written legacy billing_events in the unified timeline,
      // while always surfacing failed/invalid webhooks and all Resend & Stripe Connect events.
      if (
        ev.status === 'processed' &&
        ev.signatureValid &&
        legacyBillingKeys.has(`${ev.provider}:${ev.providerEventId}`)
      ) {
        continue;
      }
      const providerLabel = formatWebhookProviderLabel(ev.provider);
      const statusTone = classifyWebhookActivityStatus(ev);
      const ts = ev.processedAt ?? ev.receivedAt;
      recentActivity.push({
        id: `webhook:${ev.id}`,
        kind: 'webhook',
        title: `${providerLabel} webhook: ${ev.eventType}${ev.status === 'failed' ? ' (failed)' : ''}`,
        detail: `${ev.provider} · ${ev.status} · ${ev.providerEventId}${
          ev.attempts > 1 ? ` · ${ev.attempts} attempts` : ''
        }${ev.lastError ? ` · ${ev.lastError}` : ''}`,
        organizationName: ev.organizationName || '—',
        status: statusTone,
        timestamp: ts.toISOString(),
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

    const webhookSummary = {
      total: webhookEvents.length,
      failed: webhookEvents.filter((ev) => ev.status === 'failed' || !ev.signatureValid).length,
      byProvider: {
        dodo: webhookEvents.filter((ev) => ev.provider === 'dodo').length,
        resend: webhookEvents.filter((ev) => ev.provider === 'resend').length,
        stripe_connect: webhookEvents.filter((ev) => ev.provider === 'stripe_connect').length,
      },
    };

    return jsonNoStore({
      webhookEvents: webhookEvents.map((ev) => ({
        id: ev.id,
        provider: ev.provider,
        providerEventId: ev.providerEventId,
        eventType: ev.eventType,
        organizationId: ev.organizationId,
        organizationName: ev.organizationName || '—',
        status: ev.status,
        signatureValid: ev.signatureValid,
        attempts: ev.attempts,
        lastError: ev.lastError,
        receivedAt: ev.receivedAt.toISOString(),
        processedAt: ev.processedAt?.toISOString() ?? null,
        eventTimestamp: ev.eventTimestamp?.toISOString() ?? null,
        summary: (ev.payloadSummary as Record<string, unknown> | null) ?? null,
      })),
      webhookSummary,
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
      recentActivity: recentActivity.slice(0, 80),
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
