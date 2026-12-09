import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { Role } from '@prisma/client';
import { env } from '../config/env';
import { prisma } from '../config/prisma';

export interface AuthUser {
  sub: string;
  email: string;
  role: Role;
  assignedState?: string | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      error: { code: 'UNAUTHORIZED', message: 'Missing bearer token' },
    });
  }

  try {
    const payload = jwt.verify(header.slice(7), env.JWT_ACCESS_SECRET) as AuthUser;

    // Live check so revoked users or role changes take effect immediately
    const dbUser = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, email: true, role: true, isActive: true, assignedState: true },
    });

    if (!dbUser || !dbUser.isActive) {
      return res.status(401).json({
        success: false,
        error: { code: 'ACCOUNT_REVOKED', message: 'Your account access has been revoked or disabled' },
      });
    }

    req.user = {
      sub: dbUser.id,
      email: dbUser.email,
      role: dbUser.role,
      assignedState: dbUser.assignedState,
    };

    return next();
  } catch {
    return res.status(401).json({
      success: false,
      error: { code: 'INVALID_TOKEN', message: 'Invalid or expired token' },
    });
  }
}

export function requireRoles(...allowed: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
      });
    }

    // SUPER_ADMIN always has full access across all endpoints
    if (req.user.role === Role.SUPER_ADMIN || allowed.includes(req.user.role)) {
      return next();
    }

    return res.status(403).json({
      success: false,
      error: { code: 'FORBIDDEN', message: 'Insufficient permissions' },
    });
  };
}