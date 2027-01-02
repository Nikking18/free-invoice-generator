import { auth as clerkAuth, currentUser as clerkCurrentUser } from '@clerk/nextjs/server';
import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { ensurePersonalWorkspace, getAuth, SESSION_COOKIE_PREFIX } from '../auth';
import {
  getEffectivePlan,
  getEntitlements,
  getTrialInfo,
  type OrgEntitlementInput,
  type Plan,
  type TrialInfo,
} from '../entitlements';
import { ensureDbReady, isDatabaseConfigured, type DbOrTx } from './db';
import { withOrgScope } from './db/orgScope';
import * as schema from './db/schema';
import { isFreeSeatRole, MAX_FREE_OBSERVER_SEATS, type OrgRole } from '../roles';
import { ApiError, sanitizeErrorForLog } from './http';

/** Returned when Clerk has a signed-in user but no verified email yet. */
const CLERK_EMAIL_UNVERIFIED = Symbol('clerk_email_unverified');

export type { OrgRole };

export interface AuthenticatedIdentity {
  user: {
    id: string;
    email: string;
    emailVerified: boolean;
    name: string;
    image: string | null;
    trialClaimedAt: Date | null;
    activeOrganizationId: string | null;
  };
  sessionId: string | null;
  provider: 'clerk' | 'better-auth';
}

export interface OrgContext {
  user: {
    id: string;
    email: string;
    emailVerified?: boolean;
    name: string;
    image: string | null;
    trialClaimedAt: Date | null;
  };
  sessionId: string;
  organization: typeof schema.organization.$inferSelect;
  role: OrgRole;
  effectivePlan: Plan;
  trial: TrialInfo;
  seatSuspended?: boolean;
  scoped: ReturnType<typeof withOrgScope>;
}

export function isClerkServerConfigured(): boolean {
  return Boolean(
    process.env.CLERK_SECRET_KEY && process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
  );
}

/**
 * Fast-path cookie detection: avoids invoking Auth / Postgres (Neon or local PGlite)
 * for anonymous guests (keeps Neon scale-to-zero healthy & Stage 1 unit tests DB-free).
 */
export function hasSessionCookie(headers: Headers): boolean {
  const cookie = headers.get('cookie');
  if (!cookie) return false;
  if (cookie.includes(`${SESSION_COOKIE_PREFIX}.session_token=`)) {
    return true;
  }
  if (
    isClerkServerConfigured() &&
    (cookie.includes('__session=') ||
      cookie.includes('__client_uat=') ||
      cookie.includes('__session_'))
  ) {
    return true;
  }
  return false;
}

function extractVerifiedClerkEmail(
  cUser: Awaited<ReturnType<typeof clerkCurrentUser>>
): string | null {
  if (!cUser) return null;
  const primaryVerified =
    cUser.primaryEmailAddress?.verification?.status === 'verified'
      ? cUser.primaryEmailAddress.emailAddress
      : null;
  const fallbackVerified =
    cUser.emailAddresses.find((e) => e.verification?.status === 'verified')
      ?.emailAddress ?? null;

  const raw = (primaryVerified || fallbackVerified || '').trim().toLowerCase();
  return raw || null;
}

async function resolveOrProvisionClerkUser(clerkUserId: string) {
  const db = await ensureDbReady();

  // Fast path: already linked in Postgres
  const [existing] = await db
    .select({
      id: schema.user.id,
      email: schema.user.email,
      emailVerified: schema.user.emailVerified,
      name: schema.user.name,
      image: schema.user.image,
      trialClaimedAt: schema.user.trialClaimedAt,
      activeOrganizationId: schema.user.activeOrganizationId,
      clerkUserId: schema.user.clerkUserId,
    })
    .from(schema.user)
    .where(or(eq(schema.user.clerkUserId, clerkUserId), eq(schema.user.id, clerkUserId)))
    .limit(1);

  if (existing) {
    if (!existing.emailVerified) {
      const cUser = await clerkCurrentUser();
      if (!cUser || cUser.id !== clerkUserId) {
        return null;
      }
      const verifiedEmail = extractVerifiedClerkEmail(cUser);
      if (!verifiedEmail) {
        return CLERK_EMAIL_UNVERIFIED;
      }
      if (verifiedEmail !== existing.email.trim().toLowerCase()) {
        return null;
      }
      const [verifiedRow] = await db
        .update(schema.user)
        .set({
          emailVerified: true,
          ...(existing.clerkUserId ? {} : { clerkUserId }),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(schema.user.id, existing.id),
            or(isNull(schema.user.clerkUserId), eq(schema.user.clerkUserId, clerkUserId))
          )
        )
        .returning({
          id: schema.user.id,
          email: schema.user.email,
          emailVerified: schema.user.emailVerified,
          name: schema.user.name,
          image: schema.user.image,
          trialClaimedAt: schema.user.trialClaimedAt,
          activeOrganizationId: schema.user.activeOrganizationId,
        });
      return verifiedRow ?? null;
    }

    if (!existing.clerkUserId) {
      await db
        .update(schema.user)
        .set({ clerkUserId, updatedAt: new Date() })
        .where(eq(schema.user.id, existing.id));
    }
    return existing;
  }

  // First time seeing this Clerk user: fetch profile from Clerk & upsert into Postgres
  const cUser = await clerkCurrentUser();
  if (!cUser || cUser.id !== clerkUserId) {
    return null;
  }

  const primaryEmail = extractVerifiedClerkEmail(cUser);
  if (!primaryEmail) {
    return CLERK_EMAIL_UNVERIFIED;
  }

  const displayName =
    cUser.fullName?.trim() ||
    [cUser.firstName, cUser.lastName].filter(Boolean).join(' ').trim() ||
    primaryEmail.split('@')[0] ||
    'User';
  const imageUrl = cUser.imageUrl || null;
  const now = new Date();

  // If an existing Better Auth user already owns this email, link cleanly only if not bound to another Clerk user
  const [byEmail] = await db
    .select({
      id: schema.user.id,
      email: schema.user.email,
      emailVerified: schema.user.emailVerified,
      name: schema.user.name,
      image: schema.user.image,
      trialClaimedAt: schema.user.trialClaimedAt,
      activeOrganizationId: schema.user.activeOrganizationId,
      clerkUserId: schema.user.clerkUserId,
    })
    .from(schema.user)
    .where(sql`lower(${schema.user.email}) = ${primaryEmail}`)
    .limit(1);

  if (byEmail) {
    if (byEmail.clerkUserId && byEmail.clerkUserId !== clerkUserId) {
      return null;
    }

    const [linked] = await db
      .update(schema.user)
      .set({
        clerkUserId,
        emailVerified: true,
        name: byEmail.name || displayName,
        image: byEmail.image || imageUrl,
        updatedAt: now,
      })
      .where(
        and(
          eq(schema.user.id, byEmail.id),
          byEmail.clerkUserId
            ? eq(schema.user.clerkUserId, clerkUserId)
            : isNull(schema.user.clerkUserId)
        )
      )
      .returning({
        id: schema.user.id,
        email: schema.user.email,
        emailVerified: schema.user.emailVerified,
        name: schema.user.name,
        image: schema.user.image,
        trialClaimedAt: schema.user.trialClaimedAt,
        activeOrganizationId: schema.user.activeOrganizationId,
      });

    if (!linked) {
      return null;
    }

    await ensurePersonalWorkspace({
      id: linked.id,
      name: linked.name,
      email: linked.email,
    });
    return linked;
  }

  // Brand-new user: insert & provision personal workspace idempotently
  await db
    .insert(schema.user)
    .values({
      id: clerkUserId,
      clerkUserId,
      email: primaryEmail,
      name: displayName,
      emailVerified: true,
      image: imageUrl,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();

  const [created] = await db
    .select({
      id: schema.user.id,
      email: schema.user.email,
      emailVerified: schema.user.emailVerified,
      name: schema.user.name,
      image: schema.user.image,
      trialClaimedAt: schema.user.trialClaimedAt,
      activeOrganizationId: schema.user.activeOrganizationId,
      clerkUserId: schema.user.clerkUserId,
    })
    .from(schema.user)
    .where(
      or(
        eq(schema.user.clerkUserId, clerkUserId),
        sql`lower(${schema.user.email}) = ${primaryEmail}`
      )
    )
    .limit(1);

  if (!created) return null;
  if (created.clerkUserId && created.clerkUserId !== clerkUserId) {
    return null;
  }
  if (!created.emailVerified) {
    return null;
  }

  await ensurePersonalWorkspace({
    id: created.id,
    name: created.name,
    email: created.email,
  });

  return created;
}

/**
 * Resolves the authenticated user via Clerk (when configured) with automatic fallback
 * to Better Auth sessions (used in local dev without Clerk keys & Vitest integration tests).
 */
export async function getAuthenticatedIdentity(
  req: Request,
  opts: { rejectUnverifiedEmail?: boolean } = {}
): Promise<AuthenticatedIdentity | null> {
  if (!isDatabaseConfigured()) {
    return null;
  }

  // 1. Clerk authentication (primary in Production & Preview when Clerk is connected)
  // Never fall back to legacy Better Auth cookies while Clerk is configured so Clerk Sign-Out
  // always revokes access completely.
  if (isClerkServerConfigured()) {
    let dbUser: Awaited<ReturnType<typeof resolveOrProvisionClerkUser>>;
    try {
      const { userId: clerkUserId } = await clerkAuth();
      if (!clerkUserId) return null;
      dbUser = await resolveOrProvisionClerkUser(clerkUserId);
    } catch (err) {
      if (err instanceof ApiError) throw err;
      // A signed-in user must not be treated as signed out because Clerk or the DB blipped.
      console.error('[session] Clerk identity lookup failed:', sanitizeErrorForLog(err));
      throw new ApiError(503, 'service_unavailable', 'Temporary sign-in issue. Please try again.');
    }
    if (dbUser === CLERK_EMAIL_UNVERIFIED) {
      if (opts.rejectUnverifiedEmail) {
        throw new ApiError(
          403,
          'email_unverified',
          'Please verify your email address before continuing.'
        );
      }
      return null;
    }
    if (!dbUser) return null;
    return {
      user: dbUser,
      sessionId: null,
      provider: 'clerk',
    };
  }

  // 2. Better Auth cookie fallback
  const cookie = req.headers.get('cookie') || '';
  if (!cookie.includes(`${SESSION_COOKIE_PREFIX}.session_token=`)) {
    return null;
  }

  const db = await ensureDbReady();
  const sessionRes = await getAuth().api.getSession({ headers: req.headers });
  if (!sessionRes?.user || !sessionRes?.session) {
    return null;
  }

  const [dbUser] = await db
    .select({
      id: schema.user.id,
      email: schema.user.email,
      emailVerified: schema.user.emailVerified,
      name: schema.user.name,
      image: schema.user.image,
      trialClaimedAt: schema.user.trialClaimedAt,
      activeOrganizationId: schema.user.activeOrganizationId,
    })
    .from(schema.user)
    .where(eq(schema.user.id, sessionRes.user.id))
    .limit(1);

  if (!dbUser) return null;

  const sessionOrgId =
    (sessionRes.session as { activeOrganizationId?: string | null }).activeOrganizationId ??
    dbUser.activeOrganizationId ??
    null;

  return {
    user: {
      ...dbUser,
      activeOrganizationId: sessionOrgId,
    },
    sessionId: sessionRes.session.id,
    provider: 'better-auth',
  };
}

/**
 * Checks whether a member's seat is currently active under the workspace's effective plan
 * and seat count:
 * - `owner` is always active (so owners can manage billing and remove members after downgrade).
 * - Non-owner seats require a plan with multi-seat entitlement (`seatsIncluded > 1`, i.e. Business).
 * - On Business, paid non-owner seats are kept in deterministic `(createdAt, id)` order up to
 *   `Math.max(0, Math.max(1, org.seatsPurchased) - ownerCount)`, and free observer seats
 *   (`accountant` / `approver`) up to `MAX_FREE_OBSERVER_SEATS`.
 */
export async function isMemberSeatActive(
  db: DbOrTx,
  org: OrgEntitlementInput & { id: string; seatsPurchased: number },
  memberId: string,
  role: string,
  now: Date = new Date()
): Promise<boolean> {
  if (role === 'owner') return true;
  const effectivePlan = getEffectivePlan(org, now);
  if (getEntitlements(effectivePlan).seatsIncluded <= 1) {
    return false;
  }

  if (isFreeSeatRole(role)) {
    const freeRows = await db
      .select({ id: schema.member.id })
      .from(schema.member)
      .where(
        and(
          eq(schema.member.organizationId, org.id),
          inArray(schema.member.role, ['accountant', 'approver'])
        )
      )
      .orderBy(asc(schema.member.createdAt), asc(schema.member.id))
      .limit(MAX_FREE_OBSERVER_SEATS);
    return freeRows.some((m) => m.id === memberId);
  }

  const paidRows = await db
    .select({ id: schema.member.id, role: schema.member.role })
    .from(schema.member)
    .where(
      and(
        eq(schema.member.organizationId, org.id),
        inArray(schema.member.role, ['owner', 'admin', 'member', 'viewer'])
      )
    )
    .orderBy(asc(schema.member.createdAt), asc(schema.member.id));

  const ownerCount = Math.max(1, paidRows.filter((r) => r.role === 'owner').length);
  const maxNonOwnerPaidSeats = Math.max(0, Math.max(1, org.seatsPurchased) - ownerCount);
  return paidRows
    .filter((r) => r.role !== 'owner')
    .slice(0, maxNonOwnerPaidSeats)
    .some((m) => m.id === memberId);
}

export async function getOptionalOrgContext(
  req: Request,
  opts: { rejectUnverifiedEmail?: boolean } = {}
): Promise<OrgContext | null> {
  if (!hasSessionCookie(req.headers) && !isClerkServerConfigured()) {
    return null;
  }
  if (!isDatabaseConfigured()) {
    return null;
  }

  // Avoid hitting Clerk/DB for completely anonymous requests with no cookies at all
  if (!req.headers.get('cookie') && !req.headers.get('authorization')) {
    return null;
  }

  const identity = await getAuthenticatedIdentity(req, opts);
  if (!identity || !identity.user.emailVerified) return null;

  const db = await ensureDbReady();
  const userId = identity.user.id;
  let activeOrgId = identity.user.activeOrganizationId;
  const now = new Date();

  // Always verify live membership in activeOrganizationId (prevents stale access after team removal)
  let row = activeOrgId
    ? (
        await db
          .select({
            memberId: schema.member.id,
            org: schema.organization,
            role: schema.member.role,
          })
          .from(schema.member)
          .innerJoin(
            schema.organization,
            eq(schema.member.organizationId, schema.organization.id)
          )
          .where(
            and(
              eq(schema.member.userId, userId),
              eq(schema.member.organizationId, activeOrgId)
            )
          )
          .limit(1)
      )[0]
    : undefined;

  if (row) {
    const active = await isMemberSeatActive(db, row.org, row.memberId, row.role, now);
    if (!active) {
      const method = req?.method?.toUpperCase() ?? 'GET';
      if (req && method !== 'GET' && method !== 'HEAD') {
        throw new ApiError(
          403,
          'plan_required',
          'Your workspace seat is currently inactive because the workspace plan or seat count changed. Ask the workspace owner to upgrade or add a seat.'
        );
      }
      row = undefined;
    }
  }

  if (!row) {
    const memberships = await db
      .select({
        memberId: schema.member.id,
        org: schema.organization,
        role: schema.member.role,
      })
      .from(schema.member)
      .innerJoin(
        schema.organization,
        eq(schema.member.organizationId, schema.organization.id)
      )
      .where(eq(schema.member.userId, userId))
      .orderBy(asc(schema.member.createdAt), asc(schema.member.id));

    if (memberships.length === 0) {
      activeOrgId = await ensurePersonalWorkspace({
        id: userId,
        name: identity.user.name,
        email: identity.user.email,
      });
      row = (
        await db
          .select({
            memberId: schema.member.id,
            org: schema.organization,
            role: schema.member.role,
          })
          .from(schema.member)
          .innerJoin(
            schema.organization,
            eq(schema.member.organizationId, schema.organization.id)
          )
          .where(
            and(
              eq(schema.member.userId, userId),
              eq(schema.member.organizationId, activeOrgId)
            )
          )
          .limit(1)
      )[0];
    } else {
      for (const candidate of memberships) {
        if (
          await isMemberSeatActive(
            db,
            candidate.org,
            candidate.memberId,
            candidate.role,
            now
          )
        ) {
          row = candidate;
          break;
        }
      }
      if (!row) {
        throw new ApiError(
          403,
          'plan_required',
          'Your workspace seat is currently inactive because the workspace plan or seat count changed. Ask the workspace owner to upgrade or add a seat.'
        );
      }
    }

    if (row && row.org.id !== identity.user.activeOrganizationId) {
      await db
        .update(schema.user)
        .set({ activeOrganizationId: row.org.id, updatedAt: now })
        .where(eq(schema.user.id, userId));

      if (identity.sessionId) {
        await db
          .update(schema.session)
          .set({ activeOrganizationId: row.org.id, updatedAt: now })
          .where(eq(schema.session.id, identity.sessionId));
      }
    }
  }

  if (!row) return null;

  const effectivePlan = getEffectivePlan(row.org, now);
  const trial = getTrialInfo(row.org, now);

  return {
    user: {
      id: identity.user.id,
      email: identity.user.email,
      emailVerified: identity.user.emailVerified,
      name: identity.user.name,
      image: identity.user.image,
      trialClaimedAt: identity.user.trialClaimedAt,
    },
    sessionId: identity.sessionId ?? `clerk:${identity.user.id}`,
    organization: row.org,
    role: row.role as OrgRole,
    effectivePlan,
    trial,
    seatSuspended: false,
    scoped: withOrgScope(row.org.id, db),
  };
}

export async function requireOrgContext(req: Request): Promise<OrgContext> {
  // Optional callers (guest PDF) keep treating unverified Clerk users as guests; required ones get 403.
  const ctx = await getOptionalOrgContext(req, { rejectUnverifiedEmail: true });
  if (!ctx) {
    throw new ApiError(
      401,
      'unauthorized',
      'Please sign in to access your cloud workspace.'
    );
  }
  return ctx;
}

export function assertOrgRole(ctx: OrgContext, allowed: readonly OrgRole[]): void {
  if (!allowed.includes(ctx.role)) {
    throw new ApiError(
      403,
      'forbidden',
      'Your workspace role does not allow this action.'
    );
  }
}
