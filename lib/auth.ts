import { randomBytes } from 'node:crypto';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { nextCookies } from 'better-auth/next-js';
import { captcha, magicLink, organization } from 'better-auth/plugins';
import { asc, eq } from 'drizzle-orm';
import { getDb, type AppDb } from './server/db';
import * as schema from './server/db/schema';
import { sendMagicLinkEmail } from './server/email';

export const SESSION_COOKIE_PREFIX = 'fig';

function resolveBaseUrl(): string {
  return (
    process.env.BETTER_AUTH_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    (process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : 'http://localhost:3000')
  );
}

/**
 * Idempotently ensures a newly created (or legacy) user owns a personal workspace
 * and a clean default business profile row inside a single transaction.
 */
export async function ensurePersonalWorkspace(u: {
  id: string;
  name?: string | null;
  email: string;
}): Promise<string> {
  const db = getDb();

  return db.transaction(async (tx) => {
    // Serialize concurrent first-login requests (e.g. parallel /api/v1/* mounts) on the user row
    // so a brand-new user never gets duplicate personal workspaces under READ COMMITTED.
    await tx
      .select({ id: schema.user.id })
      .from(schema.user)
      .where(eq(schema.user.id, u.id))
      .for('update');

    const existing = await tx
      .select({ organizationId: schema.member.organizationId })
      .from(schema.member)
      .where(eq(schema.member.userId, u.id))
      .orderBy(asc(schema.member.createdAt))
      .limit(1);

    if (existing[0]) {
      return existing[0].organizationId;
    }

    const orgId = `org_${randomBytes(12).toString('hex')}`;
    const slug = `ws-${randomBytes(8).toString('hex')}`;
    const displayName = (u.name?.trim() || u.email.split('@')[0] || 'My').slice(0, 60);

    await tx.insert(schema.organization).values({
      id: orgId,
      name: `${displayName}'s Workspace`,
      slug,
      type: 'personal',
      plan: 'free',
      subscriptionStatus: 'active',
      seatsPurchased: 1,
    });

    await tx.insert(schema.member).values({
      id: `mem_${randomBytes(12).toString('hex')}`,
      organizationId: orgId,
      userId: u.id,
      role: 'owner',
    });

    // Clean user-owned profile defaults (never seeds "Acme Services & Consulting")
    await tx.insert(schema.businessProfiles).values({
      organizationId: orgId,
      name: '',
      ownerName: u.name?.trim() || '',
      email: u.email,
      defaultCurrency: 'USD',
      defaultCurrencySymbol: '$',
      defaultTaxRateBps: 0,
      defaultPaymentTerms: 'Net 15 Days',
      defaultTemplateStyle: 'classic',
      defaultInvoiceLanguage: 'en',
      isDefault: true,
    });

    return orgId;
  });
}

function buildAuth(db: AppDb) {
  const baseURL = resolveBaseUrl();
  const trustedOrigins = [baseURL];
  if (process.env.VERCEL_URL) {
    trustedOrigins.push(`https://${process.env.VERCEL_URL}`);
  }
  if (process.env.NODE_ENV !== 'production') {
    trustedOrigins.push('http://localhost:3000', 'http://127.0.0.1:3000');
  }

  const googleConfigured = Boolean(
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
  );
  const turnstileSecret = process.env.TURNSTILE_SECRET_KEY;

  return betterAuth({
    baseURL,
    secret:
      process.env.BETTER_AUTH_SECRET ||
      (process.env.NODE_ENV === 'production'
        ? undefined
        : 'dev-only-better-auth-secret-change-me-32chars'),
    trustedOrigins,
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema,
    }),
    emailAndPassword: {
      enabled: false, // Passwordless only: Google OAuth + Email Magic Link
    },
    socialProviders: googleConfigured
      ? {
          google: {
            clientId: process.env.GOOGLE_CLIENT_ID!,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
          },
        }
      : {},
    user: {
      additionalFields: {
        trialClaimedAt: {
          type: 'date',
          required: false,
          input: false,
        },
      },
    },
    advanced: {
      cookiePrefix: SESSION_COOKIE_PREFIX,
      useSecureCookies: process.env.NODE_ENV === 'production',
      ipAddress: {
        ipAddressHeaders: ['x-vercel-forwarded-for', 'x-real-ip', 'x-forwarded-for'],
      },
    },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 30,
    },
    databaseHooks: {
      user: {
        create: {
          after: async (createdUser) => {
            await ensurePersonalWorkspace({
              id: createdUser.id,
              name: createdUser.name,
              email: createdUser.email,
            });
          },
        },
      },
      session: {
        create: {
          before: async (sess) => {
            const currentDb = getDb();
            const membership = await currentDb
              .select({ organizationId: schema.member.organizationId })
              .from(schema.member)
              .where(eq(schema.member.userId, sess.userId))
              .orderBy(asc(schema.member.createdAt))
              .limit(1);

            return {
              data: {
                ...sess,
                activeOrganizationId: membership[0]?.organizationId ?? null,
              },
            };
          },
        },
      },
    },
    plugins: [
      magicLink({
        expiresIn: 600, // 10 minutes
        sendMagicLink: async ({ email, url }) => {
          await sendMagicLinkEmail({ email, url });
        },
      }),
      organization({
        // Stage 2: 1 personal workspace per user (prevents multiplying Free 10/mo & 25-invoice caps).
        // Stage 3 unlocks team creation on Business plan.
        allowUserToCreateOrganization: false,
        schema: {
          organization: {
            additionalFields: {
              type: {
                type: 'string',
                required: false,
                defaultValue: 'personal',
                input: false,
              },
              plan: {
                type: 'string',
                required: false,
                defaultValue: 'free',
                input: false,
              },
              subscriptionStatus: {
                type: 'string',
                required: false,
                defaultValue: 'active',
                input: false,
              },
              trialEndsAt: {
                type: 'date',
                required: false,
                input: false,
              },
              gracePeriodEndsAt: {
                type: 'date',
                required: false,
                input: false,
              },
              seatsPurchased: {
                type: 'number',
                required: false,
                defaultValue: 1,
                input: false,
              },
              billingProvider: {
                type: 'string',
                required: false,
                input: false,
              },
              billingInterval: {
                type: 'string',
                required: false,
                input: false,
              },
              currentPeriodEnd: {
                type: 'date',
                required: false,
                input: false,
              },
              cancelAtPeriodEnd: {
                type: 'boolean',
                required: false,
                defaultValue: false,
                input: false,
              },
              billingCustomerId: {
                type: 'string',
                required: false,
                input: false,
              },
              billingSubscriptionId: {
                type: 'string',
                required: false,
                input: false,
              },
              billingSeatItemId: {
                type: 'string',
                required: false,
                input: false,
              },
            },
          },
        },
      }),
      ...(turnstileSecret
        ? [
            captcha({
              provider: 'cloudflare-turnstile',
              secretKey: turnstileSecret,
              endpoints: ['/sign-in/magic-link'],
            }),
          ]
        : []),
      nextCookies(), // MUST remain the last plugin
    ],
  });
}

let cachedAuth: ReturnType<typeof buildAuth> | null = null;
let cachedAuthDb: AppDb | null = null;

export function getAuth() {
  const db = getDb();
  if (!cachedAuth || cachedAuthDb !== db) {
    cachedAuth = buildAuth(db);
    cachedAuthDb = db;
  }
  return cachedAuth;
}
