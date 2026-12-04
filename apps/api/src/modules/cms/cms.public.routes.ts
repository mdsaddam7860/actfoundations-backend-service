import { Router } from 'express';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { getNisabThresholds } from '../../services/nisab.service';

export const publicCmsRouter = Router();

publicCmsRouter.get('/pages/:slug', async (req, res, next) => {
  try {
    const page = await prisma.cmsPage.findFirst({ where: { slug: req.params.slug, isPublished: true } });
    if (!page) return res.status(404).json({ success: false, error: { code: 'PAGE_NOT_FOUND', message: 'CMS page not found' } });
    return res.json({ success: true, data: page });
  } catch (e) {
    next(e);
  }
});

publicCmsRouter.get('/stories', async (_req, res, next) => {
  try {
    const stories = await prisma.impactStory.findMany({ where: { isPublished: true }, orderBy: { publishedAt: 'desc' }, take: 30 });
    return res.json({ success: true, data: stories });
  } catch (e) {
    next(e);
  }
});

publicCmsRouter.get('/transparency/summary', async (req, res, next) => {
  try {
    const fiscalYear = String(req.query.fy || '2026-2027');
    const [fcraAdmin, fcraProgram, totalPaid] = await Promise.all([
      prisma.expenseLedger.aggregate({ where: { fiscalYear, isFcraAccount: true, isAdminExpense: true }, _sum: { amountInrMinor: true } }),
      prisma.expenseLedger.aggregate({ where: { fiscalYear, isFcraAccount: true, isAdminExpense: false }, _sum: { amountInrMinor: true } }),
      prisma.donationOrder.aggregate({ where: { paymentStatus: 'PAID' }, _sum: { inrEquivalentMinor: true }, _count: true }),
    ]);

    const adminMinor = fcraAdmin._sum.amountInrMinor || 0;
    const programMinor = fcraProgram._sum.amountInrMinor || 0;
    const totalSpend = adminMinor + programMinor;
    const adminRatioPct = totalSpend > 0 ? Number(((adminMinor / totalSpend) * 100).toFixed(2)) : 0;

    return res.json({
      success: true,
      data: {
        fiscalYear,
        fcraAdminExpenseRatioPct: adminRatioPct,
        fcraAdminCapPct: 20,
        isWithinFcraCap: adminRatioPct <= 20,
        directExecutionOnly: true,
        totalDonationsInrMinor: totalPaid._sum.inrEquivalentMinor || 0,
        totalDonationsCount: totalPaid._count,
      },
    });
  } catch (e) {
    next(e);
  }
});

publicCmsRouter.get('/config/tracking', (_req, res) => {
  return res.json({
    success: true,
    data: {
      metaPixelId: env.META_PIXEL_ID || null,
      metaGraphApiVersion: env.META_GRAPH_API_VERSION,
      supportedCurrencies: ['USD', 'GBP', 'EUR', 'AED', 'SAR', 'MYR', 'INR'],
    },
  });
});

publicCmsRouter.get('/config/nisab', async (_req, res, next) => {
  try {
    const nisab = await getNisabThresholds();
    return res.json({ success: true, data: nisab });
  } catch (e) {
    next(e);
  }
});
