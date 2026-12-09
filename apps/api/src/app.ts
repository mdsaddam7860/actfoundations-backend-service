import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { createBullBoard } from '@bull-board/api';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { ExpressAdapter } from '@bull-board/express';
import { Role } from '@prisma/client';
import { rateLimitRedis } from './config/redis';
import { env } from './config/env';
import { webhookRouter } from './modules/webhooks/webhook.routes';
import { authRouter } from './modules/auth/auth.routes';
import { causeRouter } from './modules/causes/cause.routes';
import { fundraiserRouter } from './modules/fundraisers/fundraiser.routes';
import { donationRouter } from './modules/donations/donation.routes';
import { donorPortalRouter } from './modules/donor-portal/donor-portal.routes';
import { publicCmsRouter } from './modules/cms/cms.public.routes';
import { adminRouter } from './modules/admin/admin.routes';
import { postPaymentQueue, proofDispatchQueue, abandonedCheckoutQueue } from './workers/queues';
import { requireAuth, requireRoles } from './middleware/auth';
import { errorHandler } from './middleware/errorHandler';
import { prisma } from './config/prisma';
import { fundTagRouter, adminFundTagRouter } from './modules/fund-tags/fund-tag.routes';
import { staffAdminRouter } from './modules/admin/staff.routes';


export const app = express();

app.set('trust proxy', 1);
app.use(helmet());
const allowedOrigins = env.CORS_ALLOWED_ORIGINS
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const corsOptions: cors.CorsOptions = {
  origin(origin, callback) {
    if (!origin) return callback(null, true);
    const normalized = origin.replace(/\/+$/, '');
    if (allowedOrigins.includes(normalized)) {
      return callback(null, true);
    }
    console.warn(`[CORS] Blocked origin: ${origin} (allowed: ${allowedOrigins.join(', ')})`);
    return callback(null, false);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'Idempotency-Key',
    'X-Request-Id',
    'ngrok-skip-browser-warning',
  ],
  optionsSuccessStatus: 204,
};

app.use(cors(corsOptions));
app.options('*', cors(corsOptions));

app.get('/health', async (_req, res) => {
  const startedAt = Date.now();
  let dbStatus: 'connected' | 'disconnected' = 'disconnected';
  let dbLatencyMs: number | null = null;

  try {
    const dbStart = Date.now();
    await prisma.$queryRaw`SELECT 1`;
    dbLatencyMs = Date.now() - dbStart;
    dbStatus = 'connected';
  } catch {
    dbStatus = 'disconnected';
  }

  const healthy = dbStatus === 'connected';

  return res.status(healthy ? 200 : 503).json({
    success: healthy,
    data: {
      status: healthy ? 'ok' : 'degraded',
      uptimeSec: Math.floor(process.uptime()),
      responseTimeMs: Date.now() - startedAt,
      timestamp: new Date().toISOString(),
      services: {
        database: {
          status: dbStatus,
          latencyMs: dbLatencyMs,
        },
      },
    },
  });
});

app.use('/api/v1/webhooks', express.raw({ type: 'application/json' }), webhookRouter);
app.use(express.json({ limit: '2mb' }));
app.use(
  '/api/v1',
  rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    passOnStoreError: true,
    store: new RedisStore({
      sendCommand: (...args: string[]) => rateLimitRedis.call(...(args as [string, ...string[]])) as any,
    }),
  })
);

// BullMQ Queue Dashboard (SUPER_ADMIN only)
const bullBoardAdapter = new ExpressAdapter();
bullBoardAdapter.setBasePath('/api/v1/admin/queues');
createBullBoard({
  queues: [
    new BullMQAdapter(postPaymentQueue),
    new BullMQAdapter(proofDispatchQueue),
    new BullMQAdapter(abandonedCheckoutQueue),
  ],
  serverAdapter: bullBoardAdapter,
});
app.use('/api/v1/admin/queues', requireAuth, requireRoles(Role.SUPER_ADMIN), bullBoardAdapter.getRouter());

app.use('/api/v1/auth', authRouter);
app.use('/api/v1/causes', causeRouter);
app.use('/api/v1/fundraisers', fundraiserRouter);
app.use('/api/v1/donations', donationRouter);
app.use('/api/v1/donor', donorPortalRouter);
app.use('/api/v1/cms', publicCmsRouter);
app.use('/api/v1/admin', adminRouter);
app.use('/api/v1/admin/staff', staffAdminRouter);
// Public route
app.use('/api/v1/fund-tags', fundTagRouter);

// Admin route (attach requireAuth / requireRole if used on your other /api/v1/admin routes)
app.use('/api/v1/admin/fund-tags', adminFundTagRouter);

app.use(errorHandler);
