import { afterEach, describe, expect, it } from 'vitest';
import { clientIp, dailyIpHash, normalizeIp, secondsUntilUtcMidnight, utcDay } from '../server/ip';

describe('normalizeIp', () => {
  it('keeps IPv4 addresses as-is', () => {
    expect(normalizeIp('203.0.113.7')).toBe('203.0.113.7');
  });

  it('collapses IPv6 to its /64 network (privacy extensions rotate the last 64 bits)', () => {
    const a = normalizeIp('2001:db8:85a3:1:aaaa:bbbb:cccc:dddd');
    const b = normalizeIp('2001:0db8:85a3:0001:1111:2222:3333:4444');
    expect(a).toBe('2001:0db8:85a3:0001::/64');
    expect(b).toBe(a);
  });

  it('expands compressed IPv6', () => {
    expect(normalizeIp('2001:db8::1')).toBe('2001:0db8:0000:0000::/64');
    expect(normalizeIp('[2001:db8::1]')).toBe('2001:0db8:0000:0000::/64');
  });

  it('converts IPv4-mapped IPv6 to plain IPv4', () => {
    expect(normalizeIp('::ffff:198.51.100.23')).toBe('198.51.100.23');
  });
});

describe('clientIp', () => {
  it('prefers the Vercel edge header over spoofable ones', () => {
    const h = new Headers({ 'x-vercel-forwarded-for': '198.51.100.9', 'x-forwarded-for': '1.2.3.4' });
    expect(clientIp(h)).toBe('198.51.100.9');
  });
  it('takes the first address from a forwarded chain', () => {
    expect(clientIp(new Headers({ 'x-forwarded-for': '198.51.100.9, 10.0.0.1' }))).toBe('198.51.100.9');
  });
  it('has a safe default', () => {
    expect(clientIp(new Headers())).toBe('0.0.0.0');
  });
});

describe('dailyIpHash', () => {
  const original = process.env.IP_HASH_PEPPER;
  afterEach(() => {
    process.env.IP_HASH_PEPPER = original;
  });

  it('is stable within a day and never contains the raw IP', () => {
    process.env.IP_HASH_PEPPER = 'test-pepper-0123456789abcdef';
    const h1 = dailyIpHash('203.0.113.7', '2026-12-17');
    const h2 = dailyIpHash('203.0.113.7', '2026-12-17');
    expect(h1).toBe(h2);
    expect(h1).toHaveLength(32);
    expect(h1).not.toContain('203');
  });

  it('rotates daily, so hashes from different days cannot be linked', () => {
    process.env.IP_HASH_PEPPER = 'test-pepper-0123456789abcdef';
    expect(dailyIpHash('203.0.113.7', '2026-12-17')).not.toBe(dailyIpHash('203.0.113.7', '2026-12-18'));
  });

  it('differs per network', () => {
    process.env.IP_HASH_PEPPER = 'test-pepper-0123456789abcdef';
    expect(dailyIpHash('203.0.113.7', '2026-12-17')).not.toBe(dailyIpHash('203.0.113.8', '2026-12-17'));
  });
});

describe('UTC day helpers', () => {
  it('computes the day and the seconds until reset', () => {
    const now = new Date(Date.UTC(2026, 11, 17, 23, 59, 0));
    expect(utcDay(now)).toBe('2026-12-17');
    expect(secondsUntilUtcMidnight(now)).toBe(60);
  });
});
