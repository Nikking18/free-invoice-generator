import { auth as clerkAuth, currentUser as clerkCurrentUser } from '@clerk/nextjs/server';
import { and, asc, eq, or } from 'drizzle-orm';
import { ensurePersonalWorkspace, getAuth, SESSION_COOKIE_PREFIX } from '../auth';
import {
  getEffectivePlan,
  getTrialInfo,
  type Plan,
  type TrialInfo,
} from '../entitlements';
import { ensureDbReady, isDatabaseConfigured } from './db';
import { withOrgScope } from './db/orgScope';
import * as schema from './db/schema';
import type { OrgRole } from '../roles';
import { ApiError } from './http';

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
        return null;
      }
      const [verifiedRow] = await db
        .update(schema.user)
        .set({
          emailVerified: true,
          ...(existing.clerkUserId ? {} : { clerkUserId }),
          updatedAt: new Date(),
        })
        .where(eq(schema.user.id, existing.id))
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
    return null;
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
    .where(eq(schema.user.email, primaryEmail))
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
      .where(eq(schema.user.id, byEmail.id))
      .returning({
        id: schema.user.id,
        email: schema.user.email,
        emailVerified: schema.user.emailVerified,
        name: schema.user.name,
        image: schema.user.image,
        trialClaimedAt: schema.user.trialClaimedAt,
        activeOrganizationId: schema.user.activeOrganizationId,
      });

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
    .where(or(eq(schema.user.clerkUserId, clerkUserId), eq(schema.user.email, primaryEmail)))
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
  req: Request
): Promise<AuthenticatedIdentity | null> {
  if (!isDatabaseConfigured()) {
    return null;
  }

  // 1. Clerk authentication (primary in Production & Preview when Clerk is connected)
  // Never fall back to legacy Better Auth cookies while Clerk is configured so Clerk Sign-Out
  // always revokes access completely.
  if (isClerkServerConfigured()) {
    try {
      const { userId: clerkUserId } = await clerkAuth();
      if (!clerkUserId) return null;
      const dbUser = await resolveOrProvisionClerkUser(clerkUserId);
      if (!dbUser) return null;
      return {
        user: dbUser,
        sessionId: null,
        provider: 'clerk',
      };
    } catch {
      return null;
    }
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

export async function getOptionalOrgContext(req: Request): Promise<OrgContext | null> {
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

  const identity = await getAuthenticatedIdentity(req);
  if (!identity || !identity.user.emailVerified) return null;

  const db = await ensureDbReady();
  const userId = identity.user.id;
  let activeOrgId = identity.user.activeOrganizationId;

  // Always verify live membership in activeOrganizationId (prevents stale access after team removal)
  let row = activeOrgId
    ? (
        await db
          .select({ org: schema.organization, role: schema.member.role })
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

  if (!row) {
    // Fallback to user's earliest membership, or self-heal personal workspace if missing
    row = (
      await db
        .select({ org: schema.organization, role: schema.member.role })
        .from(schema.member)
        .innerJoin(
          schema.organization,
          eq(schema.member.organizationId, schema.organization.id)
        )
        .where(eq(schema.member.userId, userId))
        .orderBy(asc(schema.member.createdAt))
        .limit(1)
    )[0];

    if (!row) {
      activeOrgId = await ensurePersonalWorkspace({
        id: userId,
        name: identity.user.name,
        email: identity.user.email,
      });
      row = (
        await db
          .select({ org: schema.organization, role: schema.member.role })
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
    }

    if (row && row.org.id !== identity.user.activeOrganizationId) {
      const now = new Date();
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

  const effectivePlan = getEffectivePlan(row.org);
  const trial = getTrialInfo(row.org);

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
    scoped: withOrgScope(row.org.id, db),
  };
}

export async function requireOrgContext(req: Request): Promise<OrgContext> {
  const ctx = await getOptionalOrgContext(req);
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
