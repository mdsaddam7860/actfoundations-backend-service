import { Router } from 'express';
import { prisma } from '../../config/prisma';
import { verifyStripeWebhook } from '../../services/stripe.service';
import { verifyRazorpayWebhookSignature } from '../../services/razorpay.service';
import { postPaymentQueue } from '../../workers/queues';

export const webhookRouter = Router();

async function finalizePaidOrder(gatewayOrderId: string, gatewayPaymentId: string) {
  const order = await prisma.donationOrder.findUnique({
    where: { gatewayOrderId },
    include: { lineItems: true, complianceRecord: true },
  });
  if (!order || order.paymentStatus === 'PAID') return;

  const fy = `${new Date().getFullYear()}-${String((new Date().getFullYear() + 1) % 100).padStart(2, '0')}`;
  const serial = `ACT/${fy}/${order.publicRef.slice(-6)}`;

  await prisma.$transaction(async (tx) => {
    await tx.donationOrder.update({
      where: { id: order.id },
      data: { paymentStatus: 'PAID', gatewayPaymentId, paidAt: new Date() },
    });

    for (const item of order.lineItems) {
      if (item.slotsReserved > 0) {
        await tx.cause.update({
          where: { id: item.causeId },
          data: { soldSlots: { increment: item.slotsReserved } },
        });
      }
    }

    if (order.fundraiserId) {
      await tx.peerFundraiser.update({
        where: { id: order.fundraiserId },
        data: { raisedMinor: { increment: order.totalMinor } },
      });
    }

    if (order.complianceRecord) {
      await tx.complianceRecord.update({
        where: { id: order.complianceRecord.id },
        data: { receiptSerialNumber: serial },
      });
    }
  });

  await postPaymentQueue.add('finalize-order', { orderId: order.id }, { attempts: 3, backoff: { type: 'exponential', delay: 5000 } });
}

webhookRouter.post('/stripe', async (req, res) => {
  try {
    const sig = req.headers['stripe-signature'] as string;
    const event = verifyStripeWebhook(req.body as Buffer, sig);
    if (event.type === 'payment_intent.succeeded') {
      const pi = event.data.object as any;
      await finalizePaidOrder(pi.id, pi.latest_charge || pi.id);
    }
    return res.json({ received: true });
  } catch (err: any) {
    return res.status(400).json({ error: `Stripe webhook verification failed: ${err.message}` });
  }
});

webhookRouter.post('/razorpay', async (req, res) => {
  try {
    const sig = req.headers['x-razorpay-signature'] as string;
    if (!sig || !verifyRazorpayWebhookSignature(req.body as Buffer, sig)) {
      return res.status(400).json({ error: 'Invalid Razorpay signature' });
    }
    const payload = JSON.parse((req.body as Buffer).toString('utf8'));
    if (payload.event === 'payment.captured') {
      const entity = payload.payload.payment.entity;
      await finalizePaidOrder(entity.order_id, entity.id);
    }
    return res.json({ received: true });
  } catch (err: any) {
    return res.status(400).json({ error: `Razorpay webhook error: ${err.message}` });
  }
});
