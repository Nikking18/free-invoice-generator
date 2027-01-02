import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as ADMIN_OVERVIEW_GET } from '../../app/api/admin/overview/route';
import { SUPER_ADMIN_EMAIL } from '../server/admin';
import { evaluateProductionEnvReadiness } from '../server/prodEnvCheck';
import { resetRateLimitStoreForTests } from '../server/rateLimit';
import * as sessionMod from '../server/session';
import { createTestDb, type TestDbHandle } from './helpers/testDb';

function buildCompleteProdEnv(): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'production',
    VERCEL_ENV: 'production',
    DATABASE_URL: 'postgres://placeholder-value-never-returned',
    CLERK_SECRET_KEY: 'sk_live_secret_value_never_returned',
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: 'pk_live_public_value',
    DODO_PAYMENTS_API_KEY: 'dodo_live_secret_value_never_returned',
    DODO_PAYMENTS_WEBHOOK_KEY: 'dodo_whsec_never_returned',
    DODO_PAYMENTS_ENVIRONMENT: 'live_mode',
    DODO_PRODUCT_PRO_MONTHLY: 'pdt_pro_mo',
    DODO_PRODUCT_PRO_YEARLY: 'pdt_pro_yr',
    DODO_PRODUCT_BUSINESS_BASE_MONTHLY: 'pdt_biz_mo',
    DODO_PRODUCT_BUSINESS_BASE_YEARLY: 'pdt_biz_yr',
    DODO_ADDON_BUSINESS_SEAT_MONTHLY: 'add_seat_mo',
    DODO_ADDON_BUSINESS_SEAT_YEARLY: 'add_seat_yr',
    RESEND_API_KEY: 're_secret_value_never_returned',
    RESEND_WEBHOOK_SECRET: 'whsec_resend_never_returned',
    CRON_SECRET: 'cron_secret_never_returned',
    IP_HASH_PEPPER: 'pepper_secret_never_returned',
    BETTER_AUTH_SECRET: 'better_auth_secret_never_returned',
    ADMIN_EMAILS: 'founder@egretbill.com',
    UPSTASH_REDIS_REST_URL: 'https://redis.example.com',
    UPSTASH_REDIS_REST_TOKEN: 'redis_token_never_returned',
    BLOB_READ_WRITE_TOKEN: 'blob_secret_never_returned',
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: '0x_site_key',
    TURNSTILE_SECRET_KEY: '0x_secret_never_returned',
    TURNSTILE_HOSTNAMES: 'www.egretbill.com,egretbill.com',
    CLOUDFLARE_ACCOUNT_ID: 'cf_acct_never_returned',
    CLOUDFLARE_API_TOKEN: 'cf_tok_never_returned',
    QSTASH_TOKEN: 'qstash_tok_never_returned',
    QSTASH_CURRENT_SIGNING_KEY: 'qstash_cur_never_returned',
    QSTASH_NEXT_SIGNING_KEY: 'qstash_next_never_returned',
  };
}

describe('evaluateProductionEnvReadiness()', () => {
  const envSnapshot = { ...process.env };
  let dbHandle: TestDbHandle | null = null;

  beforeEach(() => {
    resetRateLimitStoreForTests();
  });

  afterEach(async () => {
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

  it('returns ready: true with no missing keys or warnings on a complete production env', () => {
    const result = evaluateProductionEnvReadiness(buildCompleteProdEnv());
    expect(result).toEqual({
      ready: true,
      missing: [],
      warnings: [],
      autopilot: {
        llmConfigured: true,
        qstashConfigured: true,
        killSwitchesActive: [],
      },
    });
  });

  it('reports missing key names without leaking any secret values and flags prod test_mode/hostnames warnings', () => {
    const env = buildCompleteProdEnv();
    delete env.RESEND_WEBHOOK_SECRET;
    env.DODO_PAYMENTS_ENVIRONMENT = 'test_mode';
    env.TURNSTILE_HOSTNAMES = '   ';
    env.UPSTASH_REDIS_REST_URL = '';
    env.KV_REST_API_URL = 'https://kv.example.com';

    const result = evaluateProductionEnvReadiness(env);
    expect(result.ready).toBe(false);
    expect(result.missing).toEqual(['RESEND_WEBHOOK_SECRET']);
    expect(result.warnings).toEqual([
      'DODO_PAYMENTS_ENVIRONMENT is set to test_mode while VERCEL_ENV=production.',
      'TURNSTILE_HOSTNAMES is unset.',
    ]);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('never_returned');
    expect(serialized).not.toContain('kv.example.com');
  });

  it('surfaces active Autopilot kill switches and partial AI/QStash config', () => {
    const env = buildCompleteProdEnv();
    delete env.CLOUDFLARE_API_TOKEN;
    delete env.QSTASH_NEXT_SIGNING_KEY;
    env.AUTOPILOT_GLOBAL_KILL = 'true';
    env.AUTOPILOT_DISABLE_LLM = 'true';
    env.AUTOPILOT_DISABLE_INBOUND = 'false';

    const result = evaluateProductionEnvReadiness(env);
    expect(result.autopilot).toEqual({
      llmConfigured: false,
      qstashConfigured: false,
      killSwitchesActive: ['AUTOPILOT_GLOBAL_KILL', 'AUTOPILOT_DISABLE_LLM'],
    });
  });

  it('wires systemHealth.autopilot and systemHealth.productionReadiness into GET /api/admin/overview', async () => {
    dbHandle = await createTestDb();
    process.env.ADMIN_EMAILS = SUPER_ADMIN_EMAIL;
    process.env.AUTOPILOT_DISABLE_INBOUND = 'true';
    delete process.env.DODO_PAYMENTS_WEBHOOK_KEY;

    vi.spyOn(sessionMod, 'getAuthenticatedIdentity').mockResolvedValue({
      user: {
        id: 'usr_super_admin_env_check',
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
      systemHealth: {
        autopilot: {
          llmConfigured: boolean;
          qstashConfigured: boolean;
          killSwitchesActive: string[];
        };
        productionReadiness: {
          ready: boolean;
          missing: string[];
          warnings: string[];
        };
      };
    };
    expect(body.systemHealth.autopilot.killSwitchesActive).toContain('AUTOPILOT_DISABLE_INBOUND');
    expect(body.systemHealth.productionReadiness.ready).toBe(false);
    expect(body.systemHealth.productionReadiness.missing).toContain('DODO_PAYMENTS_WEBHOOK_KEY');
  });

  it('requires a Redis token and at least one inbound routing HMAC secret without leaking values', () => {
    const noRedisToken = buildCompleteProdEnv();
    delete noRedisToken.UPSTASH_REDIS_REST_TOKEN;
    delete noRedisToken.KV_REST_API_TOKEN;
    const res1 = evaluateProductionEnvReadiness(noRedisToken);
    expect(res1.ready).toBe(false);
    expect(res1.missing).toContain('UPSTASH_REDIS_REST_TOKEN || KV_REST_API_TOKEN');
    expect(JSON.stringify(res1)).not.toContain('never_returned');

    const noInboundSecret = buildCompleteProdEnv();
    delete noInboundSecret.INBOUND_ROUTING_SECRET;
    delete noInboundSecret.RESEND_WEBHOOK_SECRET;
    delete noInboundSecret.BETTER_AUTH_SECRET;
    delete noInboundSecret.IP_HASH_PEPPER;
    const res2 = evaluateProductionEnvReadiness(noInboundSecret);
    expect(res2.ready).toBe(false);
    expect(res2.missing).toContain('INBOUND_ROUTING_SECRET || RESEND_WEBHOOK_SECRET');
    expect(JSON.stringify(res2)).not.toContain('never_returned');
  });
});
