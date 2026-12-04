import { Request, Response, NextFunction } from 'express';
import * as Sentry from '@sentry/node';

export class AppError extends Error {
  constructor(
    public statusCode: number,
    message: string
  ) {
    super(message);
  }
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({ success: false, error: { code: 'APP_ERROR', message: err.message } });
  }
  Sentry.captureException(err);
  console.error('[API Error]', err);
  const message = err instanceof Error ? err.message : 'Internal server error';
  return res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message } });
}
