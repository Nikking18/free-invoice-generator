import { z } from 'zod';
import { TAX_RATE_TYPES, type TaxRateType } from '../taxRatePresets';
import type * as schema from './db/schema';
import { bpsToPercent, percentToBps } from './money';

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/g;

export function sanitizeStatutoryNote(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, '')
    .replace(CONTROL_CHARS_RE, '')
    .trim()
    .slice(0, 500);
}

const BaseTaxRateFields = {
  name: z.string().trim().min(1, 'Name is required.').max(120),
  regionCode: z.string().trim().max(16).optional().default(''),
  rateBps: z.number().int().min(0).max(10_000).optional(),
  ratePpm: z.number().int().min(0).max(1_000_000).optional(),
  ratePercent: z.number().finite().min(0).max(100).optional(),
  taxType: z.enum(TAX_RATE_TYPES).optional().default('standard'),
  calculationMode: z.enum(['exclusive', 'inclusive', 'withholding']).optional().default('exclusive'),
  statutoryNote: z.string().max(500).optional().default('').transform(sanitizeStatutoryNote),
  isDefault: z.boolean().optional().default(false),
};

function refineRateFields(
  val: { rateBps?: number; ratePpm?: number; ratePercent?: number },
  ctx: z.RefinementCtx,
  requireAtLeastOne: boolean
) {
  const hasAny =
    val.rateBps !== undefined || val.ratePpm !== undefined || val.ratePercent !== undefined;
  if (requireAtLeastOne && !hasAny) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['rateBps'],
      message: 'Provide rateBps (0..10000), ratePpm (0..1000000), or ratePercent (0..100).',
    });
    return;
  }
  if (val.rateBps !== undefined && val.ratePpm !== undefined) {
    if (val.rateBps !== Math.round(val.ratePpm / 100)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ratePpm'],
        message: 'ratePpm does not match rateBps.',
      });
    }
  }
  if (val.ratePercent !== undefined) {
    const pctPpm = Math.round(
      (val.ratePercent + Number.EPSILON * Math.max(1, val.ratePercent)) * 10_000
    );
    if (val.ratePpm !== undefined && val.ratePpm !== pctPpm) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ratePercent'],
        message: 'ratePercent does not match ratePpm.',
      });
    }
    if (val.rateBps !== undefined && val.rateBps !== percentToBps(val.ratePercent)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ratePercent'],
        message: 'ratePercent does not match rateBps.',
      });
    }
  }
}

export const TaxRateWriteSchema = z
  .object(BaseTaxRateFields)
  .superRefine((val, ctx) => refineRateFields(val, ctx, true));

export const TaxRateUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    regionCode: z.string().trim().max(16).optional(),
    rateBps: z.number().int().min(0).max(10_000).optional(),
    ratePpm: z.number().int().min(0).max(1_000_000).optional(),
    ratePercent: z.number().finite().min(0).max(100).optional(),
    taxType: z.enum(TAX_RATE_TYPES).optional(),
    calculationMode: z.enum(['exclusive', 'inclusive', 'withholding']).optional(),
    statutoryNote: z.string().max(500).transform(sanitizeStatutoryNote).optional(),
    isDefault: z.boolean().optional(),
  })
  .superRefine((val, ctx) => refineRateFields(val, ctx, false));

/**
 * Resolves exact integer ratePpm (percent * 10000) alongside compatible integer rateBps (percent * 100).
 * Note: lib/server/money.ts percentToBps() rounds 9.975% to 998 bps; ratePpm keeps exact 99750 ppm.
 */
export function resolveTaxRateNumbers(input: {
  rateBps?: number;
  ratePpm?: number;
  ratePercent?: number;
}): { rateBps: number; ratePpm: number } {
  if (input.ratePpm !== undefined) {
    const ratePpm = Math.round(input.ratePpm);
    const rateBps = input.rateBps !== undefined ? input.rateBps : Math.round(ratePpm / 100);
    return { rateBps, ratePpm };
  }
  if (input.ratePercent !== undefined) {
    const ratePpm = Math.round(
      (input.ratePercent + Number.EPSILON * Math.max(1, input.ratePercent)) * 10_000
    );
    const rateBps =
      input.rateBps !== undefined ? input.rateBps : percentToBps(input.ratePercent);
    return { rateBps, ratePpm };
  }
  const rateBps = input.rateBps ?? 0;
  return { rateBps, ratePpm: rateBps * 100 };
}

export interface SerializedTaxRate {
  id: string;
  name: string;
  regionCode: string;
  rateBps: number;
  ratePpm: number;
  ratePercent: number;
  taxType: TaxRateType;
  calculationMode: 'exclusive' | 'inclusive' | 'withholding';
  statutoryNote: string;
  isDefault: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export function serializeTaxRate(row: typeof schema.taxRates.$inferSelect): SerializedTaxRate {
  const ratePpm = row.ratePpm ?? row.rateBps * 100;
  const ratePercent =
    row.ratePpm !== null && row.ratePpm !== undefined
      ? Number((row.ratePpm / 10_000).toFixed(4))
      : bpsToPercent(row.rateBps);

  return {
    id: row.id,
    name: row.name,
    regionCode: row.regionCode,
    rateBps: row.rateBps,
    ratePpm,
    ratePercent,
    taxType: row.taxType as TaxRateType,
    calculationMode: (row.calculationMode ?? 'exclusive') as
      | 'exclusive'
      | 'inclusive'
      | 'withholding',
    statutoryNote: row.statutoryNote,
    isDefault: row.isDefault,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
