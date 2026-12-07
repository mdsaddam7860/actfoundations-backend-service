import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { AppError } from '../../middleware/errorHandler';
import { requireAuth, requireRoles } from '../../middleware/auth';


export const publicFundTagRouter = Router();
export const adminFundTagRouter = Router();

async function revalidateStorefrontFundTags() {
    const baseUrl = env.PUBLIC_WEB_URL?.replace(/\/$/, '');
    const secret = process.env.REVALIDATE_SECRET;
    if (!baseUrl || !secret) return;

    try {
        await fetch(`${baseUrl}/api/revalidate`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-revalidate-secret': secret,
            },
            body: JSON.stringify({ tags: ['fund-tags'] }),
        });
    } catch (err) {
        console.warn('[ISR Revalidate] Failed to notify storefront for fund-tags:', err);
    }
}

const createFundTagSchema = z.object({
    code: z.string().trim().regex(/^[A-Z0-9_]+$/, 'Code must match ^[A-Z0-9_]+$'),
    slug: z.string().trim().regex(/^[a-z0-9-]+$/, 'Slug must match ^[a-z0-9-]+$'),
    label: z.string().trim().min(1).max(60),
    description: z.string().trim().max(300).optional().nullable(),
    showInNav: z.boolean().default(false),
    navHref: z.string().trim().optional().nullable(),
    sortOrder: z.number().int().default(0),
    isZakatRingFenced: z.boolean().default(false),
    requiresRitualProof: z.boolean().default(false),
    defaultFcraPurposeCode: z.string().trim().optional().nullable(),
    badgeColor: z.string().trim().default('#14532D'),
    isSystemLocked: z.boolean().default(false),
    isActive: z.boolean().default(true),
});

const updateFundTagSchema = z.object({
    code: z.string().trim().regex(/^[A-Z0-9_]+$/).optional(),
    slug: z.string().trim().regex(/^[a-z0-9-]+$/).optional(),
    label: z.string().trim().min(1).max(60).optional(),
    description: z.string().trim().max(300).optional().nullable(),
    showInNav: z.boolean().optional(),
    navHref: z.string().trim().optional().nullable(),
    sortOrder: z.number().int().optional(),
    isZakatRingFenced: z.boolean().optional(),
    requiresRitualProof: z.boolean().optional(),
    defaultFcraPurposeCode: z.string().trim().optional().nullable(),
    badgeColor: z.string().trim().optional(),
    isActive: z.boolean().optional(),
});

// GET /api/v1/fund-tags
publicFundTagRouter.get('/', async (req, res, next) => {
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

        return res.json({ success: true, data: { fundTags: tags } });
    } catch (err) {
        next(err);
    }
});

// POST /api/v1/admin/fund-tags
adminFundTagRouter.post(
    '/',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'CAMPAIGN_MANAGER'),
    async (req, res, next) => {
        try {
            const parsed = createFundTagSchema.safeParse(req.body);
            if (!parsed.success) {
                throw new AppError(400, 'Invalid fund tag payload', 'VALIDATION_ERROR', parsed.error.flatten(), 'fund-tag.create');
            }

            const existing = await prisma.fundTagConfig.findFirst({
                where: { OR: [{ code: parsed.data.code }, { slug: parsed.data.slug }] },
            });
            if (existing) {
                throw new AppError(409, 'A fund tag with this code or slug already exists', 'FUND_TAG_CONFLICT', undefined, 'fund-tag.create');
            }

            const created = await prisma.fundTagConfig.create({ data: parsed.data });
            await revalidateStorefrontFundTags();
            return res.status(201).json({ success: true, data: created });
        } catch (err) {
            next(err);
        }
    }
);

// PATCH /api/v1/admin/fund-tags/:id
adminFundTagRouter.patch(
    '/:id',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'CAMPAIGN_MANAGER'),
    async (req, res, next) => {
        try {
            const id = String(req.params.id);
            const existing = await prisma.fundTagConfig.findUnique({ where: { id } });
            if (!existing) {
                throw new AppError(404, `Fund tag not found: ${id}`, 'FUND_TAG_NOT_FOUND', undefined, 'fund-tag.update');
            }

            const parsed = updateFundTagSchema.safeParse(req.body);
            if (!parsed.success) {
                throw new AppError(400, 'Invalid fund tag update payload', 'VALIDATION_ERROR', parsed.error.flatten(), 'fund-tag.update');
            }

            if (existing.isSystemLocked && parsed.data.code && parsed.data.code !== existing.code) {
                throw new AppError(
                    400,
                    `Cannot modify code of system-locked fund tag "${existing.code}"`,
                    'FUND_TAG_LOCKED',
                    { id, code: existing.code },
                    'fund-tag.update'
                );
            }

            const updated = await prisma.fundTagConfig.update({
                where: { id },
                data: parsed.data,
            });

            await revalidateStorefrontFundTags();
            return res.json({ success: true, data: updated });
        } catch (err) {
            next(err);
        }
    }
);

// DELETE /api/v1/admin/fund-tags/:id
adminFundTagRouter.delete(
    '/:id',
    requireAuth,
    requireRoles('SUPER_ADMIN'),
    async (req, res, next) => {
        try {
            const id = String(req.params.id);
            const tag = await prisma.fundTagConfig.findUnique({ where: { id } });
            if (!tag) {
                throw new AppError(404, `Fund tag not found: ${id}`, 'FUND_TAG_NOT_FOUND', undefined, 'fund-tag.delete');
            }

            if (tag.isSystemLocked) {
                throw new AppError(
                    400,
                    `System-locked fund tag "${tag.code}" cannot be deleted`,
                    'FUND_TAG_LOCKED',
                    { id, code: tag.code },
                    'fund-tag.delete'
                );
            }

            const [causeCount, lineItemCount] = await Promise.all([
                prisma.cause.count({ where: { fundTag: tag.code } }),
                prisma.donationLineItem.count({ where: { fundTag: tag.code } }),
            ]);

            if (causeCount > 0 || lineItemCount > 0) {
                const disabled = await prisma.fundTagConfig.update({
                    where: { id },
                    data: { isActive: false, showInNav: false },
                });
                await revalidateStorefrontFundTags();
                return res.json({
                    success: true,
                    data: {
                        id,
                        deleted: false,
                        softDisabled: true,
                        references: { causes: causeCount, lineItems: lineItemCount },
                        tag: disabled,
                    },
                });
            }

            await prisma.fundTagConfig.delete({ where: { id } });
            await revalidateStorefrontFundTags();
            return res.json({ success: true, data: { id, deleted: true, softDisabled: false } });
        } catch (err) {
            next(err);
        }
    }
);