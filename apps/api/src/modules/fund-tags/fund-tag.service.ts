import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { AppError } from '../../middleware/errorHandler';

export async function assertActiveFundTag(code: string, stage: string) {
    const normalized = code.trim().toUpperCase();
    if (!normalized) {
        throw new AppError(400, 'fundTag is required', 'INVALID_FUND_TAG', undefined, stage);
    }

    const tag = await prisma.fundTagConfig.findFirst({
        where: { code: normalized, isActive: true },
    });

    if (!tag) {
        throw new AppError(
            422,
            `Invalid or inactive fundTag "${normalized}"`,
            'INVALID_FUND_TAG',
            { fundTag: normalized },
            stage
        );
    }

    return tag;
}

export async function revalidateStorefrontTags(tags: string[] = ['fund-tags']) {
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
            body: JSON.stringify({ tags }),
        });
    } catch (err) {
        console.warn('[ISR Revalidate] Failed to notify storefront:', err);
    }
}