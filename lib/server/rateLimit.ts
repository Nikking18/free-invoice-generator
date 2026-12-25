import { Redis } from '@upstash/redis';
import { ApiError } from './http';
import { clientIp, dailyIpHash } from './ip';

export interface RateLimitStore {
  increment(
    key: string,
    windowSeconds: number
  ): Promise<{ count: number; retryAfterSeconds: number }>;
}

const FIXED_WINDOW_LUA = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
  return {current, tonumber(ARGV[1])}
end
local ttl = redis.call('TTL', KEYS[1])
if ttl < 0 then
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
  ttl = tonumber(ARGV[1])
end
return {current, ttl}
`;

class UpstashRateLimitStore implements RateLimitStore {
  constructor(private redis: Redis) {}

  async increment(
    key: string,
    windowSeconds: number
  ): Promise<{ count: number; retryAfterSeconds: number }> {
    const res = (await this.redis.eval(
      FIXED_WINDOW_LUA,
      [key],
      [String(windowSeconds)]
    )) as number[];
    return {
      count: Number(res[0] ?? 1),
      retryAfterSeconds: Math.max(1, Number(res[1] ?? windowSeconds)),
    };
  }
}

export class MemoryRateLimitStore implements RateLimitStore {
  private buckets = new Map<string, { count: number; expiresAt: number }>();

  constructor(private now: () => number = () => Date.now()) {}

  private pruneIfLarge(nowMs: number) {
    if (this.buckets.size < 5_000) return;
    for (const [k, v] of this.buckets) {
      if (v.expiresAt <= nowMs) {
        this.buckets.delete(k);
      }
    }
  }

  async increment(
    key: string,
    windowSeconds: number
  ): Promise<{ count: number; retryAfterSeconds: number }> {
    const nowMs = this.now();
    this.pruneIfLarge(nowMs);

    const existing = this.buckets.get(key);
    if (!existing || existing.expiresAt <= nowMs) {
      const expiresAt = nowMs + windowSeconds * 1000;
      this.buckets.set(key, { count: 1, expiresAt });
      return { count: 1, retryAfterSeconds: windowSeconds };
    }

    existing.count += 1;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((existing.expiresAt - nowMs) / 1000)
    );
    return { count: existing.count, retryAfterSeconds };
  }

  clear() {
    this.buckets.clear();
  }
}

let store: RateLimitStore | null = null;
let warnedNoRedis = false;
const fallbackMemoryStore = new MemoryRateLimitStore();

export function getRateLimitStore(): RateLimitStore {
  if (store) return store;
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (url && token) {
    store = new UpstashRateLimitStore(new Redis({ url, token }));
  } else {
    if (process.env.NODE_ENV === 'production' && !warnedNoRedis) {
      warnedNoRedis = true;
      console.error('[rateLimit] Upstash Redis is not configured; using per-instance memory store.');
    }
    store = new MemoryRateLimitStore();
  }
  return store;
}

export function setRateLimitStoreForTests(s: RateLimitStore | null): void {
  store = s;
}

export function resetRateLimitStoreForTests(): void {
  fallbackMemoryStore.clear();
  if (store instanceof MemoryRateLimitStore) {
    store.clear();
  } else {
    store = new MemoryRateLimitStore();
  }
}

export function ipRateLimitIdentifier(req: Request): string {
  return dailyIpHash(clientIp(req.headers));
}

export interface RateLimitCheckResult {
  allowed: boolean;
  count: number;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

export async function enforceRateLimit(opts: {
  key: string;
  limit: number;
  windowSeconds: number;
  req?: Request;
}): Promise<RateLimitCheckResult> {
  const { key, limit, windowSeconds } = opts;
  const namespacedKey = `rl:${key}`;

  let count = 0;
  let retryAfterSeconds = windowSeconds;
  try {
    const res = await getRateLimitStore().increment(namespacedKey, windowSeconds);
    count = res.count;
    retryAfterSeconds = res.retryAfterSeconds;
  } catch (err) {
    console.error('[rateLimit] store error, falling back to memory store:', err);
    const res = await fallbackMemoryStore.increment(namespacedKey, windowSeconds);
    count = res.count;
    retryAfterSeconds = res.retryAfterSeconds;
  }

  if (count > limit) {
    throw new ApiError(
      429,
      'quota',
      'Too many requests. Please wait a moment and try again.',
      {
        retryAfter: retryAfterSeconds,
        limit,
        windowSeconds,
      }
    );
  }

  return {
    allowed: true,
    count,
    limit,
    remaining: Math.max(0, limit - count),
    retryAfterSeconds,
  };
}

/**
 * Atomically claims a single-use key within `windowSeconds` (returns true only on the first call).
 * Used for webhook replay deduplication (e.g. Svix svix-id) and view-tracking write cooldowns.
 * Falls back to an in-memory single-instance store if the backing store errors so legitimate
 * traffic is never dropped while still deduplicating within the instance.
 */
export async function claimOnce(key: string, windowSeconds: number): Promise<boolean> {
  try {
    const res = await getRateLimitStore().increment(`once:${key}`, windowSeconds);
    return res.count === 1;
  } catch (err) {
    console.error('[rateLimit] claimOnce error, falling back to memory store:', err);
    const res = await fallbackMemoryStore.increment(`once:${key}`, windowSeconds);
    return res.count === 1;
  }
}
