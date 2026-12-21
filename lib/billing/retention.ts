import { eq, or, sql } from 'drizzle-orm';
import type { DbOrTx } from '../server/db';
import * as schema from '../server/db/schema';
import type { BillingInterval } from './plans';

export const PAID_TRIAL_DAYS = 7;
export const SAVE_OFFER_GLOBAL_CAP = 10;
export const SAVE_OFFER_ADVISORY_LOCK_KEY = 7340119;

export interface SaveOfferSpec {
  code: string;
  discountPercent: number;
  cycles: number;
  label: string;
}

export function getSaveOfferSpec(interval: BillingInterval | null | undefined): SaveOfferSpec {
  if (interval === 'year') {
    return {
      code: process.env.DODO_DISCOUNT_SAVE_YEARLY?.trim() || 'STAY25Y',
      discountPercent: 25,
      cycles: 1,
      label: '25% off your next annual renewal',
    };
  }
  return {
    code: process.env.DODO_DISCOUNT_SAVE_MONTHLY?.trim() || 'STAY50M',
    discountPercent: 50,
    cycles: 3,
    label: '50% off for your next 3 months',
  };
}

export interface TrialEligibility {
  eligible: boolean;
  reason?: 'already_used' | 'ip_used';
  trialDays: number;
}

/**
 * Checks whether the current user and hashed network IP can receive a 7-day free trial.
 * Strictly 1 trial per user account and 1 trial per hashed IP address (privacy-safe HMAC).
 */
export async function getTrialEligibility(
  db: DbOrTx,
  userId: string,
  ipHash: string | null,
  legacyTrialClaimedAt?: Date | null
): Promise<TrialEligibility> {
  if (legacyTrialClaimedAt) {
    return { eligible: false, reason: 'already_used', trialDays: 0 };
  }

  const conditions = ipHash
    ? or(eq(schema.trialClaims.userId, userId), eq(schema.trialClaims.ipHash, ipHash))
    : eq(schema.trialClaims.userId, userId);

  const existing = await db
    .select({
      userId: schema.trialClaims.userId,
      ipHash: schema.trialClaims.ipHash,
    })
    .from(schema.trialClaims)
    .where(conditions)
    .limit(1);

  if (existing.length > 0) {
    const row = existing[0];
    if (row.userId === userId) {
      return { eligible: false, reason: 'already_used', trialDays: 0 };
    }
    return { eligible: false, reason: 'ip_used', trialDays: 0 };
  }

  return { eligible: true, trialDays: PAID_TRIAL_DAYS };
}

/**
 * Idempotently records a claimed 7-day trial once Dodo confirms the subscription activated.
 */
export async function recordTrialClaim(
  tx: DbOrTx,
  params: { userId: string; ipHash: string; organizationId: string; now?: Date }
): Promise<void> {
  const now = params.now ?? new Date();
  await tx
    .insert(schema.trialClaims)
    .values({
      userId: params.userId,
      ipHash: params.ipHash,
      organizationId: params.organizationId,
      claimedAt: now,
    })
    .onConflictDoNothing();

  await tx
    .update(schema.user)
    .set({ trialClaimedAt: now, updatedAt: now })
    .where(eq(schema.user.id, params.userId));
}

export interface SaveOfferStatus {
  eligible: boolean;
  claimed: boolean;
  spotsRemaining: number;
  totalCap: number;
  code: string;
  discountPercent: number;
  cycles: number;
  label: string;
}

export async function getSaveOfferStatus(
  db: DbOrTx,
  organizationId: string,
  interval: BillingInterval | null | undefined,
  hasActivePaidSubscription: boolean,
  isInFreeTrial = false
): Promise<SaveOfferStatus> {
  const spec = getSaveOfferSpec(interval);
  const [countRes] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(schema.billingSaveOffers);
  const totalClaimed = Number(countRes?.count ?? 0);
  const spotsRemaining = Math.max(0, SAVE_OFFER_GLOBAL_CAP - totalClaimed);

  const [existingClaim] = await db
    .select({ id: schema.billingSaveOffers.id })
    .from(schema.billingSaveOffers)
    .where(eq(schema.billingSaveOffers.organizationId, organizationId))
    .limit(1);

  const claimed = Boolean(existingClaim);
  const eligible = hasActivePaidSubscription && !isInFreeTrial && !claimed && spotsRemaining > 0;

  return {
    eligible,
    claimed,
    spotsRemaining,
    totalCap: SAVE_OFFER_GLOBAL_CAP,
    code: spec.code,
    discountPercent: spec.discountPercent,
    cycles: spec.cycles,
    label: spec.label,
  };
}

/**
 * Acquires a transaction-scoped lock so the global 10-customer cap cannot be
 * exceeded under concurrent requests.
 */
export async function lockSaveOfferAllocation(tx: DbOrTx): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(${SAVE_OFFER_ADVISORY_LOCK_KEY})`);
}
