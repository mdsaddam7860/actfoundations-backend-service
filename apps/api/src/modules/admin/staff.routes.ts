import { Router, Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { Role } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { requireAuth, requireRoles } from '../../middleware/auth';
import { AppError } from '../../middleware/errorHandler';

export const staffAdminRouter = Router();

const STAFF_ROLES = [
    Role.SUPER_ADMIN,
    Role.FINANCE_COMPLIANCE,
    Role.CAMPAIGN_MANAGER,
    Role.FIELD_COORDINATOR,
] as const;

const createStaffSchema = z.object({
    email: z.string().trim().email().transform((v) => v.toLowerCase()),
    firstName: z.string().trim().min(1).max(80),
    lastName: z.string().trim().min(1).max(80),
    phone: z.string().trim().max(30).optional().nullable(),
    role: z.enum(STAFF_ROLES),
    assignedState: z.string().trim().max(80).optional().nullable(),
    password: z.string().min(8).max(128),
});

const updateStaffSchema = z.object({
    firstName: z.string().trim().min(1).max(80).optional(),
    lastName: z.string().trim().min(1).max(80).optional(),
    phone: z.string().trim().max(30).optional().nullable(),
    role: z.enum(STAFF_ROLES).optional(),
    assignedState: z.string().trim().max(80).optional().nullable(),
    isActive: z.boolean().optional(),
});

// Protect all routes in this router for SUPER_ADMIN only
staffAdminRouter.use(requireAuth, requireRoles(Role.SUPER_ADMIN));

// GET /api/v1/admin/staff — List all staff accounts
staffAdminRouter.get('/', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const roleFilter = typeof req.query.role === 'string' ? (req.query.role as Role) : undefined;
        const activeParam = req.query.isActive;
        const isActiveFilter =
            activeParam === 'true' ? true : activeParam === 'false' ? false : undefined;

        const users = await prisma.user.findMany({
            where: {
                role: roleFilter ? roleFilter : { in: [...STAFF_ROLES] },
                ...(isActiveFilter !== undefined ? { isActive: isActiveFilter } : {}),
            },
            select: {
                id: true,
                email: true,
                phone: true,
                firstName: true,
                lastName: true,
                role: true,
                isActive: true,
                assignedState: true,
                createdAt: true,
                updatedAt: true,
            },
            orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
        });

        return res.json({ success: true, data: { staff: users } });
    } catch (err) {
        return next(err);
    }
});

// POST /api/v1/admin/staff — Create Field Coordinator, Finance, Campaign Manager, or Super Admin
staffAdminRouter.post('/', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const parsed = createStaffSchema.safeParse(req.body);
        if (!parsed.success) {
            throw new AppError(400, 'Invalid staff payload', 'VALIDATION_ERROR', parsed.error.flatten(), 'staff.create');
        }

        const data = parsed.data;
        const existing = await prisma.user.findUnique({ where: { email: data.email } });
        if (existing) {
            throw new AppError(409, 'A user with this email already exists', 'STAFF_EMAIL_EXISTS', undefined, 'staff.create');
        }

        const passwordHash = await bcrypt.hash(data.password, 12);

        const created = await prisma.user.create({
            data: {
                email: data.email,
                firstName: data.firstName,
                lastName: data.lastName,
                phone: data.phone || null,
                role: data.role,
                assignedState: data.role === Role.FIELD_COORDINATOR ? data.assignedState || null : null,
                passwordHash,
                isActive: true,
            },
            select: {
                id: true,
                email: true,
                phone: true,
                firstName: true,
                lastName: true,
                role: true,
                isActive: true,
                assignedState: true,
                createdAt: true,
            },
        });

        await prisma.auditLog.create({
            data: {
                actorId: req.user!.sub,
                action: 'STAFF_CREATED',
                entityType: 'User',
                entityId: created.id,
                metadata: { email: created.email, role: created.role, assignedState: created.assignedState },
                ipAddress: req.ip,
            },
        });

        return res.status(201).json({ success: true, data: created });
    } catch (err) {
        return next(err);
    }
});

// PATCH /api/v1/admin/staff/:id — Update role, state, or grant/revoke access
staffAdminRouter.patch('/:id', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const id = String(req.params.id);
        const parsed = updateStaffSchema.safeParse(req.body);
        if (!parsed.success) {
            throw new AppError(400, 'Invalid update payload', 'VALIDATION_ERROR', parsed.error.flatten(), 'staff.update');
        }

        const target = await prisma.user.findUnique({ where: { id } });
        if (!target || target.role === Role.DONOR) {
            throw new AppError(404, 'Staff user not found', 'STAFF_NOT_FOUND', undefined, 'staff.update');
        }

        // Prevent SUPER_ADMIN from accidentally locking themselves out
        if (target.id === req.user!.sub) {
            if (parsed.data.isActive === false) {
                throw new AppError(400, 'You cannot revoke your own access', 'SELF_REVOKE_BLOCKED', undefined, 'staff.update');
            }
            if (parsed.data.role && parsed.data.role !== Role.SUPER_ADMIN) {
                throw new AppError(400, 'You cannot demote your own SUPER_ADMIN role', 'SELF_DEMOTE_BLOCKED', undefined, 'staff.update');
            }
        }

        const updated = await prisma.$transaction(async (tx) => {
            const user = await tx.user.update({
                where: { id },
                data: {
                    ...(parsed.data.firstName !== undefined ? { firstName: parsed.data.firstName } : {}),
                    ...(parsed.data.lastName !== undefined ? { lastName: parsed.data.lastName } : {}),
                    ...(parsed.data.phone !== undefined ? { phone: parsed.data.phone || null } : {}),
                    ...(parsed.data.role !== undefined ? { role: parsed.data.role } : {}),
                    ...(parsed.data.assignedState !== undefined ? { assignedState: parsed.data.assignedState || null } : {}),
                    ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
                },
                select: {
                    id: true,
                    email: true,
                    phone: true,
                    firstName: true,
                    lastName: true,
                    role: true,
                    isActive: true,
                    assignedState: true,
                    updatedAt: true,
                },
            });

            // If access was revoked, immediately invalidate all refresh tokens
            if (parsed.data.isActive === false) {
                await tx.refreshToken.updateMany({
                    where: { userId: id, revokedAt: null },
                    data: { revokedAt: new Date() },
                });
            }

            await tx.auditLog.create({
                data: {
                    actorId: req.user!.sub,
                    action:
                        parsed.data.isActive === false
                            ? 'STAFF_ACCESS_REVOKED'
                            : parsed.data.isActive === true
                                ? 'STAFF_ACCESS_GRANTED'
                                : 'STAFF_UPDATED',
                    entityType: 'User',
                    entityId: id,
                    metadata: parsed.data,
                    ipAddress: req.ip,
                },
            });

            return user;
        });

        return res.json({ success: true, data: updated });
    } catch (err) {
        return next(err);
    }
});

// POST /api/v1/admin/staff/:id/revoke — One-click revoke & kill active sessions
staffAdminRouter.post('/:id/revoke', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const id = String(req.params.id);
        if (id === req.user!.sub) {
            throw new AppError(400, 'You cannot revoke your own access', 'SELF_REVOKE_BLOCKED', undefined, 'staff.revoke');
        }

        const updated = await prisma.$transaction(async (tx) => {
            const user = await tx.user.update({
                where: { id },
                data: { isActive: false },
                select: { id: true, email: true, role: true, isActive: true },
            });

            await tx.refreshToken.updateMany({
                where: { userId: id, revokedAt: null },
                data: { revokedAt: new Date() },
            });

            await tx.auditLog.create({
                data: {
                    actorId: req.user!.sub,
                    action: 'STAFF_ACCESS_REVOKED',
                    entityType: 'User',
                    entityId: id,
                    metadata: { email: user.email },
                    ipAddress: req.ip,
                },
            });

            return user;
        });

        return res.json({ success: true, data: updated });
    } catch (err) {
        return next(err);
    }
});

// POST /api/v1/admin/staff/:id/grant — One-click restore access
staffAdminRouter.post('/:id/grant', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const id = String(req.params.id);

        const updated = await prisma.$transaction(async (tx) => {
            const user = await tx.user.update({
                where: { id },
                data: { isActive: true },
                select: { id: true, email: true, role: true, isActive: true },
            });

            await tx.auditLog.create({
                data: {
                    actorId: req.user!.sub,
                    action: 'STAFF_ACCESS_GRANTED',
                    entityType: 'User',
                    entityId: id,
                    metadata: { email: user.email },
                    ipAddress: req.ip,
                },
            });

            return user;
        });

        return res.json({ success: true, data: updated });
    } catch (err) {
        return next(err);
    }
});