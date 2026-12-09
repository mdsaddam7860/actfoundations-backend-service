import * as Sentry from '@sentry/node';
import { app } from './app';
import { env } from './config/env';
import { startWorkers } from './workers/queues';

if (env.SENTRY_DSN) {
  Sentry.init({
    dsn: env.SENTRY_DSN,
    environment: env.NODE_ENV,
    tracesSampleRate: 0.2,
  });
}

const port = Number(process.env.PORT || env.PORT || 4000);
const host = '0.0.0.0';

const server = app.listen(port, host, () => {
  console.log(`Act Foundations API running on http://${host}:${port}`);

  // Start BullMQ workers after Express is listening so Redis issues never block /health or cause 502s
  try {
    startWorkers();
  } catch (err) {
    console.error('[Workers] Failed to start BullMQ workers:', err);
    Sentry.captureException(err);
  }
});

// Log unhandled promise rejections (e.g., transient Redis drops) instead of crashing the container
process.on('unhandledRejection', (reason) => {
  console.error('[Process] Unhandled Rejection:', reason);
  Sentry.captureException(reason);
});

// Graceful shutdown for Railway redeploys
function shutdown(signal: string) {
  console.log(`[Process] Received ${signal}, shutting down gracefully...`);
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));