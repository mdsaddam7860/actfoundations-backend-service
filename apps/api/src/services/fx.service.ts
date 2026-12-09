import { Currency } from '@prisma/client';
import { redis } from '../config/redis';
import { env } from '../config/env';

const FALLBACK_RATES_TO_INR: Record<Currency, number> = {
  INR: 1,
  USD: 84.5,
  GBP: 108.2,
  EUR: 91.4,
  AED: 23.0,
  SAR: 22.5,
  MYR: 19.2,
};

const CACHE_KEY = 'fx:all_to_inr:v1';
const CACHE_TTL_SEC = 6 * 60 * 60; // 6 hours

async function safeRedisGet(key: string): Promise<string | null> {
  if (redis.status !== 'ready') return null;
  try {
    return await redis.get(key);
  } catch {
    return null;
  }
}

async function safeRedisSet(key: string, value: string, ttlSeconds: number): Promise<void> {
  if (redis.status !== 'ready') return;
  try {
    await redis.set(key, value, 'EX', ttlSeconds);
  } catch {
    // Non-fatal cache write failure
  }
}

export async function getAllFxRates(): Promise<Record<Currency, number>> {
  const cached = await safeRedisGet(CACHE_KEY);
  if (cached) {
    return JSON.parse(cached) as Record<Currency, number>;
  }

  try {
    const res = await fetch(env.FX_API_URL, { signal: AbortSignal.timeout(5000) });
    if (res.ok) {
      const json = (await res.json()) as { rates?: Record<string, number> };
      if (json.rates) {
        const computed: Record<Currency, number> = {
          INR: 1,
          USD: json.rates.USD ? Number((1 / json.rates.USD).toFixed(4)) : FALLBACK_RATES_TO_INR.USD,
          GBP: json.rates.GBP ? Number((1 / json.rates.GBP).toFixed(4)) : FALLBACK_RATES_TO_INR.GBP,
          EUR: json.rates.EUR ? Number((1 / json.rates.EUR).toFixed(4)) : FALLBACK_RATES_TO_INR.EUR,
          AED: json.rates.AED ? Number((1 / json.rates.AED).toFixed(4)) : FALLBACK_RATES_TO_INR.AED,
          SAR: json.rates.SAR ? Number((1 / json.rates.SAR).toFixed(4)) : FALLBACK_RATES_TO_INR.SAR,
          MYR: json.rates.MYR ? Number((1 / json.rates.MYR).toFixed(4)) : FALLBACK_RATES_TO_INR.MYR,
        };
        await safeRedisSet(CACHE_KEY, JSON.stringify(computed), 'EX', CACHE_TTL_SEC);
        return computed;
      }
    }
  } catch (err) {
    console.warn('[FX Sync] Live fetch failed, using fallback rates:', (err as Error).message);
  }

  await safeRedisSet(CACHE_KEY, JSON.stringify(FALLBACK_RATES_TO_INR), 'EX', 1800);
  return FALLBACK_RATES_TO_INR;
}

export async function getFxRateToInr(currency: Currency): Promise<number> {
  if (currency === 'INR') return 1;
  const rates = await getAllFxRates();
  return rates[currency] ?? FALLBACK_RATES_TO_INR[currency];
}
