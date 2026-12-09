import Redis from 'ioredis';
import { env } from './env';

const baseOptions = {
  family: 0, // Required for Railway private networking (*.railway.internal IPv6)
  connectTimeout: 5000,
};

// Use for BullMQ workers & queues (BullMQ requires maxRetriesPerRequest: null)
export const bullRedis = new Redis(env.REDIS_URL, {
  ...baseOptions,
  maxRetriesPerRequest: null,
});

// Use for Express rate-limiter, FX cache, and API routes (fail fast instead of hanging 37s)
export const redis = new Redis(env.REDIS_URL, {
  ...baseOptions,
  maxRetriesPerRequest: 1,
  enableOfflineQueue: false,
});

for (const [label, client] of [
  ['api', redis],
  ['bullmq', bullRedis],
] as const) {
  client.on('error', (err) => {
    console.error(`[Redis:${label}]`, err.message);
  });
}