import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as HEALTH_GET } from '../../app/api/health/route';
import * as dbMod from '../server/db';
import { resetRateLimitStoreForTests } from '../server/rateLimit';
import { createTestDb, type TestDbHandle } from './helpers/testDb';

describe('GET /api/health', () => {
  let handle: TestDbHandle | null = null;

  beforeEach(() => {
    resetRateLimitStoreForTests();
  });

  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    if (handle) {
      await handle.close();
      handle = null;
    }
  });

  it('returns 200 { ok: true, db: "ok" } with no-store when the DB answers', async () => {
    handle = await createTestDb();
    const res = await HEALTH_GET(new Request('http://localhost:3000/api/health'));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ ok: true, db: 'ok' });
  });

  it('returns 503 { ok: false, db: "error" } without leaking error details', async () => {
    vi.spyOn(dbMod, 'ensureDbReady').mockRejectedValueOnce(new Error('connect ECONNREFUSED secret-host:5432'));
    const res = await HEALTH_GET(new Request('http://localhost:3000/api/health'));
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ ok: false, db: 'error' });
    expect(text).not.toContain('secret-host');
  });

  it('times out hung DB probes with 503 and rate-limits excessive requests with 429', async () => {
    vi.useFakeTimers();
    vi.spyOn(dbMod, 'ensureDbReady').mockReturnValueOnce(new Promise(() => {}));
    const pending = HEALTH_GET(new Request('http://localhost:3000/api/health'));
    await vi.advanceTimersByTimeAsync(3_100);
    const timedOut = await pending;
    expect(timedOut.status).toBe(503);
    expect(await timedOut.json()).toEqual({ ok: false, db: 'error' });
    vi.useRealTimers();

    handle = await createTestDb();
    let lastStatus = 200;
    for (let i = 0; i < 61; i++) {
      const res = await HEALTH_GET(
        new Request('http://localhost:3000/api/health', {
          headers: { 'x-forwarded-for': '198.51.100.42' },
        })
      );
      lastStatus = res.status;
    }
    expect(lastStatus).toBe(429);
  });
});
