import { randomBytes } from 'node:crypto';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { nextCookies } from 'better-auth/next-js';
import { captcha, magicLink, organization } from 'better-auth/plugins';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { getDb, type AppDb } from './server/db';
import * as schema from './server/db/schema';
import { sendMagicLinkEmail } from './server/email';
import { isTurnstileStrictProduction } from './server/turnstile';

export const SESSION_COOKIE_PREFIX = 'fig';

let ephemeralDevAuthSecret: string | null = null;

function resolveBaseUrl(): string {
  const isVercelProd = process.env.VERCEL_ENV?.trim().toLowerCase() === 'production';
  const vercelHost = isVercelProd
    ? process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL
    : process.env.VERCEL_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return (
    process.env.BETTER_AUTH_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    (vercelHost ? `https://${vercelHost}` : 'http://localhost:3000')
  );
}

function resolveBetterAuthSecret(): string {
  const configured = process.env.BETTER_AUTH_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  if (
    process.env.NODE_ENV === 'test' &&
    process.env.VITEST === 'true' &&
    !process.env.VERCEL_ENV
  ) {
    return 'test-only-better-auth-secret-change-me-32chars';
  }
  if (process.env.NODE_ENV === 'development' && !process.env.VERCEL_ENV) {
    if (!ephemeralDevAuthSecret) {
      ephemeralDevAuthSecret = randomBytes(32).toString('hex');
    }
    return ephemeralDevAuthSecret;
  }
  throw new Error(
    'BETTER_AUTH_SECRET must be set to a random secret of at least 16 characters.'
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

    // First workspace becomes the active one in the same step, so the next request (or a
    // refresh) never lands on a user with no active organization.
    await tx
      .update(schema.user)
      .set({ activeOrganizationId: orgId, updatedAt: new Date() })
      .where(and(eq(schema.user.id, u.id), isNull(schema.user.activeOrganizationId)));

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

function resolveBetterAuthIpHeaders(): string[] {
  if (process.env.VERCEL === '1') {
    return ['x-vercel-forwarded-for'];
  }
  if (process.env.TRUST_X_REAL_IP === 'true') {
    return ['x-real-ip'];
  }
  const customHeader = process.env.TRUSTED_IP_HEADER?.trim().toLowerCase();
  if (customHeader) {
    return [customHeader];
  }
  if (process.env.NODE_ENV !== 'production') {
    return ['x-forwarded-for', 'x-real-ip'];
  }
  // Non-Vercel production must configure TRUST_X_REAL_IP=true or TRUSTED_IP_HEADER
  // so Better Auth rate limiting does not collapse all users into a single IP bucket.
  console.error(
    '[auth] Non-Vercel production detected without TRUST_X_REAL_IP=true or TRUSTED_IP_HEADER; Better Auth IP rate-limit headers are unconfigured.'
  );
  return [];
}

const DUMMY_TURNSTILE_SECRET_RE = /^[123]x000/i;

function extractTurnstileHostname(raw: string | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  try {
    const host = new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`).hostname
      .trim()
      .toLowerCase();
    return host || null;
  } catch {
    return null;
  }
}

function resolveTurnstileAllowedHostnames(strictProd: boolean): string[] {
  const explicit = (process.env.TURNSTILE_HOSTNAMES ?? '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  if (explicit.length > 0) {
    return Array.from(new Set(explicit));
  }
  if (!strictProd) {
    return [];
  }
  const canonical = new Set<string>(['www.egretbill.com', 'egretbill.com']);
  const baseHost = extractTurnstileHostname(resolveBaseUrl());
  if (baseHost && baseHost !== 'localhost' && baseHost !== '127.0.0.1') {
    canonical.add(baseHost);
  }
  const appHost = extractTurnstileHostname(process.env.NEXT_PUBLIC_APP_URL);
  if (appHost && appHost !== 'localhost' && appHost !== '127.0.0.1') {
    canonical.add(appHost);
  }
  const serverAppHost = extractTurnstileHostname(process.env.APP_URL);
  if (serverAppHost && serverAppHost !== 'localhost' && serverAppHost !== '127.0.0.1') {
    canonical.add(serverAppHost);
  }
  const prodHost = extractTurnstileHostname(process.env.VERCEL_PROJECT_PRODUCTION_URL);
  if (prodHost) canonical.add(prodHost);
  if (process.env.VERCEL_ENV?.trim().toLowerCase() === 'preview') {
    const vercelHost = extractTurnstileHostname(process.env.VERCEL_URL);
    if (vercelHost) canonical.add(vercelHost);
    const branchHost = extractTurnstileHostname(process.env.VERCEL_BRANCH_URL);
    if (branchHost) canonical.add(branchHost);
  }
  return Array.from(canonical);
}

function buildAuth(db: AppDb) {
  const baseURL = resolveBaseUrl();
  const trustedOrigins = [baseURL];
  const isVercelProd = process.env.VERCEL_ENV?.trim().toLowerCase() === 'production';
  if (!isVercelProd && process.env.VERCEL_URL) {
    trustedOrigins.push(`https://${process.env.VERCEL_URL}`);
  }
  if (!isVercelProd && process.env.VERCEL_BRANCH_URL) {
    trustedOrigins.push(`https://${process.env.VERCEL_BRANCH_URL}`);
  }
  if (process.env.NODE_ENV !== 'production') {
    trustedOrigins.push('http://localhost:3000', 'http://127.0.0.1:3000');
  }

  const googleConfigured = Boolean(
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
  );
  const turnstileSecret = process.env.TURNSTILE_SECRET_KEY?.trim() ?? '';
  const strictTurnstile = isTurnstileStrictProduction();
  const hasValidTurnstileSecret =
    Boolean(turnstileSecret) &&
    !(strictTurnstile && DUMMY_TURNSTILE_SECRET_RE.test(turnstileSecret));
  const allowedTurnstileHostnames = resolveTurnstileAllowedHostnames(strictTurnstile);

  return betterAuth({
    baseURL,
    secret: resolveBetterAuthSecret(),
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
        ipAddressHeaders: resolveBetterAuthIpHeaders(),
      },
    },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 30,
      customRules: {
        '/get-session': false,
      },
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
      ...(hasValidTurnstileSecret
        ? [
            captcha({
              provider: 'cloudflare-turnstile',
              secretKey: turnstileSecret,
              endpoints: ['/sign-in/magic-link'],
              expectedAction: 'guest_pdf',
              ...(allowedTurnstileHostnames.length > 0
                ? { allowedHostnames: allowedTurnstileHostnames }
                : {}),
            }),
          ]
        : strictTurnstile
          ? [
              {
                id: 'turnstile-strict-guard',
                onRequest: async (request: Request) => {
                  try {
                    const pathname = new URL(request.url).pathname;
                    if (pathname === '/api/auth/sign-in/magic-link') {
                      return {
                        response: new Response(
                          JSON.stringify({
                            error: 'service_unavailable',
                            message: 'Bot verification is not configured.',
                          }),
                          {
                            status: 503,
                            headers: {
                              'Content-Type': 'application/json',
                              'Cache-Control': 'no-store',
                            },
                          }
                        ),
                      };
                    }
                  } catch {
                    // ignore malformed URL
                  }
                },
              },
            ]
          : []),
      nextCookies(), // MUST remain the last plugin
    ],
  });
}

let cachedAuth: ReturnType<typeof buildAuth> | null = null;
let cachedAuthDb: AppDb | null = null;
let cachedAuthKey = '';

export function getAuth() {
  const db = getDb();
  const authKey = [
    process.env.TURNSTILE_SECRET_KEY?.trim() ?? '',
    String(isTurnstileStrictProduction()),
    process.env.TURNSTILE_HOSTNAMES ?? '',
    process.env.VERCEL_ENV ?? '',
    process.env.BETTER_AUTH_URL ?? '',
    process.env.NEXT_PUBLIC_APP_URL ?? '',
    process.env.APP_URL ?? '',
    process.env.VERCEL_PROJECT_PRODUCTION_URL ?? '',
    process.env.VERCEL_URL ?? '',
    process.env.VERCEL_BRANCH_URL ?? '',
  ].join('|');
  if (!cachedAuth || cachedAuthDb !== db || cachedAuthKey !== authKey) {
    cachedAuth = buildAuth(db);
    cachedAuthDb = db;
    cachedAuthKey = authKey;
  }
  return cachedAuth;
}
