import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  consumeFreeMonthlyQuota,
  peekFreeMonthlyUsed,
  refundFreeMonthlyQuota,
} from '../server/monthlyQuota';
import { MemoryQuotaStore, setQuotaStore } from '../server/quota';
import { createTestDb, seedWorkspace, type TestDbHandle } from './helpers/testDb';

describe('monthlyQuota (Free 10 PDFs/month in Postgres)', () => {
  let handle: TestDbHandle;

  beforeEach(async () => {
    handle = await createTestDb();
    setQuotaStore(new MemoryQuotaStore());
  });

  afterEach(async () => {
    setQuotaStore(null);
    await handle.close();
  });

  it('allows 10 distinct PDFs and denies the 11th', async () => {
    const ws = await seedWorkspace(handle.db, { plan: 'free' });
    const now = new Date('2026-08-15T10:00:00.000Z');

    for (let i = 1; i <= 10; i++) {
      const res = await consumeFreeMonthlyQuota(ws.organization.id, `hash-${i}`, now);
      expect(res.allowed).toBe(true);
      expect(res.used).toBe(i);
      expect(res.remaining).toBe(10 - i);
      expect(res.retry).toBe(false);
    }

    const eleventh = await consumeFreeMonthlyQuota(ws.organization.id, 'hash-11', now);
    expect(eleventh.allowed).toBe(false);
    expect(eleventh.used).toBe(10);
    expect(eleventh.remaining).toBe(0);
    expect(eleventh.resetsAt).toBe('2026-09-01T00:00:00.000Z');
  });

  it('serializes 15 concurrent exports so exactly 10 succeed and 5 are denied', async () => {
    const ws = await seedWorkspace(handle.db, { plan: 'free' });
    const now = new Date('2026-08-20T12:00:00.000Z');

    const results = await Promise.all(
      Array.from({ length: 15 }, (_, idx) =>
        consumeFreeMonthlyQuota(ws.organization.id, `parallel-${idx}`, now)
      )
    );

    const allowedCount = results.filter((r) => r.allowed).length;
    const deniedCount = results.filter((r) => !r.allowed).length;
    expect(allowedCount).toBe(10);
    expect(deniedCount).toBe(5);
    expect(await peekFreeMonthlyUsed(ws.organization.id, now)).toBe(10);
  });

  it('honors 15-minute retry grace for the exact same invoice hash without double-counting', async () => {
    const ws = await seedWorkspace(handle.db, { plan: 'free' });
    const now = new Date('2026-08-20T12:00:00.000Z');

    const first = await consumeFreeMonthlyQuota(ws.organization.id, 'same-doc', now);
    expect(first.allowed).toBe(true);
    expect(first.used).toBe(1);
    expect(first.retry).toBe(false);

    const retry = await consumeFreeMonthlyQuota(ws.organization.id, 'same-doc', now);
    expect(retry.allowed).toBe(true);
    expect(retry.used).toBe(1);
    expect(retry.remaining).toBe(9);
    expect(retry.retry).toBe(true);
  });

  it('refunds failed renders and clamps counter cleanly at 0', async () => {
    const ws = await seedWorkspace(handle.db, { plan: 'free' });
    const now = new Date('2026-08-20T12:00:00.000Z');

    await consumeFreeMonthlyQuota(ws.organization.id, 'doc-fail', now);
    expect(await peekFreeMonthlyUsed(ws.organization.id, now)).toBe(1);

    await refundFreeMonthlyQuota(ws.organization.id, 'doc-fail', now);
    expect(await peekFreeMonthlyUsed(ws.organization.id, now)).toBe(0);

    // Extra refund stays clamped at 0
    await refundFreeMonthlyQuota(ws.organization.id, 'doc-fail', now);
    expect(await peekFreeMonthlyUsed(ws.organization.id, now)).toBe(0);
  });

  it('resets quota automatically across UTC month rollover', async () => {
    const ws = await seedWorkspace(handle.db, { plan: 'free' });
    const decEnd = new Date('2026-12-31T23:59:00.000Z');
    const janStart = new Date('2027-01-01T00:00:00.000Z');

    for (let i = 1; i <= 10; i++) {
      await consumeFreeMonthlyQuota(ws.organization.id, `dec-${i}`, decEnd);
    }
    const decBlocked = await consumeFreeMonthlyQuota(ws.organization.id, 'dec-11', decEnd);
    expect(decBlocked.allowed).toBe(false);

    expect(await peekFreeMonthlyUsed(ws.organization.id, janStart)).toBe(0);
    const janFirst = await consumeFreeMonthlyQuota(ws.organization.id, 'jan-1', janStart);
    expect(janFirst.allowed).toBe(true);
    expect(janFirst.used).toBe(1);
    expect(janFirst.remaining).toBe(9);
    expect(janFirst.resetsAt).toBe('2027-02-01T00:00:00.000Z');
  });
});
