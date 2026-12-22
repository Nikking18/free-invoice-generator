import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

const PLURALIZABLE_UNITS: Record<string, string> = {
  hour: 'hours',
  item: 'items',
  service: 'services',
  day: 'days',
  mile: 'miles',
  week: 'weeks',
  month: 'months',
  year: 'years',
  unit: 'units',
  page: 'pages',
};

export function formatUnitLabel(quantity: number, unitType: string | undefined | null): string {
  const unit = (unitType || '').trim();
  if (!unit) return '';
  const plural = PLURALIZABLE_UNITS[unit.toLowerCase()];
  if (!plural) return unit;
  return Math.abs(quantity) === 1 ? unit : plural;
}

export function getSanitizedClientName(name: string | undefined | null): string {
  if (!name || !name.trim()) return '';
  const trimmed = name.trim();
  const lower = trimmed.toLowerCase();
  if (
    lower.includes('select or enter client') ||
    lower.includes('select saved client') ||
    lower.includes('enter client...')
  ) {
    return '';
  }
  return trimmed;
}

