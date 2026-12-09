import { Queue, Worker } from 'bullmq';
import { bullRedis } from '../config/redis';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import { generateDonationReceiptPdf } from '../services/pdf-receipt.service';
import {
  sendDonationReceiptEmail,
  sendProofNotificationEmail,
  sendAbandonedCheckoutEmail,
} from '../services/email.service';
import {
  sendOrderConfirmationWhatsApp,
  sendProofMediaWhatsApp,
  sendAbandonedCheckoutWhatsApp,
} from '../services/whatsapp.service';
import { sendMetaCapiEvent } from '../services/meta-capi.service';

export const postPaymentQueue = new Queue('post-payment', { connection: bullRedis as any });
export const proofDispatchQueue = new Queue('proof-dispatch', { connection: bullRedis as any });
export const abandonedCheckoutQueue = new Queue('abandoned-checkout', { connection: bullRedis as any });

export function startWorkers() {
  new Worker(
    'post-payment',
    async (job) => {
      const { orderId } = job.data as { orderId: string };
      const order = await prisma.donationOrder.findUnique({
        where: { id: orderId },
        include: { lineItems: { include: { cause: true } }, complianceRecord: true },
      });
      if (!order) return;

      const pdfBuffer = await generateDonationReceiptPdf(order);
      await sendDonationReceiptEmail({
        to: order.donorEmail,
        donorName: order.donorFirstName,
        publicRef: order.publicRef,
        pdfBuffer,
      });

      if (order.donorPhone) {
        await sendOrderConfirmationWhatsApp({
          phone: order.donorPhone,
          donorName: order.donorFirstName,
          publicRef: order.publicRef,
          amountFormatted: `${order.currency} ${(order.totalMinor / 100).toFixed(2)}`,
        });
      }

      await sendMetaCapiEvent({
        eventName: 'Donate',
        eventId: order.metaEventId,
        order,
        countryIso2: order.complianceRecord?.donorCountry,
        sourceUrl: `${env.PUBLIC_WEB_URL}/track?ref=${order.publicRef}`,
      });
    },
    { connection: bullRedis as any }
  );

  new Worker(
    'proof-dispatch',
    async (job) => {
      const { fulfillmentId } = job.data as { fulfillmentId: string };
      const fulfillment = await prisma.ritualFulfillment.findUnique({
        where: { id: fulfillmentId },
        include: { lineItem: { include: { cause: true, order: true } } },
      });
      if (!fulfillment) return;

      const order = fulfillment.lineItem.order;
      const causeTitle = fulfillment.lineItem.cause.title;
      const waMedia = fulfillment.whatsappMediaUrls[0] || fulfillment.proofMediaUrls[0];

      if (order.donorPhone && waMedia) {
        await sendProofMediaWhatsApp({
          phone: order.donorPhone,
          donorName: order.donorFirstName,
          causeTitle,
          publicRef: order.publicRef,
          compressedMediaUrl: waMedia,
          isVideo: waMedia.endsWith('.mp4'),
        });
      }

      await sendProofNotificationEmail({
        to: order.donorEmail,
        donorName: order.donorFirstName,
        causeTitle,
        publicRef: order.publicRef,
        mediaUrls: fulfillment.proofMediaUrls,
      });

      await prisma.ritualFulfillment.update({
        where: { id: fulfillment.id },
        data: { status: 'PROOF_SENT', proofSentAt: new Date(), whatsappDispatchStatus: 'SENT', emailDispatchStatus: 'SENT' },
      });
    },
    { connection: bullRedis as any }
  );

  new Worker(
    'abandoned-checkout',
    async (job) => {
      const { orderId } = job.data as { orderId: string };
      const order = await prisma.donationOrder.findUnique({ where: { id: orderId } });
      if (!order || order.paymentStatus !== 'PENDING') return;

      const resumeUrl = `${env.PUBLIC_WEB_URL}/track?ref=${order.publicRef}`;
      if (order.donorPhone) {
        await sendAbandonedCheckoutWhatsApp({
          phone: order.donorPhone,
          donorName: order.donorFirstName,
          publicRef: order.publicRef,
          resumeUrl,
        });
      }
      await sendAbandonedCheckoutEmail({
        to: order.donorEmail,
        donorName: order.donorFirstName,
        publicRef: order.publicRef,
        resumeUrl,
      });
    },
    { connection: bullRedis as any }
  );
}
