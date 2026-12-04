import { Router } from 'express';
import { z } from 'zod';
import { Currency } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { requireAuth } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';

export const fundraiserRouter = Router();

const createFundraiserSchema = z.object({
  causeId: z.string().min(1),
  title: z.string().min(4).max(140),
  inMemoryOf: z.string().max(120).optional(),
  story: z.string().min(20).max(4000),
  goalCurrency: z.nativeEnum(Currency).default('USD'),
  goalMinor: z.number().int().min(1000),
});

fundraiserRouter.post('/', requireAuth, validateBody(createFundraiserSchema), async (req, res, next) => {
  try {
    const slugBase = req.body.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const slug = `${slugBase}-${Date.now().toString(36).slice(-4)}`;
    const fundraiser = await prisma.peerFundraiser.create({
      data: {
        ...req.body,
        slug,
        creatorId: req.user!.sub,
      },
      include: { cause: true },
    });
    return res.status(201).json({ success: true, data: fundraiser });
  } catch (e) {
    next(e);
  }
});

fundraiserRouter.get('/:slug', async (req, res, next) => {
  try {
    const fundraiser = await prisma.peerFundraiser.findFirst({
      where: { slug: req.params.slug, isActive: true, isApproved: true },
      include: {
        cause: { include: { tiers: { where: { isActive: true } } } },
        creator: { select: { firstName: true, lastName: true } },
        donations: {
          where: { paymentStatus: 'PAID' },
          select: { id: true, donorFirstName: true, isAnonymous: true, currency: true, totalMinor: true, paidAt: true },
          orderBy: { paidAt: 'desc' },
          take: 25,
        },
      },
    });
    if (!fundraiser) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Fundraiser not found' } });
    }
    return res.json({ success: true, data: fundraiser });
  } catch (e) {
    next(e);
  }
});
