import { Router } from 'express';
import { prisma } from '../../config/prisma';
import { requireAuth } from '../../middleware/auth';
import { generateDonationReceiptPdf, generateAnnualStatementPdf } from '../../services/pdf-receipt.service';
import { sendDonationReceiptEmail } from '../../services/email.service';
import { stripe } from '../../services/stripe.service';

export const donorPortalRouter = Router();
donorPortalRouter.use(requireAuth);

donorPortalRouter.get('/donations', async (req, res, next) => {
  try {
    const donations = await prisma.donationOrder.findMany({
      where: { donorEmail: req.user!.email.toLowerCase() },
      include: {
        lineItems: { include: { cause: { select: { title: true, slug: true } }, fulfillment: true } },
        complianceRecord: { select: { receiptSerialNumber: true, is80gEligible: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ success: true, data: donations });
  } catch (e) {
    next(e);
  }
});

donorPortalRouter.get('/donations/:publicRef/receipt', async (req, res, next) => {
  try {
    const order = await prisma.donationOrder.findFirst({
      where: { publicRef: req.params.publicRef, donorEmail: req.user!.email.toLowerCase(), paymentStatus: 'PAID' },
      include: { lineItems: { include: { cause: true } }, complianceRecord: true },
    });
    if (!order) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Receipt not found' } });

    const pdf = await generateDonationReceiptPdf(order);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="ActFoundations-${order.publicRef}.pdf"`);
    return res.send(pdf);
  } catch (e) {
    next(e);
  }
});

donorPortalRouter.post('/donations/:publicRef/receipt/resend', async (req, res, next) => {
  try {
    const order = await prisma.donationOrder.findFirst({
      where: { publicRef: req.params.publicRef, donorEmail: req.user!.email.toLowerCase(), paymentStatus: 'PAID' },
      include: { lineItems: { include: { cause: true } }, complianceRecord: true },
    });
    if (!order) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Order not found' } });

    const pdfBuffer = await generateDonationReceiptPdf(order);
    await sendDonationReceiptEmail({ to: order.donorEmail, donorName: order.donorFirstName, publicRef: order.publicRef, pdfBuffer });
    return res.json({ success: true, data: { resent: true } });
  } catch (e) {
    next(e);
  }
});

donorPortalRouter.get('/statements/annual', async (req, res, next) => {
  try {
    const fy = String(req.query.fy || '2026-2027');
    const [startYr, endYr] = fy.split('-').map(Number);
    const startDate = new Date(Date.UTC(startYr || 2026, 3, 1, 0, 0, 0));
    const endDate = new Date(Date.UTC(endYr || 2027, 2, 31, 23, 59, 59));

    const orders = await prisma.donationOrder.findMany({
      where: {
        donorEmail: req.user!.email.toLowerCase(),
        paymentStatus: 'PAID',
        paidAt: { gte: startDate, lte: endDate },
      },
      include: { lineItems: { include: { cause: true } }, complianceRecord: true },
      orderBy: { paidAt: 'asc' },
    });

    const donorName = orders[0] ? `${orders[0].donorFirstName} ${orders[0].donorLastName}` : req.user!.email;
    const pdf = await generateAnnualStatementPdf({ donorEmail: req.user!.email, donorName, fiscalYear: fy, orders });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="ActFoundations-Annual-Statement-FY${fy}.pdf"`);
    return res.send(pdf);
  } catch (e) {
    next(e);
  }
});

donorPortalRouter.get('/subscriptions', async (req, res, next) => {
  try {
    const subs = await prisma.donationOrder.findMany({
      where: { donorEmail: req.user!.email.toLowerCase(), isRecurring: true, gatewaySubId: { not: null } },
      include: { lineItems: { include: { cause: { select: { title: true, slug: true } } } } },
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ success: true, data: subs });
  } catch (e) {
    next(e);
  }
});

donorPortalRouter.post('/subscriptions/:subId/cancel', async (req, res, next) => {
  try {
    const order = await prisma.donationOrder.findFirst({
      where: { gatewaySubId: req.params.subId, donorEmail: req.user!.email.toLowerCase() },
    });
    if (!order) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Subscription not found' } });
    await stripe.subscriptions.cancel(req.params.subId);
    return res.json({ success: true, data: { subscriptionId: req.params.subId, status: 'canceled' } });
  } catch (e) {
    next(e);
  }
});
