import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { createBlankInvoice } from '../invoiceDefaults';
import { DEFAULT_BUSINESS_PROFILE } from '../storage';
import { getAuth } from '../auth';
import { getAdminEmails, isAdminEmail, requireAdminContext, SUPER_ADMIN_EMAIL } from '../server/admin';
import * as schema from '../server/db/schema';
import { getDevMagicLink, sendInvoiceEmail, sendMagicLinkEmail } from '../server/email';
import { ApiError, assertSameOrigin, handleApiError, resolveAppOrigin } from '../server/http';
import {
  enforceRateLimit,
  MemoryRateLimitStore,
  resetRateLimitStoreForTests,
  setRateLimitStoreForTests,
} from '../server/rateLimit';
import { RenderRequestSchema } from '../server/renderRequest';
import { ProfileUpdateSchema, sanitizeSafeUrl } from '../server/schemas';
import * as sessionMod from '../server/session';
import type { OrgContext, OrgRole } from '../server/session';
import { GET as ADMIN_OVERVIEW_GET } from '../../app/api/admin/overview/route';
import { POST as BILLING_SYNC_POST } from '../../app/api/billing/sync/route';
import { POST as PDF_POST } from '../../app/api/pdf/route';
import {
  GET as INVOICES_GET,
  POST as INVOICES_POST,
} from '../../app/api/v1/invoices/route';
import { POST as VERIFY_EMAIL_POST } from '../../app/api/v1/profile/verify-email/route';
import { GET as WORKSPACE_GET } from '../../app/api/v1/workspace/route';
import AdminPage from '../../app/admin/page';
import { createTestDb, seedWorkspace, type TestDbHandle } from './helpers/testDb';

class NextUnauthorizedSentinel extends Error {
  constructor() {
    super('NEXT_HTTP_ERROR_FALLBACK;401');
  }
}

class NextForbiddenSentinel extends Error {
  constructor() {
    super('NEXT_HTTP_ERROR_FALLBACK;403');
  }
}

const mockHeaders = vi.fn(async () => new Headers());
const mockClerkAuth = vi.fn(async (): Promise<{ userId: string | null }> => ({ userId: null }));
const mockClerkCurrentUser = vi.fn(async (): Promise<unknown> => null);

vi.mock('next/headers', () => ({
  headers: () => mockHeaders(),
}));

vi.mock('next/navigation', () => ({
  unauthorized: () => {
    throw new NextUnauthorizedSentinel();
  },
  forbidden: () => {
    throw new NextForbiddenSentinel();
  },
}));

vi.mock('@clerk/nextjs/server', () => ({
  auth: () => mockClerkAuth(),
  currentUser: () => mockClerkCurrentUser(),
}));

function buildSampleRenderPayload(overrides: Record<string, unknown> = {}) {
  const invoice = {
    ...createBlankInvoice(DEFAULT_BUSINESS_PROFILE, 'INV-SEC-1', { withSampleItem: true }),
    clientName: 'Security Test Client',
  };
  return {
    invoice,
    profile: { ...DEFAULT_BUSINESS_PROFILE },
    ...overrides,
  };
}

describe('Security Hardening & Acceptance Regression Suite (SPEC §6)', () => {
  const envSnapshot = { ...process.env };
  let dbHandle: TestDbHandle | null = null;

  beforeEach(() => {
    resetRateLimitStoreForTests();
    mockHeaders.mockImplementation(async () => new Headers());
    mockClerkAuth.mockImplementation(async () => ({ userId: null }));
    mockClerkCurrentUser.mockImplementation(async () => null);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    resetRateLimitStoreForTests();
    setRateLimitStoreForTests(null);
    if (dbHandle) {
      await dbHandle.close();
      dbHandle = null;
    }
    // Restore mutated env vars cleanly
    for (const key of Object.keys(process.env)) {
      if (!(key in envSnapshot)) {
        delete process.env[key];
      }
    }
    Object.assign(process.env, envSnapshot);
  });

  describe('1. requireAdminContext & /api/admin/overview sole Super Admin lockdown', () => {
    it('enforces 401 unauthenticated, 403 for support@striipz.com or unverified users, and 200 only for verified Super Admin', async () => {
      process.env.ADMIN_EMAILS = `support@striipz.com, ${SUPER_ADMIN_EMAIL}`;
      expect(getAdminEmails()).toEqual([SUPER_ADMIN_EMAIL]);
      expect(isAdminEmail('support@striipz.com')).toBe(false);
      expect(isAdminEmail(SUPER_ADMIN_EMAIL)).toBe(true);

      const req = new Request('https://www.freeinvoice.live/api/admin/overview');

      // Unauthenticated -> 401
      vi.spyOn(sessionMod, 'getAuthenticatedIdentity').mockResolvedValueOnce(null);
      await expect(requireAdminContext(req)).rejects.toMatchObject({
        status: 401,
        code: 'unauthorized',
      } satisfies Partial<ApiError>);

      // Non-super-admin (support@striipz.com) even with emailVerified: true -> 403
      vi.spyOn(sessionMod, 'getAuthenticatedIdentity').mockResolvedValueOnce({
        user: {
          id: 'usr_support',
          email: 'support@striipz.com',
          emailVerified: true,
          name: 'Support',
          image: null,
          trialClaimedAt: null,
          activeOrganizationId: null,
        },
        sessionId: null,
        provider: 'clerk',
      });
      await expect(requireAdminContext(req)).rejects.toMatchObject({
        status: 403,
        code: 'forbidden',
      } satisfies Partial<ApiError>);

      // Super Admin email with emailVerified: false -> 403
      vi.spyOn(sessionMod, 'getAuthenticatedIdentity').mockResolvedValueOnce({
        user: {
          id: 'usr_unverified_admin',
          email: SUPER_ADMIN_EMAIL,
          emailVerified: false,
          name: 'Nikhil',
          image: null,
          trialClaimedAt: null,
          activeOrganizationId: null,
        },
        sessionId: null,
        provider: 'clerk',
      });
      await expect(requireAdminContext(req)).rejects.toMatchObject({
        status: 403,
        code: 'forbidden',
      } satisfies Partial<ApiError>);

      // HTTP route check: 401, 403, and 200 with PGlite DB
      dbHandle = await createTestDb();

      vi.spyOn(sessionMod, 'getAuthenticatedIdentity').mockResolvedValueOnce(null);
      expect((await ADMIN_OVERVIEW_GET(req)).status).toBe(401);

      vi.spyOn(sessionMod, 'getAuthenticatedIdentity').mockResolvedValueOnce({
        user: {
          id: 'usr_support',
          email: 'support@striipz.com',
          emailVerified: true,
          name: 'Support',
          image: null,
          trialClaimedAt: null,
          activeOrganizationId: null,
        },
        sessionId: null,
        provider: 'clerk',
      });
      expect((await ADMIN_OVERVIEW_GET(req)).status).toBe(403);

      vi.spyOn(sessionMod, 'getAuthenticatedIdentity').mockResolvedValueOnce({
        user: {
          id: 'usr_super',
          email: SUPER_ADMIN_EMAIL,
          emailVerified: true,
          name: 'Nikhil',
          image: null,
          trialClaimedAt: null,
          activeOrganizationId: null,
        },
        sessionId: null,
        provider: 'clerk',
      });
      const okRes = await ADMIN_OVERVIEW_GET(req);
      expect(okRes.status).toBe(200);
      const body = await okRes.json();
      expect(body.adminEmail).toBe(SUPER_ADMIN_EMAIL);
    });
  });

  describe('2. lib/server/session.ts emailVerified guards, Clerk hijack prevention & /api/v1/workspace isAdmin', () => {
    it('rejects unverified Clerk users on fast-path & provisioning, re-verifies when newly verified, and refuses cross-clerkUserId hijack', async () => {
      dbHandle = await createTestDb();
      process.env.CLERK_SECRET_KEY = 'sk_test_mock';
      process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = 'pk_test_mock';

      // (a) Fast-path user in DB with emailVerified: false
      await dbHandle.db.insert(schema.user).values({
        id: 'clerk_fast_1',
        clerkUserId: 'clerk_fast_1',
        email: 'fast@example.com',
        name: 'Fast User',
        emailVerified: false,
      });

      mockClerkAuth.mockResolvedValue({ userId: 'clerk_fast_1' });
      mockClerkCurrentUser.mockResolvedValueOnce({
        id: 'clerk_fast_1',
        primaryEmailAddress: {
          emailAddress: 'fast@example.com',
          verification: { status: 'unverified' },
        },
        emailAddresses: [
          { emailAddress: 'fast@example.com', verification: { status: 'unverified' } },
        ],
      });

      // Fails closed when Clerk also says unverified
      const unverifiedRes = await sessionMod.getAuthenticatedIdentity(
        new Request('http://localhost:3000/api/v1/workspace')
      );
      expect(unverifiedRes).toBeNull();

      // Re-verifies and promotes emailVerified -> true once Clerk reports verified
      mockClerkCurrentUser.mockResolvedValueOnce({
        id: 'clerk_fast_1',
        primaryEmailAddress: {
          emailAddress: 'fast@example.com',
          verification: { status: 'verified' },
        },
        emailAddresses: [
          { emailAddress: 'fast@example.com', verification: { status: 'verified' } },
        ],
      });
      const verifiedRes = await sessionMod.getAuthenticatedIdentity(
        new Request('http://localhost:3000/api/v1/workspace')
      );
      expect(verifiedRes).not.toBeNull();
      expect(verifiedRes!.user.emailVerified).toBe(true);
      expect(verifiedRes!.provider).toBe('clerk');

      // (b) New Clerk user with unverified email MUST NOT be provisioned
      mockClerkAuth.mockResolvedValue({ userId: 'clerk_new_unverified' });
      mockClerkCurrentUser.mockResolvedValueOnce({
        id: 'clerk_new_unverified',
        primaryEmailAddress: {
          emailAddress: 'unverified-new@example.com',
          verification: { status: 'unverified' },
        },
        emailAddresses: [
          { emailAddress: 'unverified-new@example.com', verification: { status: 'unverified' } },
        ],
      });
      const blockedProvision = await sessionMod.getAuthenticatedIdentity(
        new Request('http://localhost:3000/api/v1/workspace')
      );
      expect(blockedProvision).toBeNull();
      const [shouldNotExist] = await dbHandle.db
        .select()
        .from(schema.user)
        .where(eq(schema.user.email, 'unverified-new@example.com'));
      expect(shouldNotExist).toBeUndefined();

      // (c) Cross-clerkUserId hijack refusal
      await dbHandle.db.insert(schema.user).values({
        id: 'usr_victim',
        clerkUserId: 'clerk_victim',
        email: 'victim@example.com',
        name: 'Victim',
        emailVerified: true,
      });

      mockClerkAuth.mockResolvedValue({ userId: 'clerk_attacker' });
      mockClerkCurrentUser.mockResolvedValueOnce({
        id: 'clerk_attacker',
        primaryEmailAddress: {
          emailAddress: 'victim@example.com',
          verification: { status: 'verified' },
        },
        emailAddresses: [
          { emailAddress: 'victim@example.com', verification: { status: 'verified' } },
        ],
      });

      const hijackAttempt = await sessionMod.getAuthenticatedIdentity(
        new Request('http://localhost:3000/api/v1/workspace')
      );
      expect(hijackAttempt).toBeNull();
      const [victimRow] = await dbHandle.db
        .select()
        .from(schema.user)
        .where(eq(schema.user.id, 'usr_victim'));
      expect(victimRow.clerkUserId).toBe('clerk_victim');
    });

    it('selects Better Auth emailVerified accurately and gates /api/v1/workspace isAdmin on emailVerified && isAdminEmail', async () => {
      dbHandle = await createTestDb();
      delete process.env.CLERK_SECRET_KEY;
      delete process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
      delete process.env.RESEND_API_KEY;
      delete process.env.TURNSTILE_SECRET_KEY;
      process.env.ADMIN_EMAILS = SUPER_ADMIN_EMAIL;

      const auth = getAuth();
      const signInRes = await auth.handler(
        new Request('http://localhost:3000/api/auth/sign-in/magic-link', {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
          body: JSON.stringify({ email: SUPER_ADMIN_EMAIL, callbackURL: '/' }),
        })
      );
      expect(signInRes.status).toBe(200);
      const devLink = getDevMagicLink(SUPER_ADMIN_EMAIL);
      expect(devLink).not.toBeNull();

      const verifyRes = await auth.handler(
        new Request(devLink!.url, { method: 'GET', headers: { origin: 'http://localhost:3000' } })
      );
      const cookieHeader = verifyRes.headers
        .getSetCookie()
        .find((c) => c.includes('fig.session_token='))!
        .split(';')[0];

      // Force emailVerified = false on DB user to verify Better Auth fallback reflects DB flag
      await dbHandle.db
        .update(schema.user)
        .set({ emailVerified: false })
        .where(eq(schema.user.email, SUPER_ADMIN_EMAIL));

      const unverifiedIdentity = await sessionMod.getAuthenticatedIdentity(
        new Request('http://localhost:3000/api/v1/workspace', {
          headers: { cookie: cookieHeader },
        })
      );
      expect(unverifiedIdentity?.provider).toBe('better-auth');
      expect(unverifiedIdentity?.user.emailVerified).toBe(false);

      const unverifiedWsRes = await WORKSPACE_GET(
        new Request('http://localhost:3000/api/v1/workspace', {
          headers: { cookie: cookieHeader },
        })
      );
      expect(unverifiedWsRes.status).toBe(200);
      expect((await unverifiedWsRes.json()).isAdmin).toBe(false);

      // Flip emailVerified = true -> isAdmin becomes true
      await dbHandle.db
        .update(schema.user)
        .set({ emailVerified: true })
        .where(eq(schema.user.email, SUPER_ADMIN_EMAIL));

      const verifiedWsRes = await WORKSPACE_GET(
        new Request('http://localhost:3000/api/v1/workspace', {
          headers: { cookie: cookieHeader },
        })
      );
      expect(verifiedWsRes.status).toBe(200);
      expect((await verifiedWsRes.json()).isAdmin).toBe(true);
    });
  });

  describe('3. app/admin/page.tsx server gate', () => {
    it('calls unauthorized() for unauthenticated requests, forbidden() for non-admin/unverified, and renders AdminConsoleClient for verified Super Admin', async () => {
      process.env.ADMIN_EMAILS = SUPER_ADMIN_EMAIL;

      vi.spyOn(sessionMod, 'getAuthenticatedIdentity').mockResolvedValueOnce(null);
      await expect(AdminPage()).rejects.toBeInstanceOf(NextUnauthorizedSentinel);

      vi.spyOn(sessionMod, 'getAuthenticatedIdentity').mockResolvedValueOnce({
        user: {
          id: 'usr_unv',
          email: SUPER_ADMIN_EMAIL,
          emailVerified: false,
          name: 'Nikhil',
          image: null,
          trialClaimedAt: null,
          activeOrganizationId: null,
        },
        sessionId: null,
        provider: 'clerk',
      });
      await expect(AdminPage()).rejects.toBeInstanceOf(NextForbiddenSentinel);

      vi.spyOn(sessionMod, 'getAuthenticatedIdentity').mockResolvedValueOnce({
        user: {
          id: 'usr_other',
          email: 'support@striipz.com',
          emailVerified: true,
          name: 'Support',
          image: null,
          trialClaimedAt: null,
          activeOrganizationId: null,
        },
        sessionId: null,
        provider: 'clerk',
      });
      await expect(AdminPage()).rejects.toBeInstanceOf(NextForbiddenSentinel);

      vi.spyOn(sessionMod, 'getAuthenticatedIdentity').mockResolvedValueOnce({
        user: {
          id: 'usr_super',
          email: SUPER_ADMIN_EMAIL,
          emailVerified: true,
          name: 'Nikhil',
          image: null,
          trialClaimedAt: null,
          activeOrganizationId: null,
        },
        sessionId: null,
        provider: 'clerk',
      });
      const el = (await AdminPage()) as { props: { adminEmail: string } };
      expect(el.props.adminEmail).toBe(SUPER_ADMIN_EMAIL);
    });
  });

  describe('4. assertSameOrigin & resolveAppOrigin CSRF/Origin protection', () => {
    it('blocks cross-origin Origin & cross-site Sec-Fetch-Site, ignores X-Forwarded-Host, and validates dev localhost hostname', () => {
      // Cross-origin Origin blocked
      expect(() =>
        assertSameOrigin(
          new Request('https://www.freeinvoice.live/api/v1/clients', {
            method: 'POST',
            headers: { origin: 'https://evil.example.com' },
          })
        )
      ).toThrowError(ApiError);

      // Spoofed x-forwarded-host is ignored by both assertSameOrigin and resolveAppOrigin
      const spoofedReq = new Request('https://www.freeinvoice.live/api/billing/checkout', {
        method: 'POST',
        headers: {
          origin: 'https://evil.attacker.com',
          'x-forwarded-host': 'evil.attacker.com',
          'x-forwarded-proto': 'https',
        },
      });
      expect(() => assertSameOrigin(spoofedReq)).toThrowError(ApiError);

      delete process.env.NEXT_PUBLIC_APP_URL;
      delete process.env.BETTER_AUTH_URL;
      delete process.env.VERCEL_URL;
      expect(resolveAppOrigin(spoofedReq)).toBe('https://www.freeinvoice.live');

      process.env.NEXT_PUBLIC_APP_URL = 'https://www.freeinvoice.live/some-path';
      expect(resolveAppOrigin(spoofedReq)).toBe('https://www.freeinvoice.live');

      // Absent Origin + Sec-Fetch-Site: cross-site -> blocked
      expect(() =>
        assertSameOrigin(
          new Request('https://www.freeinvoice.live/api/pdf', {
            method: 'POST',
            headers: { 'sec-fetch-site': 'cross-site' },
          })
        )
      ).toThrowError(ApiError);

      // Absent Origin + Sec-Fetch-Site: same-origin -> allowed
      expect(() =>
        assertSameOrigin(
          new Request('https://www.freeinvoice.live/api/pdf', {
            method: 'POST',
            headers: { 'sec-fetch-site': 'same-origin' },
          })
        )
      ).not.toThrow();

      // Dev localhost hostname parsing (non-production)
      vi.stubEnv('NODE_ENV', 'test');
      expect(() =>
        assertSameOrigin(
          new Request('https://www.freeinvoice.live/api/pdf', {
            method: 'POST',
            headers: { origin: 'http://localhost:3000' },
          })
        )
      ).not.toThrow();
      expect(() =>
        assertSameOrigin(
          new Request('https://www.freeinvoice.live/api/pdf', {
            method: 'POST',
            headers: { origin: 'http://127.0.0.1:5173' },
          })
        )
      ).not.toThrow();
      expect(() =>
        assertSameOrigin(
          new Request('https://www.freeinvoice.live/api/pdf', {
            method: 'POST',
            headers: { origin: 'http://localhost.evil.com' },
          })
        )
      ).toThrowError(ApiError);

      // In production, http://localhost is NOT allowed
      vi.stubEnv('NODE_ENV', 'production');
      expect(() =>
        assertSameOrigin(
          new Request('https://www.freeinvoice.live/api/pdf', {
            method: 'POST',
            headers: { origin: 'http://localhost:3000' },
          })
        )
      ).toThrowError(ApiError);
      vi.unstubAllEnvs();
    });
  });

  describe('5. POST /api/pdf CSRF & Content-Type enforcement', () => {
    it('blocks cross-origin requests with 403 and non-JSON Content-Type with 415', async () => {
      const crossOriginRes = await PDF_POST(
        new Request('https://www.freeinvoice.live/api/pdf', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: 'https://attacker.example',
          },
          body: JSON.stringify(buildSampleRenderPayload()),
        })
      );
      expect(crossOriginRes.status).toBe(403);

      const crossSiteRes = await PDF_POST(
        new Request('https://www.freeinvoice.live/api/pdf', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'sec-fetch-site': 'cross-site',
          },
          body: JSON.stringify(buildSampleRenderPayload()),
        })
      );
      expect(crossSiteRes.status).toBe(403);

      const textPlainRes = await PDF_POST(
        new Request('http://localhost:3000/api/pdf', {
          method: 'POST',
          headers: {
            'content-type': 'text/plain',
            origin: 'http://localhost:3000',
          },
          body: JSON.stringify(buildSampleRenderPayload()),
        })
      );
      expect(textPlainRes.status).toBe(415);
      expect((await textPlainRes.json()).error).toBe('unsupported_media_type');
    });
  });

  describe('6. RBAC on /api/billing/sync and /api/v1/profile/verify-email', () => {
    it('blocks member/viewer roles on POST /api/billing/sync and POST /api/v1/profile/verify-email, and returns 400 if profile is missing', async () => {
      dbHandle = await createTestDb();
      const baseCtx = await seedWorkspace(dbHandle.db, { email: 'owner@example.com' });

      const withRole = (role: OrgRole): OrgContext => ({ ...baseCtx, role });

      for (const disallowedRole of ['member', 'viewer'] as const) {
        vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(withRole(disallowedRole));
        const syncRes = await BILLING_SYNC_POST(
          new Request('http://localhost:3000/api/billing/sync', {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
            body: JSON.stringify({ sessionId: 'cs_test_123456' }),
          })
        );
        expect(syncRes.status).toBe(403);

        vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(withRole(disallowedRole));
        const verifyRes = await VERIFY_EMAIL_POST(
          new Request('http://localhost:3000/api/v1/profile/verify-email', {
            method: 'POST',
            headers: { origin: 'http://localhost:3000' },
          })
        );
        expect(verifyRes.status).toBe(403);
      }

      // Delete default profile -> owner gets 400 validation_error
      await dbHandle.db
        .delete(schema.businessProfiles)
        .where(eq(schema.businessProfiles.organizationId, baseCtx.organization.id));

      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(withRole('owner'));
      const missingProfileRes = await VERIFY_EMAIL_POST(
        new Request('http://localhost:3000/api/v1/profile/verify-email', {
          method: 'POST',
          headers: { origin: 'http://localhost:3000' },
        })
      );
      expect(missingProfileRes.status).toBe(400);
      expect((await missingProfileRes.json()).error).toBe('validation_error');
    });
  });

  describe('7. GET /api/v1/invoices?today=... date clamping', () => {
    it('ignores out-of-range ?today= overrides so future-due invoices are not falsely marked Overdue', async () => {
      dbHandle = await createTestDb();
      const ctx = await seedWorkspace(dbHandle.db, { email: 'inv@example.com' });

      const futureDate = new Date(Date.now() + 15 * 86_400_000).toISOString().slice(0, 10);
      const todayIso = new Date().toISOString().slice(0, 10);

      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ctx);
      const createRes = await INVOICES_POST(
        new Request('http://localhost:3000/api/v1/invoices', {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
          body: JSON.stringify({
            invoiceNumber: 'INV-CLAMP-1',
            date: todayIso,
            dueDate: futureDate,
            status: 'Sent',
            clientName: 'Future Client',
            lineItems: [],
          }),
        })
      );
      expect(createRes.status).toBe(201);

      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(ctx);
      const res = await INVOICES_GET(
        new Request('http://localhost:3000/api/v1/invoices?today=2099-12-31')
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.invoices).toHaveLength(1);
      expect(body.invoices[0].status).toBe('Sent');
    });
  });

  describe('8. URL sanitization, bare-domain website normalization, logoBase64 & sendInvoiceEmail', () => {
    it('rejects dangerous schemes, normalizes bare domains, validates logoBase64, and blocks unsafe URLs in sendInvoiceEmail', async () => {
      for (const bad of [
        'javascript:alert(1)',
        'JAVASCRIPT:alert(1)',
        'data:text/html,<script>alert(1)</script>',
        'vbscript:msgbox(1)',
        'file:///etc/passwd',
      ]) {
        expect(sanitizeSafeUrl(bad, ['https:', 'http:'])).toBeNull();
        expect(sanitizeSafeUrl(bad, ['https:', 'http:', 'upi:'])).toBeNull();

        expect(
          ProfileUpdateSchema.safeParse({ name: 'Acme', website: bad }).success
        ).toBe(false);
        expect(
          ProfileUpdateSchema.safeParse({ name: 'Acme', defaultPaymentLink: bad }).success
        ).toBe(false);
      }

      // Bare domain auto-prepends https:// in ProfileUpdateSchema.website
      const parsedProfile = ProfileUpdateSchema.parse({
        name: 'Acme',
        website: 'acme.com',
      });
      expect(parsedProfile.website).toBe('https://acme.com/');

      // Payment link allows upi://
      expect(
        ProfileUpdateSchema.parse({
          name: 'Acme',
          defaultPaymentLink: 'upi://pay?pa=acme@upi',
        }).defaultPaymentLink
      ).toBe('upi://pay?pa=acme@upi');

      // RenderRequestSchema logoBase64 validation
      expect(
        RenderRequestSchema.safeParse(
          buildSampleRenderPayload({
            profile: { ...DEFAULT_BUSINESS_PROFILE, logoBase64: '' },
          })
        ).success
      ).toBe(true);

      expect(
        RenderRequestSchema.safeParse(
          buildSampleRenderPayload({
            profile: {
              ...DEFAULT_BUSINESS_PROFILE,
              logoBase64: 'data:image/png;base64,iVBORw0KGgo=',
            },
          })
        ).success
      ).toBe(true);

      for (const badLogo of [
        'data:image/svg+xml;base64,PHN2Zy8+',
        'data:text/html;base64,PHNjcmlwdD4=',
        'https://evil.example/logo.png',
      ]) {
        expect(
          RenderRequestSchema.safeParse(
            buildSampleRenderPayload({
              profile: { ...DEFAULT_BUSINESS_PROFILE, logoBase64: badLogo },
            })
          ).success
        ).toBe(false);
      }

      // sendInvoiceEmail rejects javascript: / data: hostedUrl or paymentLink before rendering HTML
      await expect(
        sendInvoiceEmail({
          to: 'client@example.com',
          replyTo: 'owner@example.com',
          businessName: 'Acme',
          invoiceNumber: 'INV-1',
          amountFormatted: '$100.00',
          dueDateFormatted: '2026-12-31',
          hostedUrl: 'javascript:alert(1)',
          pdfFilename: 'Invoice_INV-1.pdf',
          pdfBuffer: Buffer.from('%PDF-1.4'),
        })
      ).rejects.toThrow(/Invalid hosted invoice URL/i);

      await expect(
        sendInvoiceEmail({
          to: 'client@example.com',
          replyTo: 'owner@example.com',
          businessName: 'Acme',
          invoiceNumber: 'INV-1',
          amountFormatted: '$100.00',
          dueDateFormatted: '2026-12-31',
          hostedUrl: 'https://www.freeinvoice.live/i/tok_123',
          paymentLink: 'data:text/html,<script>alert(1)</script>',
          pdfFilename: 'Invoice_INV-1.pdf',
          pdfBuffer: Buffer.from('%PDF-1.4'),
        })
      ).rejects.toThrow(/Invalid payment link URL/i);
    });
  });

  describe('9. enforceRateLimit window enforcement & 429 Retry-After response', () => {
    it('enforces window limits via MemoryRateLimitStore/setRateLimitStoreForTests and throws 429 ApiError', async () => {
      let nowMs = 1_700_000_000_000;
      setRateLimitStoreForTests(new MemoryRateLimitStore(() => nowMs));

      const r1 = await enforceRateLimit({ key: 'sec:test', limit: 2, windowSeconds: 60 });
      const r2 = await enforceRateLimit({ key: 'sec:test', limit: 2, windowSeconds: 60 });
      expect(r1).toMatchObject({ allowed: true, count: 1, remaining: 1 });
      expect(r2).toMatchObject({ allowed: true, count: 2, remaining: 0 });

      let caught: unknown;
      try {
        await enforceRateLimit({ key: 'sec:test', limit: 2, windowSeconds: 60 });
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(ApiError);
      expect(caught).toMatchObject({
        status: 429,
        code: 'quota',
        extra: { retryAfter: 60, limit: 2, windowSeconds: 60 },
      });

      const httpRes = handleApiError(caught);
      expect(httpRes.status).toBe(429);
      expect(httpRes.headers.get('retry-after')).toBe('60');

      // Advance past window -> resets cleanly
      nowMs += 61_000;
      const rAfter = await enforceRateLimit({ key: 'sec:test', limit: 2, windowSeconds: 60 });
      expect(rAfter).toMatchObject({ allowed: true, count: 1, remaining: 1 });
    });
  });
});
