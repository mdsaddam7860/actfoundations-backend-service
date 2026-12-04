import crypto from 'crypto';
import Razorpay from 'razorpay';
import { env } from '../config/env';

export const razorpay = new Razorpay({
  key_id: env.RAZORPAY_KEY_ID,
  key_secret: env.RAZORPAY_KEY_SECRET,
});

export async function createRazorpayOrder(params: {
  amountMinor: number;
  receipt: string;
}) {
  const order = await razorpay.orders.create({
    amount: params.amountMinor,
    currency: 'INR',
    receipt: params.receipt,
    notes: { publicRef: params.receipt },
  });
  return {
    gatewayOrderId: order.id,
    gatewaySubId: undefined,
    clientSecret: order.id,
  };
}

export function verifyRazorpayWebhookSignature(rawBody: Buffer, signature: string): boolean {
  const expected = crypto
    .createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET)
    .update(rawBody)
    .digest('hex');
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
}
