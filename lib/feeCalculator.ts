export interface FeePreset {
  id: 'card_standard' | 'invoice_link' | 'online_wallet' | 'high_fee';
  label: string;
  shortLabel: string;
  percentRate: number;
  flatFee: number;
}

export interface CalculatorCurrency {
  code: 'USD' | 'CAD' | 'GBP' | 'AUD' | 'NZD' | 'EUR';
  symbol: string;
  label: string;
}

export interface FeeSavingsInput {
  annualRevenue: number;
  avgInvoiceAmount: number;
  percentRate: number;
  flatFee: number;
}

export interface FeeSavingsResult {
  annualRevenue: number;
  avgInvoiceAmount: number;
  percentRate: number;
  flatFee: number;
  invoicesPerYear: number;
  feePerInvoice: number;
  annualFeeLeak: number;
  fiveYearFeeLeak: number;
  freeInvoicePlatformFee: 0;
  proAnnualCostUsd: 96;
  proYearsCovered: number;
  netAnnualSavingsVsPro: number;
}

export const FEE_PRESETS: readonly FeePreset[] = [
  {
    id: 'card_standard',
    label: 'Standard Card Processing (2.9% + 0.30)',
    shortLabel: '2.9% + 0.30',
    percentRate: 2.9,
    flatFee: 0.3,
  },
  {
    id: 'invoice_link',
    label: 'Typical Invoicing App Card Link (3.3% + 0.30)',
    shortLabel: '3.3% + 0.30',
    percentRate: 3.3,
    flatFee: 0.3,
  },
  {
    id: 'online_wallet',
    label: 'Online Payment Wallet (3.49% + 0.49)',
    shortLabel: '3.49% + 0.49',
    percentRate: 3.49,
    flatFee: 0.49,
  },
  {
    id: 'high_fee',
    label: 'High-Fee Payment Link (3.5%)',
    shortLabel: '3.5% flat',
    percentRate: 3.5,
    flatFee: 0,
  },
] as const;

export const CALCULATOR_CURRENCIES: readonly CalculatorCurrency[] = [
  { code: 'USD', symbol: '$', label: 'USD ($)' },
  { code: 'CAD', symbol: 'CA$', label: 'CAD (CA$)' },
  { code: 'GBP', symbol: '£', label: 'GBP (£)' },
  { code: 'AUD', symbol: 'A$', label: 'AUD (A$)' },
  { code: 'NZD', symbol: 'NZ$', label: 'NZD (NZ$)' },
  { code: 'EUR', symbol: '€', label: 'EUR (€)' },
] as const;

function finiteOrDefault(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calculateFeeSavings(input: FeeSavingsInput): FeeSavingsResult {
  const annualRevenue = clamp(finiteOrDefault(input.annualRevenue, 0), 0, 100_000_000);
  const avgInvoiceAmount = clamp(finiteOrDefault(input.avgInvoiceAmount, 1500), 1, 10_000_000);
  const percentRate = clamp(finiteOrDefault(input.percentRate, 0), 0, 25);
  const flatFee = clamp(finiteOrDefault(input.flatFee, 0), 0, 100);

  const invoicesPerYear =
    annualRevenue > 0 ? Math.max(1, Math.round(annualRevenue / avgInvoiceAmount)) : 0;

  const feePerInvoice =
    annualRevenue > 0
      ? roundMoney(avgInvoiceAmount * (percentRate / 100) + flatFee)
      : 0;

  const annualFeeLeak =
    annualRevenue > 0
      ? roundMoney(annualRevenue * (percentRate / 100) + invoicesPerYear * flatFee)
      : 0;

  const fiveYearFeeLeak = roundMoney(annualFeeLeak * 5);
  const proAnnualCostUsd = 96;
  const proYearsCovered =
    annualFeeLeak > 0 ? Math.round((annualFeeLeak / proAnnualCostUsd) * 10) / 10 : 0;
  const netAnnualSavingsVsPro = roundMoney(Math.max(0, annualFeeLeak - proAnnualCostUsd));

  return {
    annualRevenue,
    avgInvoiceAmount,
    percentRate,
    flatFee,
    invoicesPerYear,
    feePerInvoice,
    annualFeeLeak,
    fiveYearFeeLeak,
    freeInvoicePlatformFee: 0,
    proAnnualCostUsd,
    proYearsCovered,
    netAnnualSavingsVsPro,
  };
}

export function formatCalcCurrency(amount: number, currency: CalculatorCurrency): string {
  const formatted = amount.toLocaleString('en-US', {
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${currency.symbol}${formatted}`;
}
