import Redis from 'ioredis';
import { env } from './env';

const parsed = new URL(env.REDIS_URL);
console.log(`[Redis] Connecting to ${parsed.protocol}//${parsed.hostname}:${parsed.port || 6379}`);

const baseOptions = {
  family: 0, // Supports Railway IPv6 (*.railway.internal) and IPv4
  connectTimeout: 5000,
  ...(env.REDIS_URL.startsWith('rediss://') ? { tls: {} } : {}),
};

export const bullRedis = new Redis(env.REDIS_URL, {
  ...baseOptions,
  maxRetriesPerRequest: null,
});

export const redis = new Redis(env.REDIS_URL, {
  ...baseOptions,
  maxRetriesPerRequest: 1,
  enableOfflineQueue: false,
});

for (const [label, client] of [
  ['api', redis],
  ['bullmq', bullRedis],
] as const) {
  client.on('connect', () => console.log(`[Redis:${label}] Connected`));
  client.on('error', (err) => console.error(`[Redis:${label}]`, err.message));
}