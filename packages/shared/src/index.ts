import { z } from 'zod';

export const SUPPORTED_CURRENCIES = ['USD', 'GBP', 'EUR', 'AED', 'SAR', 'MYR', 'INR'] as const;
export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

export const CURRENCY_META: Record<SupportedCurrency, { symbol: string; name: string; defaultCountry: string }> = {
  USD: { symbol: '$', name: 'US Dollar', defaultCountry: 'US' },
  GBP: { symbol: '£', name: 'British Pound', defaultCountry: 'GB' },
  EUR: { symbol: '€', name: 'Euro', defaultCountry: 'DE' },
  AED: { symbol: 'AED ', name: 'UAE Dirham', defaultCountry: 'AE' },
  SAR: { symbol: 'SAR ', name: 'Saudi Riyal', defaultCountry: 'SA' },
  MYR: { symbol: 'RM', name: 'Malaysian Ringgit', defaultCountry: 'MY' },
  INR: { symbol: '₹', name: 'Indian Rupee', defaultCountry: 'IN' },
};

export const INDIAN_STATES = [
  'Bihar',
  'Uttar Pradesh',
  'Assam',
  'West Bengal',
  'Jharkhand',
  'Maharashtra',
  'Rajasthan',
  'Madhya Pradesh',
  'Telangana',
  'Karnataka',
  'Kerala',
  'Gujarat',
  'Delhi NCR',
  'Pan-India',
] as const;

export const FCRA_PURPOSE_CODES = [
  { code: 'RELIGIOUS_HUMANITARIAN_RELIEF', label: 'Religious & Charitable Humanitarian Relief' },
  { code: 'POVERTY_ALLEVIATION_FOOD', label: 'Poverty Alleviation & Food Security' },
  { code: 'WATER_SANITATION', label: 'Clean Drinking Water & Sanitation (Sadaqah Jariyah)' },
  { code: 'EDUCATION_ORPHAN_WELFARE', label: 'Education, Scholarships & Orphan Welfare' },
  { code: 'HEALTHCARE_DISASTER_RELIEF', label: 'Medical Relief, Cataract Care & Disaster Aid' },
] as const;

export const ZakatInputSchema = z.object({
  goldValue: z.number().min(0).default(0),
  silverValue: z.number().min(0).default(0),
  cashAndBank: z.number().min(0).default(0),
  investmentsAndStocks: z.number().min(0).default(0),
  businessInventory: z.number().min(0).default(0),
  receivables: z.number().min(0).default(0),
  shortTermLiabilities: z.number().min(0).default(0),
  nisabThreshold: z.number().positive(),
});

export type ZakatInput = z.infer<typeof ZakatInputSchema>;

export function calculateZakat(input: ZakatInput) {
  const grossZakatableAssets =
    input.goldValue +
    input.silverValue +
    input.cashAndBank +
    input.investmentsAndStocks +
    input.businessInventory +
    input.receivables;

  const netZakatableWealth = Math.max(0, grossZakatableAssets - input.shortTermLiabilities);
  const isEligible = netZakatableWealth >= input.nisabThreshold;
  const zakatDue = isEligible ? Number((netZakatableWealth * 0.025).toFixed(2)) : 0;

  return {
    grossZakatableAssets: Number(grossZakatableAssets.toFixed(2)),
    netZakatableWealth: Number(netZakatableWealth.toFixed(2)),
    nisabThreshold: input.nisabThreshold,
    isEligible,
    zakatDue,
  };
}

export function formatMinorCurrency(minor: number, currency: SupportedCurrency): string {
  const meta = CURRENCY_META[currency];
  const major = minor / 100;
  return `${meta.symbol}${major.toLocaleString('en-US', {
    minimumFractionDigits: major % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}
