import { and, asc, eq } from 'drizzle-orm';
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
import { ApiError } from './http';

export type OrgRole = 'owner' | 'admin' | 'member' | 'viewer';

export interface OrgContext {
  user: {
    id: string;
    email: string;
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

/**
 * Fast-path cookie detection: avoids invoking Better Auth / Postgres (Neon or local PGlite)
 * for anonymous guests (keeps Neon scale-to-zero healthy & Stage 1 unit tests DB-free).
 */
export function hasSessionCookie(headers: Headers): boolean {
  const cookie = headers.get('cookie');
  if (!cookie) return false;
  return cookie.includes(`${SESSION_COOKIE_PREFIX}.session_token=`);
}

export async function getOptionalOrgContext(req: Request): Promise<OrgContext | null> {
  if (!hasSessionCookie(req.headers) || !isDatabaseConfigured()) {
    return null;
  }

  const db = await ensureDbReady();
  const sessionRes = await getAuth().api.getSession({ headers: req.headers });
  if (!sessionRes?.user || !sessionRes?.session) {
    return null;
  }

  const userId = sessionRes.user.id;
  let activeOrgId = (sessionRes.session as { activeOrganizationId?: string | null })
    .activeOrganizationId;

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
        name: sessionRes.user.name,
        email: sessionRes.user.email,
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

    if (
      row &&
      row.org.id !==
        (sessionRes.session as { activeOrganizationId?: string | null })
          .activeOrganizationId
    ) {
      await db
        .update(schema.session)
        .set({ activeOrganizationId: row.org.id, updatedAt: new Date() })
        .where(eq(schema.session.id, sessionRes.session.id));
    }
  }

  if (!row) return null;

  const [dbUser] = await db
    .select({
      id: schema.user.id,
      email: schema.user.email,
      name: schema.user.name,
      image: schema.user.image,
      trialClaimedAt: schema.user.trialClaimedAt,
    })
    .from(schema.user)
    .where(eq(schema.user.id, userId))
    .limit(1);

  if (!dbUser) return null;

  const effectivePlan = getEffectivePlan(row.org);
  const trial = getTrialInfo(row.org);

  return {
    user: dbUser,
    sessionId: sessionRes.session.id,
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
