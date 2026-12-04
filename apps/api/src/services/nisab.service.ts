import { Currency } from '@prisma/client';
import { redis } from '../config/redis';
import { getAllFxRates } from './fx.service';

const GOLD_NISAB_GRAMS = 87.48;
const SILVER_NISAB_GRAMS = 612.36;
const DEFAULT_GOLD_USD_PER_GRAM = 86.0;
const DEFAULT_SILVER_USD_PER_GRAM = 1.02;

export async function getNisabThresholds() {
  const cacheKey = 'nisab:thresholds:v1';
  const cached = await redis.get(cacheKey);
  if (cached) return JSON.parse(cached);

  const fxToInr = await getAllFxRates();
  const usdToInr = fxToInr.USD;

  const goldInr = GOLD_NISAB_GRAMS * DEFAULT_GOLD_USD_PER_GRAM * usdToInr;
  const silverInr = SILVER_NISAB_GRAMS * DEFAULT_SILVER_USD_PER_GRAM * usdToInr;

  const currencies = Object.keys(fxToInr) as Currency[];
  const byCurrency = Object.fromEntries(
    currencies.map((cur) => [
      cur,
      {
        goldNisabMajor: Number((goldInr / fxToInr[cur]).toFixed(2)),
        silverNisabMajor: Number((silverInr / fxToInr[cur]).toFixed(2)),
      },
    ])
  );

  const payload = {
    updatedAt: new Date().toISOString(),
    goldGrams: GOLD_NISAB_GRAMS,
    silverGrams: SILVER_NISAB_GRAMS,
    recommendedDefault: 'silver',
    byCurrency,
  };

  await redis.set(cacheKey, JSON.stringify(payload), 'EX', 12 * 60 * 60);
  return payload;
}
