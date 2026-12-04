import * as Sentry from '@sentry/node';
import { app } from './app';
import { env } from './config/env';
import { startWorkers } from './workers/queues';

if (env.SENTRY_DSN) {
  Sentry.init({ dsn: env.SENTRY_DSN, environment: env.NODE_ENV, tracesSampleRate: 0.2 });
}

startWorkers();

app.listen(env.PORT, () => {
  console.log(`Act Foundations API running on http://localhost:${env.PORT}`);
});
