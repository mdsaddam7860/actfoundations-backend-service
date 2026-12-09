import { Router, Request, Response, NextFunction } from 'express';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { requireAuth, requireRoles } from '../../middleware/auth';
import { revalidateStorefrontTags } from './fund-tag.service';

const prisma = new PrismaClient();

export const fundTagRouter = Router();
export const adminFundTagRouter = Router();

const createFundTagSchema = z.object({
    code: z
        .string()
        .trim()
        .min(2)
        .max(50)
        .regex(/^[A-Z0-9_]+$/, 'Code must be uppercase letters, numbers, and underscores'),
    slug: z
        .string()
        .trim()
        .min(2)
        .max(80)
        .regex(/^[a-z0-9-]+$/, 'Slug must be lowercase letters, numbers, and hyphens'),
    label: z.string().trim().min(1).max(100),
    description: z.string().trim().max(500).nullable().optional(),
    showInNav: z.boolean().optional().default(false),
    navHref: z.string().trim().max(255).nullable().optional(),
    sortOrder: z.number().int().optional().default(0),
    isZakatRingFenced: z.boolean().optional().default(false),
    requiresRitualProof: z.boolean().optional().default(false),
    defaultFcraPurposeCode: z.string().trim().max(64).nullable().optional(),
    badgeColor: z.string().trim().max(20).optional().default('#14532D'),
    isActive: z.boolean().optional().default(true),
});

const updateFundTagSchema = z.object({
    code: z
        .string()
        .trim()
        .transform((v) => v.toUpperCase())
        .pipe(z.string().regex(/^[A-Z0-9_]+$/, 'Code must match ^[A-Z0-9_]+$'))
        .optional(),
    slug: z
        .string()
        .trim()
        .transform((v) => v.toLowerCase())
        .pipe(z.string().regex(/^[a-z0-9-]+$/, 'Slug must match ^[a-z0-9-]+$'))
        .optional(),
    label: z.string().trim().min(1).max(60).optional(),
    description: z.string().trim().max(300).optional().nullable(),
    showInNav: z.boolean().optional(),
    navHref: z.string().trim().optional().nullable(),
    sortOrder: z.coerce.number().int().optional(),
    isZakatRingFenced: z.boolean().optional(),
    requiresRitualProof: z.boolean().optional(),
    defaultFcraPurposeCode: z.string().trim().optional().nullable(),
    badgeColor: z.string().trim().optional(),
    isActive: z.boolean().optional(),
});

// Public: GET /api/v1/fund-tags
fundTagRouter.get('/', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const navOnly = req.query.navOnly === 'true';
        const includeInactive = req.query.includeInactive === 'true';

        const where = {
            ...(includeInactive ? {} : { isActive: true }),
            ...(navOnly ? { isActive: true, showInNav: true } : {}),
        };

        const tags = await prisma.fundTagConfig.findMany({
            where,
            orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
        });

        return res.json({
            success: true,
            data: { fundTags: tags },
        });
    } catch (err) {
        return next(err);
    }
});



// Admin: POST /api/v1/admin/fund-tags
adminFundTagRouter.post('/', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const parsed = createFundTagSchema.safeParse(req.body);
        if (!parsed.success) {
            return res.status(400).json({
                error: 'Validation failed',
                details: parsed.error.flatten(),
            });
        }

        const data = parsed.data;
        const existing = await prisma.fundTagConfig.findFirst({
            where: {
                OR: [{ code: data.code }, { slug: data.slug }],
            },
        });

        if (existing) {
            return res.status(409).json({
                error: 'A fund tag with this code or slug already exists',
            });
        }

        const created = await prisma.fundTagConfig.create({
            data: {
                code: data.code,
                slug: data.slug,
                label: data.label,
                description: data.description ?? null,
                showInNav: data.showInNav,
                navHref: data.navHref ?? null,
                sortOrder: data.sortOrder,
                isZakatRingFenced: data.isZakatRingFenced,
                requiresRitualProof: data.requiresRitualProof,
                defaultFcraPurposeCode: data.defaultFcraPurposeCode ?? null,
                badgeColor: data.badgeColor,
                isSystemLocked: false,
                isActive: data.isActive,
            },
        });

        return res.status(201).json(created);
    } catch (err) {
        return next(err);
    }
});



// Admin: PATCH /api/v1/admin/fund-tags/:id
adminFundTagRouter.patch(
    '/:id',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'CAMPAIGN_MANAGER'),
    async (req: Request, res: Response, next: NextFunction) => {
        try {
            const rawId = req.params.id;
            const id = Array.isArray(rawId) ? rawId[0] : rawId;
            if (!id) {
                return res.status(400).json({
                    success: false,
                    error: { code: 'INVALID_ID', message: 'Invalid fund tag ID' },
                });
            }

            const bodyCode = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : undefined;
            const bodySlug = typeof req.body?.slug === 'string' ? req.body.slug.trim().toLowerCase() : undefined;

            const existing =
                (await prisma.fundTagConfig.findUnique({ where: { id } })) ??
                (await prisma.fundTagConfig.findUnique({ where: { code: id.toUpperCase() } })) ??
                (bodyCode ? await prisma.fundTagConfig.findUnique({ where: { code: bodyCode } }) : null) ??
                (bodySlug ? await prisma.fundTagConfig.findUnique({ where: { slug: bodySlug } }) : null);

            if (!existing) {
                return res.status(404).json({
                    success: false,
                    error: { code: 'FUND_TAG_NOT_FOUND', message: 'Fund tag not found' },
                });
            }

            const parsed = updateFundTagSchema.safeParse(req.body);
            if (!parsed.success) {
                return res.status(400).json({
                    success: false,
                    error: {
                        code: 'VALIDATION_ERROR',
                        message: 'Validation failed',
                        details: parsed.error.flatten(),
                    },
                });
            }

            const data = parsed.data;

            if (existing.isSystemLocked && data.code && data.code !== existing.code) {
                return res.status(400).json({
                    success: false,
                    error: {
                        code: 'FUND_TAG_LOCKED',
                        message: `Cannot change code of system-locked tag ${existing.code}`,
                    },
                });
            }

            if ((data.code && data.code !== existing.code) || (data.slug && data.slug !== existing.slug)) {
                const conflict = await prisma.fundTagConfig.findFirst({
                    where: {
                        id: { not: existing.id },
                        OR: [
                            ...(data.code ? [{ code: data.code }] : []),
                            ...(data.slug ? [{ slug: data.slug }] : []),
                        ],
                    },
                });
                if (conflict) {
                    return res.status(409).json({
                        success: false,
                        error: {
                            code: 'FUND_TAG_CONFLICT',
                            message: 'Another fund tag already uses this code or slug',
                        },
                    });
                }
            }

            const updated = await prisma.fundTagConfig.update({
                where: { id: existing.id },
                data: {
                    ...(data.code !== undefined ? { code: data.code } : {}),
                    ...(data.slug !== undefined ? { slug: data.slug } : {}),
                    ...(data.label !== undefined ? { label: data.label } : {}),
                    ...(data.description !== undefined ? { description: data.description || null } : {}),
                    ...(data.showInNav !== undefined ? { showInNav: data.showInNav } : {}),
                    ...(data.navHref !== undefined ? { navHref: data.navHref || null } : {}),
                    ...(data.sortOrder !== undefined ? { sortOrder: data.sortOrder } : {}),
                    ...(data.isZakatRingFenced !== undefined ? { isZakatRingFenced: data.isZakatRingFenced } : {}),
                    ...(data.requiresRitualProof !== undefined ? { requiresRitualProof: data.requiresRitualProof } : {}),
                    ...(data.defaultFcraPurposeCode !== undefined
                        ? { defaultFcraPurposeCode: data.defaultFcraPurposeCode || null }
                        : {}),
                    ...(data.badgeColor !== undefined ? { badgeColor: data.badgeColor } : {}),
                    ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
                },
            });

            await revalidateStorefrontTags(['fund-tags']);

            return res.json({ success: true, data: updated });
        } catch (err) {
            return next(err);
        }
    }
);

// Admin: DELETE /api/v1/admin/fund-tags/:id
adminFundTagRouter.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const rawId = req.params.id;
        const id = Array.isArray(rawId) ? rawId[0] : rawId;
        if (!id) {
            return res.status(400).json({ error: 'Invalid fund tag ID' });
        }

        const existing =
            (await prisma.fundTagConfig.findUnique({ where: { id } })) ??
            (await prisma.fundTagConfig.findUnique({ where: { code: id.toUpperCase() } }));
        if (!existing) {
            return res.status(404).json({ error: 'Fund tag not found' });
        }

        if (existing.isSystemLocked) {
            return res.status(400).json({
                error: `Fund tag "${existing.code}" is system-locked and cannot be deleted`,
            });
        }

        const [causeCount, lineItemCount] = await Promise.all([
            prisma.cause.count({ where: { fundTag: existing.code } }),
            prisma.donationLineItem.count({ where: { fundTag: existing.code } }),
        ]);

        if (causeCount > 0 || lineItemCount > 0) {
            const disabled = await prisma.fundTagConfig.update({
                where: { id },
                data: {
                    isActive: false,
                    showInNav: false,
                },
            });
            return res.json({
                deleted: false,
                softDisabled: true,
                fundTag: disabled,
                message: `Tag is referenced by ${causeCount} cause(s) and ${lineItemCount} donation item(s); deactivated instead of hard-deleting.`,
            });
        }

        await prisma.fundTagConfig.delete({ where: { id } });
        return res.json({ deleted: true, id });
    } catch (err) {
        return next(err);
    }
});