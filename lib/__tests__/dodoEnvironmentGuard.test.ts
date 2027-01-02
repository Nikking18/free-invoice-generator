import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as ADMIN_OVERVIEW_GET } from '../../app/api/admin/overview/route';
import { getDodoEnvironment } from '../billing/plans';
import { SUPER_ADMIN_EMAIL } from '../server/admin';
import { resetRateLimitStoreForTests } from '../server/rateLimit';
import * as sessionMod from '../server/session';
import { createTestDb, type TestDbHandle } from './helpers/testDb';

describe('getDodoEnvironment() production safety guard', () => {
  const envSnapshot = { ...process.env };
  let dbHandle: TestDbHandle | null = null;

  beforeEach(() => {
    resetRateLimitStoreForTests();
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    if (dbHandle) {
      await dbHandle.close();
      dbHandle = null;
    }
    for (const key of Object.keys(process.env)) {
      if (!(key in envSnapshot)) delete process.env[key];
    }
    Object.assign(process.env, envSnapshot);
  });

  it('throws when VERCEL_ENV=production and DODO_PAYMENTS_ENVIRONMENT is test_mode or test', () => {
    process.env.VERCEL_ENV = 'production';
    process.env.DODO_PAYMENTS_ENVIRONMENT = 'test_mode';
    expect(() => getDodoEnvironment()).toThrow(/cannot be test_mode in production/);

    process.env.DODO_PAYMENTS_ENVIRONMENT = 'test';
    expect(() => getDodoEnvironment()).toThrow(/cannot be test_mode in production/);
  });

  it('returns live_mode when VERCEL_ENV=production and env is unset or live_mode', () => {
    process.env.VERCEL_ENV = 'production';
    delete process.env.DODO_PAYMENTS_ENVIRONMENT;
    expect(getDodoEnvironment()).toBe('live_mode');

    process.env.DODO_PAYMENTS_ENVIRONMENT = 'live_mode';
    expect(getDodoEnvironment()).toBe('live_mode');
  });

  it('returns test_mode on preview with test_mode', () => {
    process.env.VERCEL_ENV = 'preview';
    process.env.DODO_PAYMENTS_ENVIRONMENT = 'test_mode';
    expect(getDodoEnvironment()).toBe('test_mode');
  });

  it('returns test_mode when VERCEL_ENV is unset, NODE_ENV=test, and DODO_PAYMENTS_ENVIRONMENT=test_mode', () => {
    delete process.env.VERCEL_ENV;
    vi.stubEnv('NODE_ENV', 'test');
    process.env.DODO_PAYMENTS_ENVIRONMENT = 'test_mode';
    expect(getDodoEnvironment()).toBe('test_mode');
  });

  it('keeps GET /api/admin/overview returning 200 with mode "misconfigured" on prod+test_mode', async () => {
    dbHandle = await createTestDb();
    process.env.ADMIN_EMAILS = SUPER_ADMIN_EMAIL;
    process.env.VERCEL_ENV = 'production';
    process.env.IP_HASH_PEPPER = 'test-pepper-at-least-16-chars-long';
    process.env.DODO_PAYMENTS_API_KEY = 'dodo_live_mock_key';
    process.env.DODO_PAYMENTS_ENVIRONMENT = 'test_mode';

    vi.spyOn(sessionMod, 'getAuthenticatedIdentity').mockResolvedValue({
      user: {
        id: 'usr_super_admin_dodo_guard',
        email: SUPER_ADMIN_EMAIL,
        emailVerified: true,
        name: 'Founder',
        image: null,
        trialClaimedAt: null,
        activeOrganizationId: null,
      },
      sessionId: null,
      provider: 'clerk',
    });

    const res = await ADMIN_OVERVIEW_GET(new Request('http://localhost:3000/api/admin/overview'));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      systemHealth: { billing: { mode: string } };
    };
    expect(body.systemHealth.billing.mode).toBe('misconfigured');
  });
});
