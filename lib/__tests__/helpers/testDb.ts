import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { getEffectivePlan, getTrialInfo } from '../../entitlements';
import { setDbForTests, type AppDb } from '../../server/db';
import { withOrgScope } from '../../server/db/orgScope';
import * as schema from '../../server/db/schema';
import type { OrgContext, OrgRole } from '../../server/session';

export interface TestDbHandle {
  client: PGlite;
  db: AppDb;
  close(): Promise<void>;
}

const MIGRATIONS_FOLDER = path.resolve(process.cwd(), 'drizzle');

/**
 * Boots a fresh in-memory PGlite instance, applies real SQL migrations from ./drizzle,
 * and binds it as the active DB handle via setDbForTests().
 */
export async function createTestDb(): Promise<TestDbHandle> {
  const client = new PGlite();
  const pgDb = drizzle(client, { schema });
  await migrate(pgDb, { migrationsFolder: MIGRATIONS_FOLDER });

  const db = pgDb as unknown as AppDb;
  setDbForTests(db);

  return {
    client,
    db,
    async close() {
      setDbForTests(null);
      await client.close();
    },
  };
}

export interface SeedWorkspaceOptions {
  email?: string;
  name?: string;
  role?: OrgRole;
  plan?: 'free' | 'pro' | 'business';
  subscriptionStatus?: 'active' | 'trialing' | 'past_due' | 'canceled';
  trialEndsAt?: Date | null;
  trialClaimedAt?: Date | null;
  defaultCurrency?: string;
  defaultCurrencySymbol?: string;
  logoStorageKey?: string | null;
  now?: Date;
}

export async function seedWorkspace(
  db: AppDb,
  opts: SeedWorkspaceOptions = {}
): Promise<OrgContext> {
  const suffix = randomBytes(6).toString('hex');
  const userId = `usr_${suffix}`;
  const orgId = `org_${suffix}`;
  const email = opts.email ?? `user-${suffix}@example.com`;
  const name = opts.name ?? `User ${suffix}`;
  const role: OrgRole = opts.role ?? 'owner';
  const plan = opts.plan ?? 'free';
  const subscriptionStatus = opts.subscriptionStatus ?? 'active';
  const now = opts.now ?? new Date();

  const [createdUser] = await db
    .insert(schema.user)
    .values({
      id: userId,
      name,
      email,
      emailVerified: true,
      trialClaimedAt: opts.trialClaimedAt ?? null,
    })
    .returning();

  const [createdOrg] = await db
    .insert(schema.organization)
    .values({
      id: orgId,
      name: `${name}'s Workspace`,
      slug: `ws-${suffix}`,
      type: 'personal',
      plan,
      subscriptionStatus,
      trialEndsAt: opts.trialEndsAt ?? null,
      seatsPurchased: 1,
    })
    .returning();

  await db.insert(schema.member).values({
    id: `mem_${suffix}`,
    organizationId: orgId,
    userId,
    role,
  });

  await db.insert(schema.businessProfiles).values({
    organizationId: orgId,
    name: '',
    ownerName: name,
    email,
    logoStorageKey: opts.logoStorageKey ?? null,
    logoContentType: opts.logoStorageKey ? 'image/png' : null,
    logoUpdatedAt: opts.logoStorageKey ? now : null,
    defaultCurrency: opts.defaultCurrency ?? 'USD',
    defaultCurrencySymbol: opts.defaultCurrencySymbol ?? '$',
    defaultTaxRateBps: 0,
    defaultPaymentTerms: 'Net 15 Days',
    defaultTemplateStyle: 'classic',
    defaultInvoiceLanguage: 'en',
    isDefault: true,
  });

  return {
    user: {
      id: createdUser.id,
      email: createdUser.email,
      name: createdUser.name,
      image: createdUser.image,
      trialClaimedAt: createdUser.trialClaimedAt,
    },
    sessionId: `sess_${suffix}`,
    organization: createdOrg,
    role,
    effectivePlan: getEffectivePlan(createdOrg, now),
    trial: getTrialInfo(createdOrg, now),
    scoped: withOrgScope(orgId, db),
  };
}
