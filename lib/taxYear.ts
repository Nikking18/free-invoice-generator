export type TaxYearRegime = 'calendar' | 'uk' | 'au' | 'nz';

export interface TaxYearRegimeDefinition {
  id: TaxYearRegime;
  label: string;
  shortLabel: string;
  regions: string;
  startMonth: number;
  startDay: number;
  endMonth: number;
  endDay: number;
}

export interface TaxYearBounds {
  year: number;
  regime: TaxYearRegime;
  startDate: string;
  endDate: string;
  label: string;
}

export const TAX_YEAR_REGIMES: readonly TaxYearRegimeDefinition[] = [
  {
    id: 'calendar',
    label: 'Calendar Year (Jan 1 – Dec 31)',
    shortLabel: 'Jan 1 – Dec 31',
    regions: 'US, CA, DE, EU',
    startMonth: 1,
    startDay: 1,
    endMonth: 12,
    endDay: 31,
  },
  {
    id: 'uk',
    label: 'UK Tax Year (Apr 6 – Apr 5)',
    shortLabel: 'Apr 6 – Apr 5',
    regions: 'UK',
    startMonth: 4,
    startDay: 6,
    endMonth: 4,
    endDay: 5,
  },
  {
    id: 'au',
    label: 'Australian Financial Year (Jul 1 – Jun 30)',
    shortLabel: 'Jul 1 – Jun 30',
    regions: 'AU',
    startMonth: 7,
    startDay: 1,
    endMonth: 6,
    endDay: 30,
  },
  {
    id: 'nz',
    label: 'New Zealand Tax Year (Apr 1 – Mar 31)',
    shortLabel: 'Apr 1 – Mar 31',
    regions: 'NZ',
    startMonth: 4,
    startDay: 1,
    endMonth: 3,
    endDay: 31,
  },
] as const;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatIsoDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;
}

function extractValidIsoDate(isoDate: string): string | null {
  if (typeof isoDate !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/.exec(isoDate.trim());
  if (!match) return null;

  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (
    probe.getUTCFullYear() !== y ||
    probe.getUTCMonth() !== m - 1 ||
    probe.getUTCDate() !== d
  ) {
    return null;
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}

/**
 * Returns inclusive ISO date bounds (`YYYY-MM-DD`) for the tax year starting in `year`.
 * - `calendar`: `year-01-01` .. `year-12-31` (US, CA, DE, EU)
 * - `uk`: `year-04-06` .. `(year + 1)-04-05`
 * - `au`: `year-07-01` .. `(year + 1)-06-30`
 * - `nz`: `year-04-01` .. `(year + 1)-03-31`
 */
export function getTaxYearBounds(year: number, regime: TaxYearRegime): TaxYearBounds {
  const safeYear = Math.trunc(year);
  if (!Number.isFinite(safeYear) || safeYear < 1900 || safeYear > 9998) {
    throw new RangeError(`Invalid tax year: ${year}`);
  }

  const nextYear = safeYear + 1;
  const nextYearShort = String(nextYear % 100).padStart(2, '0');

  if (regime === 'uk') {
    return {
      year: safeYear,
      regime,
      startDate: formatIsoDate(safeYear, 4, 6),
      endDate: formatIsoDate(nextYear, 4, 5),
      label: `${safeYear}/${nextYearShort}`,
    };
  }

  if (regime === 'au') {
    return {
      year: safeYear,
      regime,
      startDate: formatIsoDate(safeYear, 7, 1),
      endDate: formatIsoDate(nextYear, 6, 30),
      label: `FY ${safeYear}/${nextYearShort}`,
    };
  }

  if (regime === 'nz') {
    return {
      year: safeYear,
      regime,
      startDate: formatIsoDate(safeYear, 4, 1),
      endDate: formatIsoDate(nextYear, 3, 31),
      label: `NZ ${safeYear}/${nextYearShort}`,
    };
  }

  return {
    year: safeYear,
    regime: 'calendar',
    startDate: formatIsoDate(safeYear, 1, 1),
    endDate: formatIsoDate(safeYear, 12, 31),
    label: String(safeYear),
  };
}

/** Returns descending starting tax years: `[currentYear, currentYear - 1, ...]`. */
export function listTaxYears(currentYear: number, count = 5): number[] {
  const safeStart = Math.trunc(currentYear);
  const safeCount = Math.floor(count);
  if (!Number.isFinite(safeStart) || !Number.isFinite(safeCount) || safeCount <= 0) {
    return [];
  }
  const years: number[] = [];
  for (let i = 0; i < safeCount; i++) {
    years.push(safeStart - i);
  }
  return years;
}

/** Checks whether an ISO date (`YYYY-MM-DD` or ISO timestamp) falls inside the given tax year. */
export function isDateInTaxYear(
  isoDate: string,
  year: number,
  regime: TaxYearRegime
): boolean {
  const datePart = extractValidIsoDate(isoDate);
  if (!datePart) return false;
  const bounds = getTaxYearBounds(year, regime);
  return datePart >= bounds.startDate && datePart <= bounds.endDate;
}
