import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  consumeGuestQuota,
  MemoryQuotaStore,
  peekGuestQuota,
  refundGuestQuota,
  RETRY_GRACE_SECONDS,
  setQuotaStore,
  type QuotaStore,
} from '../server/quota';

describe('guest quota (2 PDFs per network per UTC day)', () => {
  let clock: number;
  const now = () => new Date(clock);

  beforeEach(() => {
    clock = Date.UTC(2026, 11, 17, 10, 0, 0);
    setQuotaStore(new MemoryQuotaStore(() => clock));
  });
  afterEach(() => setQuotaStore(null));

  it('allows 2 different invoices, then blocks the 3rd', async () => {
    const a = await consumeGuestQuota('net-1', 'inv-a', now());
    const b = await consumeGuestQuota('net-1', 'inv-b', now());
    const c = await consumeGuestQuota('net-1', 'inv-c', now());
    expect([a.allowed, b.allowed, c.allowed]).toEqual([true, true, false]);
    expect(b.remaining).toBe(0);
    expect(c.remaining).toBe(0);
    expect(c.resetsAt).toBe('2026-12-18T00:00:00.000Z');
  });

  it('counts per network, not per browser (a second browser on the same network is still blocked)', async () => {
    await consumeGuestQuota('net-1', 'inv-a', now());
    await consumeGuestQuota('net-1', 'inv-b', now());
    expect((await consumeGuestQuota('net-1', 'inv-from-other-browser', now())).allowed).toBe(false);
    expect((await consumeGuestQuota('net-2', 'inv-a', now())).allowed).toBe(true);
  });

  it('does not charge for re-downloading the exact same invoice within 15 minutes', async () => {
    const first = await consumeGuestQuota('net-1', 'inv-a', now());
    clock += 5 * 60 * 1000;
    const again = await consumeGuestQuota('net-1', 'inv-a', now());
    expect(again.allowed).toBe(true);
    expect(again.retry).toBe(true);
    expect(again.used).toBe(first.used);

    clock += RETRY_GRACE_SECONDS * 1000;
    const later = await consumeGuestQuota('net-1', 'inv-a', now());
    expect(later.retry).toBe(false);
    expect(later.used).toBe(2);
  });

  it('refunds a credit when rendering fails', async () => {
    await consumeGuestQuota('net-1', 'inv-a', now());
    await consumeGuestQuota('net-1', 'inv-b', now());
    await refundGuestQuota('net-1', 'inv-b', now());
    expect((await peekGuestQuota('net-1', now())).remaining).toBe(1);
    expect((await consumeGuestQuota('net-1', 'inv-c', now())).allowed).toBe(true);
  });

  it('resets after UTC midnight', async () => {
    await consumeGuestQuota('net-1', 'inv-a', now());
    await consumeGuestQuota('net-1', 'inv-b', now());
    clock = Date.UTC(2026, 11, 18, 0, 0, 1);
    expect((await consumeGuestQuota('net-1', 'inv-c', now())).allowed).toBe(true);
  });

  it('fails open (still watermarked) if the counter service is down', async () => {
    const broken: QuotaStore = {
      consume: async () => {
        throw new Error('redis down');
      },
      refund: async () => {},
      peek: async () => 0,
    };
    setQuotaStore(broken);
    const r = await consumeGuestQuota('net-1', 'inv-a', now());
    expect(r.allowed).toBe(true);
  });
});
