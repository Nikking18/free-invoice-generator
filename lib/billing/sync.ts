import { eq } from 'drizzle-orm';
import { writeAuditLog } from '../server/audit';
import { getDb, type DbOrTx } from '../server/db';
import * as schema from '../server/db/schema';
import {
  claimWebhookEvent,
  finalizeWebhookEvent,
  getLastProcessedEventTimestamp,
  isStaleEventTimestamp,
} from '../server/webhooks';
import { BILLING_GRACE_PERIOD_DAYS, BUSINESS_INCLUDED_SEATS } from './plans';
import { recordTrialClaim } from './retention';
import type {
  NormalizedBillingEvent,
  NormalizedSubscriptionSnapshot,
} from './provider';
import { getBillingProvider } from './dodo';

async function resolveTargetOrg(
  executor: DbOrTx,
  hint: {
    organizationId?: string | null;
    subscriptionId?: string | null;
    customerId?: string | null;
  }
): Promise<typeof schema.organization.$inferSelect | null> {
  if (hint.organizationId) {
    const [byId] = await executor
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, hint.organizationId))
      .limit(1);
    if (byId) return byId;
  }

  if (hint.subscriptionId) {
    const [bySub] = await executor
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.billingSubscriptionId, hint.subscriptionId))
      .limit(1);
    if (bySub) return bySub;
  }

  if (hint.customerId) {
    const [byCust] = await executor
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.billingCustomerId, hint.customerId))
      .limit(1);
    if (byCust) return byCust;
  }

  return null;
}

export async function applySubscriptionSnapshot(
  executor: DbOrTx,
  org: typeof schema.organization.$inferSelect,
  snapshot: NormalizedSubscriptionSnapshot,
  now: Date = new Date()
): Promise<typeof schema.organization.$inferSelect> {
  if (snapshot.subscriptionStatus === 'pending') {
    // Never downgrade or mutate an organization while a checkout/subscription is still pending.
    return org;
  }

  const isCanceled = snapshot.subscriptionStatus === 'canceled' || snapshot.plan === 'free';
  const incomingSubId = snapshot.sourceSubscriptionId ?? snapshot.subscriptionId;
  // Guard against out-of-order or historical webhooks from a prior subscription wiping a newer active plan.
  if (
    (isCanceled || snapshot.subscriptionStatus === 'past_due') &&
    org.billingSubscriptionId &&
    incomingSubId &&
    incomingSubId !== org.billingSubscriptionId
  ) {
    console.warn('[billing-sync] Ignoring stale subscription snapshot for non-active subscription', {
      organizationId: org.id,
      activeSubscriptionId: org.billingSubscriptionId,
      incomingSubscriptionId: incomingSubId,
      incomingStatus: snapshot.subscriptionStatus,
    });
    return org;
  }
  const nextPlan: 'free' | 'pro' | 'business' = isCanceled ? 'free' : snapshot.plan;
  const nextStatus: 'active' | 'trialing' | 'past_due' | 'canceled' = isCanceled
    ? 'canceled'
    : snapshot.subscriptionStatus;

  const nextGraceEnd =
    nextStatus === 'past_due'
      ? org.gracePeriodEndsAt ??
        new Date(now.getTime() + BILLING_GRACE_PERIOD_DAYS * 86_400_000)
      : null;

  const nextSeats = isCanceled
    ? 1
    : nextPlan === 'business'
      ? Math.max(BUSINESS_INCLUDED_SEATS, snapshot.seatsPurchased)
      : 1;

  const [updated] = await executor
    .update(schema.organization)
    .set({
      plan: nextPlan,
      type: nextPlan === 'business' ? 'team' : org.type,
      subscriptionStatus: nextStatus,
      seatsPurchased: nextSeats,
      billingProvider: snapshot.provider,
      billingInterval: isCanceled ? null : snapshot.billingInterval,
      billingCustomerId: snapshot.customerId ?? org.billingCustomerId,
      billingSubscriptionId: isCanceled ? null : (snapshot.subscriptionId ?? org.billingSubscriptionId),
      billingSeatItemId: isCanceled ? null : snapshot.seatItemId,
      currentPeriodEnd: isCanceled ? null : snapshot.currentPeriodEnd,
      cancelAtPeriodEnd: isCanceled ? false : snapshot.cancelAtPeriodEnd,
      gracePeriodEndsAt: nextGraceEnd,
      // Persist unpaid Dodo trial window when trialing; clear once a paid cycle becomes active.
      ...(nextStatus === 'trialing' && snapshot.trialEndsAt
        ? { trialEndsAt: snapshot.trialEndsAt }
        : nextStatus === 'active' && !isCanceled
          ? { trialEndsAt: null }
          : {}),
      updatedAt: now,
    })
    .where(eq(schema.organization.id, org.id))
    .returning();

  // Persist 7-day trial claim (user + privacy-safe IP hash) once checkout activates.
  if (
    !isCanceled &&
    (nextStatus === 'active' || nextStatus === 'trialing') &&
    snapshot.trialApplied &&
    snapshot.trialUserId &&
    snapshot.trialIpHash
  ) {
    await recordTrialClaim(executor, {
      userId: snapshot.trialUserId,
      ipHash: snapshot.trialIpHash,
      organizationId: org.id,
      now,
    });
  }

  return updated;
}

export interface ProcessBillingEventResult {
  processed: boolean;
  duplicate: boolean;
  stale?: boolean;
  organizationId: string | null;
}

/**
 * Idempotently processes a verified billing webhook event inside a single database transaction.
 * Duplicate deliveries of the same provider event ID are ignored safely.
 */
export async function processBillingEvent(
  event: NormalizedBillingEvent,
  now: Date = new Date()
): Promise<ProcessBillingEventResult> {
  const db = getDb();

  return db.transaction(async (tx) => {
    // 1. Resolve target organization first (best-effort)
    let org: typeof schema.organization.$inferSelect | null = null;
    if (event.kind === 'subscription_sync') {
      org = await resolveTargetOrg(tx, {
        organizationId: event.snapshot.organizationId,
        subscriptionId: event.snapshot.subscriptionId ?? event.snapshot.sourceSubscriptionId,
        customerId: event.snapshot.customerId,
      });
    } else if (event.kind === 'payment_failed' || event.kind === 'payment_succeeded') {
      org = await resolveTargetOrg(tx, {
        organizationId: event.organizationId,
        subscriptionId: event.subscriptionId,
        customerId: event.customerId,
      });
    }

    // 2. Durable webhook_events idempotency claim (survives Redis outages & logs attempts)
    const fallbackSubId =
      event.kind === 'payment_failed' || event.kind === 'payment_succeeded'
        ? event.subscriptionId
        : event.kind === 'subscription_sync'
          ? event.snapshot.sourceSubscriptionId ?? event.snapshot.subscriptionId
          : null;
    const summaryWithSub: Record<string, unknown> | null =
      event.rawSummary || fallbackSubId
        ? {
            ...(event.rawSummary ?? {}),
            ...(fallbackSubId ? { subscriptionId: fallbackSubId } : {}),
          }
        : null;
    const claim = await claimWebhookEvent(
      {
        provider: event.provider,
        providerEventId: event.id,
        eventType: event.type,
        organizationId: org?.id ?? null,
        eventTimestamp: event.eventTimestamp ?? null,
        signatureValid: true,
        payloadSummary: summaryWithSub,
        now,
      },
      tx
    );

    if (!claim.claimed) {
      return { processed: false, duplicate: true, organizationId: org?.id ?? null };
    }

    // 3. Keep legacy billing_events table intact for backward compatibility
    const inserted = await tx
      .insert(schema.billingEvents)
      .values({
        id: event.id,
        provider: event.provider,
        type: event.type,
        organizationId: org?.id ?? null,
        processedAt: now,
        payloadSummary: claim.event.payloadSummary ?? null,
      })
      .onConflictDoNothing({ target: schema.billingEvents.id })
      .returning({ id: schema.billingEvents.id });

    if (inserted.length === 0) {
      await finalizeWebhookEvent(
        claim.event.id,
        'ignored_dup',
        { organizationId: org?.id ?? null, processedAt: now },
        tx
      );
      return { processed: false, duplicate: true, organizationId: org?.id ?? null };
    }

    if (!org || event.kind === 'ignored') {
      await finalizeWebhookEvent(
        claim.event.id,
        'processed',
        { organizationId: org?.id ?? null, processedAt: now },
        tx
      );
      return { processed: true, duplicate: false, organizationId: org?.id ?? null };
    }

    // Lock org row for concurrent webhook ordering safety
    const [lockedOrg] = await tx
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, org.id))
      .for('update');

    if (!lockedOrg) {
      await finalizeWebhookEvent(
        claim.event.id,
        'processed',
        { organizationId: null, processedAt: now },
        tx
      );
      return { processed: true, duplicate: false, organizationId: null };
    }

    let isStale = false;

    if (event.kind === 'subscription_sync') {
      const subId = event.snapshot.sourceSubscriptionId ?? event.snapshot.subscriptionId;
      if (event.eventTimestamp && subId) {
        const lastProcessedTs = await getLastProcessedEventTimestamp(
          {
            provider: event.provider,
            excludeEventId: claim.event.id,
            organizationId: lockedOrg.id,
            eventTypePrefix: 'subscription.',
            summaryKey: 'subscriptionId',
            summaryValue: subId,
          },
          tx
        );
        if (isStaleEventTimestamp(event.eventTimestamp, lastProcessedTs)) {
          isStale = true;
        }
      }

      if (!isStale) {
        const incomingSubId = event.snapshot.sourceSubscriptionId ?? event.snapshot.subscriptionId;
        const isNonActive =
          event.snapshot.subscriptionStatus === 'canceled' ||
          event.snapshot.plan === 'free' ||
          event.snapshot.subscriptionStatus === 'past_due';
        if (
          isNonActive &&
          lockedOrg.billingSubscriptionId &&
          incomingSubId &&
          incomingSubId !== lockedOrg.billingSubscriptionId
        ) {
          isStale = true;
        }
      }

      if (!isStale) {
        await applySubscriptionSnapshot(tx, lockedOrg, event.snapshot, now);
      }
    } else if (event.kind === 'payment_failed') {
      if (
        lockedOrg.billingSubscriptionId &&
        event.subscriptionId &&
        event.subscriptionId !== lockedOrg.billingSubscriptionId
      ) {
        console.warn('[billing-sync] Ignoring payment_failed for non-active subscription', {
          organizationId: lockedOrg.id,
          activeSubscriptionId: lockedOrg.billingSubscriptionId,
          incomingSubscriptionId: event.subscriptionId,
        });
        isStale = true;
      } else if (event.eventTimestamp && event.subscriptionId) {
        const lastPaymentTs = await getLastProcessedEventTimestamp(
          {
            provider: event.provider,
            excludeEventId: claim.event.id,
            organizationId: lockedOrg.id,
            eventTypePrefix: 'payment.',
            summaryKey: 'subscriptionId',
            summaryValue: event.subscriptionId,
          },
          tx
        );
        if (isStaleEventTimestamp(event.eventTimestamp, lastPaymentTs)) {
          isStale = true;
        }
      }

      if (!isStale) {
        // 7-day grace period on failed renewals (preserved if already started)
        const graceEnd =
          lockedOrg.gracePeriodEndsAt ??
          new Date(now.getTime() + BILLING_GRACE_PERIOD_DAYS * 86_400_000);
        await tx
          .update(schema.organization)
          .set({
            subscriptionStatus: 'past_due',
            gracePeriodEndsAt: graceEnd,
            updatedAt: now,
          })
          .where(eq(schema.organization.id, lockedOrg.id));
      }
    } else if (event.kind === 'payment_succeeded') {
      if (
        lockedOrg.billingSubscriptionId &&
        event.subscriptionId &&
        event.subscriptionId !== lockedOrg.billingSubscriptionId
      ) {
        console.warn('[billing-sync] Ignoring payment_succeeded for non-active subscription', {
          organizationId: lockedOrg.id,
          activeSubscriptionId: lockedOrg.billingSubscriptionId,
          incomingSubscriptionId: event.subscriptionId,
        });
        isStale = true;
      } else if (event.eventTimestamp && event.subscriptionId) {
        const lastPaymentTs = await getLastProcessedEventTimestamp(
          {
            provider: event.provider,
            excludeEventId: claim.event.id,
            organizationId: lockedOrg.id,
            eventTypePrefix: 'payment.',
            summaryKey: 'subscriptionId',
            summaryValue: event.subscriptionId,
          },
          tx
        );
        if (isStaleEventTimestamp(event.eventTimestamp, lastPaymentTs)) {
          isStale = true;
        }
      }

      if (!isStale && lockedOrg.plan !== 'free') {
        await tx
          .update(schema.organization)
          .set({
            subscriptionStatus: 'active',
            gracePeriodEndsAt: null,
            updatedAt: now,
          })
          .where(eq(schema.organization.id, lockedOrg.id));
      }
    }

    await finalizeWebhookEvent(
      claim.event.id,
      isStale ? 'ignored_stale' : 'processed',
      { organizationId: lockedOrg.id, processedAt: now },
      tx
    );

    if (isStale) {
      return { processed: false, duplicate: false, stale: true, organizationId: lockedOrg.id };
    }

    return { processed: true, duplicate: false, organizationId: lockedOrg.id };
  });
}

/**
 * Synchronizes an organization directly from a Dodo Payments checkout / subscription redirect,
 * so the user's plan unlocks immediately even if the asynchronous webhook takes a moment.
 */
export type SyncOrgCheckoutResult =
  | (typeof schema.organization.$inferSelect & { syncPending?: boolean })
  | null;

export interface SyncOrgCheckoutOptions {
  audit?: { actorUserId: string; actorRole: string; req?: Request };
}

export async function syncOrgFromCheckoutSession(
  organizationId: string,
  sessionId: string,
  options?: SyncOrgCheckoutOptions
): Promise<SyncOrgCheckoutResult> {
  const provider = getBillingProvider();
  const snapshot = await provider.retrieveCheckoutSession(sessionId);
  if (!snapshot) return null;

  // Strict ownership verification: prevent cross-org checkout session spoofing
  if (snapshot.organizationId !== organizationId) {
    return null;
  }

  const db = getDb();
  return db.transaction(async (tx) => {
    const [lockedOrg] = await tx
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, organizationId))
      .for('update');
    if (!lockedOrg) return null;
    if (snapshot.subscriptionStatus === 'pending') {
      return { ...lockedOrg, syncPending: true };
    }
    const updated = await applySubscriptionSnapshot(tx, lockedOrg, snapshot);
    if (options?.audit) {
      await writeAuditLog(
        {
          organizationId,
          actorUserId: options.audit.actorUserId,
          actorType: 'user',
          actorRole: options.audit.actorRole,
          action: 'billing.checkout_synced',
          entityType: 'organization',
          entityId: organizationId,
          diff: {
            plan: updated.plan,
            subscriptionStatus: updated.subscriptionStatus,
            billingInterval: updated.billingInterval,
            seatsPurchased: updated.seatsPurchased,
          },
          req: options.audit.req,
        },
        tx
      );
    }
    return updated;
  });
}
