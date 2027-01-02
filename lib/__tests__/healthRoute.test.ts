import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET as HEALTH_GET } from '../../app/api/health/route';
import * as dbMod from '../server/db';
import { createTestDb, type TestDbHandle } from './helpers/testDb';

describe('GET /api/health', () => {
  let handle: TestDbHandle | null = null;

  afterEach(async () => {
    vi.restoreAllMocks();
    if (handle) {
      await handle.close();
      handle = null;
    }
  });

  it('returns 200 { ok: true, db: "ok" } with no-store when the DB answers', async () => {
    handle = await createTestDb();
    const res = await HEALTH_GET();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ ok: true, db: 'ok' });
  });

  it('returns 503 { ok: false, db: "error" } without leaking error details', async () => {
    vi.spyOn(dbMod, 'ensureDbReady').mockRejectedValueOnce(new Error('connect ECONNREFUSED secret-host:5432'));
    const res = await HEALTH_GET();
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ ok: false, db: 'error' });
    expect(text).not.toContain('secret-host');
  });
});
