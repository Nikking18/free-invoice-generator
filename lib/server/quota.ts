import { Redis } from '@upstash/redis';
import { getEntitlements } from '../entitlements';
import { nextUtcMidnightIso, secondsUntilUtcMidnight, utcDay } from './ip';

export interface QuotaResult {
  allowed: boolean;
  used: number;
  limit: number;
  remaining: number;
  resetsAt: string;
  /** True when this was a re-download of the same invoice within the grace window (not counted). */
  retry: boolean;
}

export interface QuotaStore {
  /** Atomically check + increment. Returns [allowed (0|1), currentCount, wasRetry (0|1)]. */
  consume(countKey: string, idemKey: string, limit: number, ttlSeconds: number, idemTtlSeconds: number): Promise<[number, number, number]>;
  refund(countKey: string, idemKey: string): Promise<void>;
  peek(countKey: string): Promise<number>;
}

/** Re-downloading the exact same invoice within this window doesn't use up another credit. */
export const RETRY_GRACE_SECONDS = 15 * 60;

/**
 * Single atomic Lua script, so two tabs clicking at the same millisecond can't both slip past the limit.
 * KEYS[1] = daily counter, KEYS[2] = retry-grace key
 * ARGV[1] = limit, ARGV[2] = counter TTL, ARGV[3] = grace TTL
 */
const CONSUME_LUA = `
if redis.call('EXISTS', KEYS[2]) == 1 then
  local cur = tonumber(redis.call('GET', KEYS[1]) or '0')
  return {1, cur, 1}
end
local current = tonumber(redis.call('GET', KEYS[1]) or '0')
if current >= tonumber(ARGV[1]) then
  return {0, current, 0}
end
local nextCount = redis.call('INCR', KEYS[1])
if nextCount == 1 then
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[2]))
end
redis.call('SET', KEYS[2], '1', 'EX', tonumber(ARGV[3]))
return {1, nextCount, 0}
`;

const REFUND_LUA = `
redis.call('DEL', KEYS[2])
local cur = tonumber(redis.call('GET', KEYS[1]) or '0')
if cur > 0 then
  redis.call('DECR', KEYS[1])
end
return 1
`;

class UpstashQuotaStore implements QuotaStore {
  constructor(private redis: Redis) {}

  async consume(countKey: string, idemKey: string, limit: number, ttl: number, idemTtl: number): Promise<[number, number, number]> {
    const res = (await this.redis.eval(CONSUME_LUA, [countKey, idemKey], [String(limit), String(ttl), String(idemTtl)])) as number[];
    return [Number(res[0]), Number(res[1]), Number(res[2])];
  }

  async refund(countKey: string, idemKey: string): Promise<void> {
    await this.redis.eval(REFUND_LUA, [countKey, idemKey], []);
  }

  async peek(countKey: string): Promise<number> {
    const v = await this.redis.get<number | string>(countKey);
    return Number(v ?? 0);
  }
}

/** In-memory fallback for local development (and best-effort if Upstash isn't configured yet). */
export class MemoryQuotaStore implements QuotaStore {
  private counts = new Map<string, { value: number; expiresAt: number }>();
  private idem = new Map<string, number>();

  constructor(private now: () => number = () => Date.now()) {}

  private alive(map: Map<string, number>, key: string): boolean {
    const exp = map.get(key);
    if (exp === undefined) return false;
    if (exp <= this.now()) {
      map.delete(key);
      return false;
    }
    return true;
  }

  private count(key: string): number {
    const entry = this.counts.get(key);
    if (!entry) return 0;
    if (entry.expiresAt <= this.now()) {
      this.counts.delete(key);
      return 0;
    }
    return entry.value;
  }

  async consume(countKey: string, idemKey: string, limit: number, ttl: number, idemTtl: number): Promise<[number, number, number]> {
    const current = this.count(countKey);
    if (this.alive(this.idem, idemKey)) return [1, current, 1];
    if (current >= limit) return [0, current, 0];
    const existing = this.counts.get(countKey);
    const expiresAt = existing && existing.expiresAt > this.now() ? existing.expiresAt : this.now() + ttl * 1000;
    this.counts.set(countKey, { value: current + 1, expiresAt });
    this.idem.set(idemKey, this.now() + idemTtl * 1000);
    return [1, current + 1, 0];
  }

  async refund(countKey: string, idemKey: string): Promise<void> {
    this.idem.delete(idemKey);
    const entry = this.counts.get(countKey);
    if (entry && entry.value > 0) entry.value -= 1;
  }

  async peek(countKey: string): Promise<number> {
    return this.count(countKey);
  }
}

let store: QuotaStore | null = null;
let warnedNoRedis = false;

export function getQuotaStore(): QuotaStore {
  if (store) return store;
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (url && token) {
    store = new UpstashQuotaStore(new Redis({ url, token }));
  } else {
    if (process.env.NODE_ENV === 'production' && !warnedNoRedis) {
      warnedNoRedis = true;
      console.error('[quota] Upstash Redis is not configured; guest limits are per-server-instance only.');
    }
    store = new MemoryQuotaStore();
  }
  return store;
}

/** For tests. */
export function setQuotaStore(s: QuotaStore | null): void {
  store = s;
}

const guestKeys = (ipHash: string, contentHash: string, day: string) => ({
  countKey: `quota:guest:pdf:${day}:${ipHash}`,
  idemKey: `quota:guest:idem:${day}:${ipHash}:${contentHash}`,
});

/** Consume one guest PDF credit for this network (2 per UTC day). */
export async function consumeGuestQuota(ipHash: string, contentHash: string, now: Date = new Date()): Promise<QuotaResult> {
  const limit = getEntitlements('guest').pdfLimit!.count;
  const resetsAt = nextUtcMidnightIso(now);
  const { countKey, idemKey } = guestKeys(ipHash, contentHash, utcDay(now));

  try {
    const [allowed, used, retry] = await getQuotaStore().consume(
      countKey,
      idemKey,
      limit,
      secondsUntilUtcMidnight(now),
      RETRY_GRACE_SECONDS
    );
    return { allowed: allowed === 1, used, limit, remaining: Math.max(0, limit - used), resetsAt, retry: retry === 1 };
  } catch (err) {
    // Fail open: a counter outage must not take the product down. Guest PDFs are always watermarked anyway.
    console.error('[quota] consume failed, allowing request:', err);
    return { allowed: true, used: 0, limit, remaining: limit, resetsAt, retry: false };
  }
}

/** Give a credit back (e.g. PDF rendering failed). */
export async function refundGuestQuota(ipHash: string, contentHash: string, now: Date = new Date()): Promise<void> {
  const { countKey, idemKey } = guestKeys(ipHash, contentHash, utcDay(now));
  try {
    await getQuotaStore().refund(countKey, idemKey);
  } catch (err) {
    console.error('[quota] refund failed:', err);
  }
}

/** Read remaining guest credits without using one (for the UI badge). */
export async function peekGuestQuota(ipHash: string, now: Date = new Date()): Promise<Omit<QuotaResult, 'allowed' | 'retry'>> {
  const limit = getEntitlements('guest').pdfLimit!.count;
  const { countKey } = guestKeys(ipHash, '', utcDay(now));
  let used = 0;
  try {
    used = await getQuotaStore().peek(countKey);
  } catch (err) {
    console.error('[quota] peek failed:', err);
  }
  return { used, limit, remaining: Math.max(0, limit - used), resetsAt: nextUtcMidnightIso(now) };
}
