// apps/api/src/middleware/errorHandler.ts (structured & debuggable)
import { NextFunction, Request, Response } from 'express';
import crypto from 'crypto';
import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';

export class AppError extends Error {
  constructor(
    public statusCode: number,
    public message: string,
    public code = 'APP_ERROR',
    public details?: unknown,
    public stage?: string
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export function attachRequestId(req: Request, res: Response, next: NextFunction) {
  const reqId = (req.headers['x-request-id'] as string) || crypto.randomUUID().slice(0, 12);
  (req as any).requestId = reqId;
  res.setHeader('x-request-id', reqId);
  next();
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  const requestId = (req as any).requestId || 'unknown';

  if (err instanceof AppError) {
    console.warn(`[API ${requestId}] ${err.code} (${err.statusCode}) at ${req.method} ${req.originalUrl}: ${err.message}`);
    return res.status(err.statusCode).json({
      success: false,
      requestId,
      error: {
        code: err.code,
        message: err.message,
        stage: err.stage,
        details: err.details,
      },
    });
  }

  if (err instanceof ZodError) {
    return res.status(400).json({
      success: false,
      requestId,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: err.flatten(),
      },
    });
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    const statusCode = err.code === 'P2002' ? 409 : err.code === 'P2025' ? 404 : 400;
    console.error(`[API ${requestId}] Prisma ${err.code} at ${req.method} ${req.originalUrl}`, err.meta);
    return res.status(statusCode).json({
      success: false,
      requestId,
      error: {
        code: `PRISMA_${err.code}`,
        message: err.code === 'P2002' ? 'A record with this unique value already exists' : 'Database operation failed',
        details: { model: err.meta?.modelName, target: err.meta?.target },
      },
    });
  }

  const message =
    err instanceof Error
      ? err.message
      : (err as any)?.error?.description || (err as any)?.message || 'Internal server error';

  console.error(`[API ${requestId}] UNHANDLED_ERROR at ${req.method} ${req.originalUrl}`, err);
  return res.status(500).json({
    success: false,
    requestId,
    error: {
      code: 'INTERNAL_ERROR',
      message,
    },
  });
}