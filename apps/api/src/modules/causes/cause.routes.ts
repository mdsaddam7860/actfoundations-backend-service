import { Router } from 'express';
import { prisma } from '../../config/prisma';
import { getAllFxRates } from '../../services/fx.service';

export const causeRouter = Router();

causeRouter.get('/', async (req, res, next) => {
  try {
    const { category, fundTag, state } = req.query;
    const causes = await prisma.cause.findMany({
      where: {
        isPublished: true,
        ...(category ? { category: category as any } : {}),
        ...(fundTag ? { fundTag: fundTag as any } : {}),
        ...(state ? { targetIndianState: String(state) } : {}),
      },
      include: { tiers: { where: { isActive: true }, orderBy: { sortOrder: 'asc' } } },
      orderBy: { createdAt: 'asc' },
    });
    const fxRates = await getAllFxRates();
    return res.json({ success: true, data: { causes, fxRates } });
  } catch (e) {
    next(e);
  }
});

causeRouter.get('/:slug', async (req, res, next) => {
  try {
    const cause = await prisma.cause.findFirst({
      where: { slug: req.params.slug, isPublished: true },
      include: { tiers: { where: { isActive: true }, orderBy: { sortOrder: 'asc' } } },
    });
    if (!cause) {
      return res.status(404).json({ success: false, error: { code: 'CAUSE_NOT_FOUND', message: 'Cause not found' } });
    }
    const remainingSlots = cause.maxSlotCapacity !== null ? Math.max(0, cause.maxSlotCapacity - cause.soldSlots) : null;
    const isCutoffPassed = cause.istCutoffAt ? new Date() > cause.istCutoffAt : false;
    return res.json({ success: true, data: { ...cause, remainingSlots, isCutoffPassed } });
  } catch (e) {
    next(e);
  }
});
