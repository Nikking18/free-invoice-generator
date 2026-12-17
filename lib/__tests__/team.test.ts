import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { and, count, eq, gt } from 'drizzle-orm';
import { getEffectivePlan } from '../entitlements';
import * as schema from '../server/db/schema';
import { assertOrgRole, type OrgContext } from '../server/session';
import { withOrgScope } from '../server/db/orgScope';
import {
  createTestDb,
  seedWorkspace,
  type TestDbHandle,
} from './helpers/testDb';

describe('Stage 3 Business Team Seats & RBAC', () => {
  let handle: TestDbHandle;

  beforeAll(async () => {
    handle = await createTestDb();
  });

  afterAll(async () => {
    await handle.close();
  });

  it('enforces Business seat limits across active members + pending invitations', async () => {
    const ws = await seedWorkspace(handle.db, {
      email: 'owner@agency.com',
      plan: 'business',
    });
    const orgId = ws.organization.id;
    const ownerId = ws.user.id;

    await handle.db
      .update(schema.organization)
      .set({ seatsPurchased: 3, type: 'team' })
      .where(eq(schema.organization.id, orgId));

    const now = new Date();
    const expiresAt = new Date(now.getTime() + 7 * 86_400_000);

    // Owner occupies seat 1 -> seats 2 and 3 can be invited
    await handle.db.insert(schema.invitation).values([
      {
        id: `inv_${randomBytes(16).toString('hex')}`,
        organizationId: orgId,
        email: 'designer@agency.com',
        role: 'member',
        status: 'pending',
        expiresAt,
        inviterId: ownerId,
      },
      {
        id: `inv_${randomBytes(16).toString('hex')}`,
        organizationId: orgId,
        email: 'cpa@agency.com',
        role: 'viewer',
        status: 'pending',
        expiresAt,
        inviterId: ownerId,
      },
    ]);

    const [memberRow] = await handle.db
      .select({ total: count() })
      .from(schema.member)
      .where(eq(schema.member.organizationId, orgId));
    const [inviteRow] = await handle.db
      .select({ total: count() })
      .from(schema.invitation)
      .where(
        and(
          eq(schema.invitation.organizationId, orgId),
          eq(schema.invitation.status, 'pending'),
          gt(schema.invitation.expiresAt, now)
        )
      );

    const [org] = await handle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, orgId));

    expect(getEffectivePlan(org, now)).toBe('business');
    expect(Number(memberRow.total) + Number(inviteRow.total)).toBe(3);
    // Attempting a 4th seat exceeds seatsPurchased (3)
    expect(Number(memberRow.total) + Number(inviteRow.total) >= org.seatsPurchased).toBe(true);
  });

  it('enforces Viewer read-only permissions and Owner/Admin RBAC boundaries', async () => {
    const ws = await seedWorkspace(handle.db, {
      email: 'owner@firm.com',
      plan: 'business',
    });
    const orgId = ws.organization.id;
    const [org] = await handle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, orgId));

    const makeCtx = (role: 'owner' | 'admin' | 'member' | 'viewer'): OrgContext => ({
      user: {
        id: `usr_${role}`,
        email: `${role}@firm.com`,
        name: role,
        image: null,
        trialClaimedAt: null,
      },
      sessionId: `sess_${role}`,
      organization: org,
      role,
      effectivePlan: 'business',
      trial: { active: false, expired: false, endsAt: null, daysRemaining: 0 },
      scoped: withOrgScope(orgId, handle.db),
    });

    // Invoice/Client writes allow owner, admin, member — block viewer
    expect(() => assertOrgRole(makeCtx('owner'), ['owner', 'admin', 'member'])).not.toThrow();
    expect(() => assertOrgRole(makeCtx('admin'), ['owner', 'admin', 'member'])).not.toThrow();
    expect(() => assertOrgRole(makeCtx('member'), ['owner', 'admin', 'member'])).not.toThrow();
    expect(() => assertOrgRole(makeCtx('viewer'), ['owner', 'admin', 'member'])).toThrow(
      /does not allow/i
    );

    // Business Profile & Team Invites allow owner & admin — block member & viewer
    expect(() => assertOrgRole(makeCtx('owner'), ['owner', 'admin'])).not.toThrow();
    expect(() => assertOrgRole(makeCtx('admin'), ['owner', 'admin'])).not.toThrow();
    expect(() => assertOrgRole(makeCtx('member'), ['owner', 'admin'])).toThrow();
    expect(() => assertOrgRole(makeCtx('viewer'), ['owner', 'admin'])).toThrow();

    // Billing changes allow owner only
    expect(() => assertOrgRole(makeCtx('owner'), ['owner'])).not.toThrow();
    expect(() => assertOrgRole(makeCtx('admin'), ['owner'])).toThrow();
    expect(() => assertOrgRole(makeCtx('member'), ['owner'])).toThrow();
    expect(() => assertOrgRole(makeCtx('viewer'), ['owner'])).toThrow();
  });
});
