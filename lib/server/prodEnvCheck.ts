export interface AutopilotEnvReadiness {
  llmConfigured: boolean;
  qstashConfigured: boolean;
  killSwitchesActive: string[];
}

export interface ProductionEnvReadiness {
  ready: boolean;
  missing: string[];
  warnings: string[];
  autopilot: AutopilotEnvReadiness;
}

const REQUIRED_SINGLE_KEYS = [
  'DATABASE_URL',
  'CLERK_SECRET_KEY',
  'NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY',
  'DODO_PAYMENTS_API_KEY',
  'DODO_PAYMENTS_WEBHOOK_KEY',
  'DODO_PRODUCT_PRO_MONTHLY',
  'DODO_PRODUCT_PRO_YEARLY',
  'DODO_PRODUCT_BUSINESS_BASE_MONTHLY',
  'DODO_PRODUCT_BUSINESS_BASE_YEARLY',
  'DODO_ADDON_BUSINESS_SEAT_MONTHLY',
  'DODO_ADDON_BUSINESS_SEAT_YEARLY',
  'RESEND_API_KEY',
  'RESEND_WEBHOOK_SECRET',
  'CRON_SECRET',
  'IP_HASH_PEPPER',
  'BETTER_AUTH_SECRET',
  'ADMIN_EMAILS',
  'NEXT_PUBLIC_TURNSTILE_SITE_KEY',
  'TURNSTILE_SECRET_KEY',
] as const;

const AUTOPILOT_KILL_SWITCHES = [
  'AUTOPILOT_GLOBAL_KILL',
  'AUTOPILOT_DISABLE_LLM',
  'AUTOPILOT_DISABLE_INBOUND',
] as const;

function hasValue(env: NodeJS.ProcessEnv, key: string): boolean {
  const val = env[key];
  return typeof val === 'string' && val.trim().length > 0;
}

/**
 * Pure presence-only production readiness check.
 * NEVER returns secret values or snippets — only variable names and booleans.
 */
export function evaluateProductionEnvReadiness(
  env: NodeJS.ProcessEnv = process.env
): ProductionEnvReadiness {
  const missing: string[] = [];
  const warnings: string[] = [];

  for (const key of REQUIRED_SINGLE_KEYS) {
    if (!hasValue(env, key)) {
      missing.push(key);
    }
  }

  if (!hasValue(env, 'UPSTASH_REDIS_REST_URL') && !hasValue(env, 'KV_REST_API_URL')) {
    missing.push('UPSTASH_REDIS_REST_URL || KV_REST_API_URL');
  }

  if (!hasValue(env, 'UPSTASH_REDIS_REST_TOKEN') && !hasValue(env, 'KV_REST_API_TOKEN')) {
    missing.push('UPSTASH_REDIS_REST_TOKEN || KV_REST_API_TOKEN');
  }

  if (
    !hasValue(env, 'INBOUND_ROUTING_SECRET') &&
    !hasValue(env, 'RESEND_WEBHOOK_SECRET') &&
    !hasValue(env, 'BETTER_AUTH_SECRET') &&
    !hasValue(env, 'IP_HASH_PEPPER')
  ) {
    missing.push('INBOUND_ROUTING_SECRET || RESEND_WEBHOOK_SECRET');
  }

  if (!hasValue(env, 'BLOB_READ_WRITE_TOKEN') && !hasValue(env, 'R2_BUCKET_NAME')) {
    missing.push('BLOB_READ_WRITE_TOKEN || R2_BUCKET_NAME');
  }

  const isVercelProd = env.VERCEL_ENV?.trim().toLowerCase() === 'production';
  const dodoEnv = env.DODO_PAYMENTS_ENVIRONMENT?.trim().toLowerCase();
  if (isVercelProd && (dodoEnv === 'test_mode' || dodoEnv === 'test')) {
    warnings.push('DODO_PAYMENTS_ENVIRONMENT is set to test_mode while VERCEL_ENV=production.');
  }

  if (!hasValue(env, 'TURNSTILE_HOSTNAMES')) {
    warnings.push('TURNSTILE_HOSTNAMES is unset.');
  }

  const killSwitchesActive = AUTOPILOT_KILL_SWITCHES.filter(
    (key) => env[key] === 'true'
  );

  const autopilot: AutopilotEnvReadiness = {
    llmConfigured:
      hasValue(env, 'CLOUDFLARE_ACCOUNT_ID') && hasValue(env, 'CLOUDFLARE_API_TOKEN'),
    qstashConfigured:
      hasValue(env, 'QSTASH_TOKEN') &&
      hasValue(env, 'QSTASH_CURRENT_SIGNING_KEY') &&
      hasValue(env, 'QSTASH_NEXT_SIGNING_KEY'),
    killSwitchesActive: [...killSwitchesActive],
  };

  return {
    ready: missing.length === 0,
    missing,
    warnings,
    autopilot,
  };
}
