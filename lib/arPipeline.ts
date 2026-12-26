export interface VelocityMonthBucket {
  monthKey: string;
  label: string;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/**
 * Largest-remainder rounding to 1 decimal place so non-zero percentage shares
 * always sum strictly to 100.0 (never 99.9 or 100.1).
 */
export function computeLargestRemainderPercentages(amounts: number[]): number[] {
  const safe = amounts.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
  const total = safe.reduce((acc, v) => acc + v, 0);
  if (total <= 0) {
    return safe.map(() => 0);
  }

  const scaled = safe.map((v, idx) => {
    const exactTenths = (v / total) * 1000;
    const floored = Math.floor(exactTenths);
    return {
      idx,
      floored,
      remainder: exactTenths - floored,
    };
  });

  const flooredSum = scaled.reduce((acc, item) => acc + item.floored, 0);
  let leftover = 1000 - flooredSum;

  const sorted = [...scaled].sort((a, b) => {
    if (b.remainder !== a.remainder) return b.remainder - a.remainder;
    return a.idx - b.idx;
  });

  for (let i = 0; i < sorted.length && leftover > 0; i++) {
    sorted[i].floored += 1;
    leftover -= 1;
  }

  const result = new Array<number>(safe.length).fill(0);
  for (const item of scaled) {
    result[item.idx] = Number((item.floored / 10).toFixed(1));
  }
  return result;
}

/**
 * Reconciled fee savings against a typical 3.5% invoicing app fee.
 */
export function computeFeeSavings(settledAmount: number, rate = 0.035): number {
  if (!Number.isFinite(settledAmount) || settledAmount <= 0 || !Number.isFinite(rate) || rate <= 0) {
    return 0;
  }
  return Math.round(settledAmount * rate * 100) / 100;
}

/**
 * Trailing N calendar month buckets in UTC (`YYYY-MM` + short label).
 */
export function buildMonthlyVelocityBuckets(now: Date, months = 6): VelocityMonthBucket[] {
  const count = Math.max(1, Math.min(24, Math.floor(months)));
  const buckets: VelocityMonthBucket[] = [];
  const startYear = now.getUTCFullYear();
  const startMonth = now.getUTCMonth();

  for (let offset = count - 1; offset >= 0; offset--) {
    const d = new Date(Date.UTC(startYear, startMonth - offset, 1));
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth();
    buckets.push({
      monthKey: `${y}-${String(m + 1).padStart(2, '0')}`,
      label: MONTH_SHORT[m],
    });
  }

  return buckets;
}
