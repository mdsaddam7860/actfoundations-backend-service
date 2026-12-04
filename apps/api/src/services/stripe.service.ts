import Stripe from 'stripe';
import { Currency } from '@prisma/client';
import { env } from '../config/env';

export const stripe = new Stripe(env.STRIPE_SECRET_KEY, {
  apiVersion: '2024-11-20.acacia' as any,
});

export async function createStripeIntent(params: {
  amountMinor: number;
  currency: Currency;
  publicRef: string;
  donorEmail: string;
  isRecurring: boolean;
}) {
  if (params.isRecurring) {
    const customer = await stripe.customers.create({ email: params.donorEmail });
    const product = await stripe.products.create({ name: `Act Foundations Monthly Giving (${params.publicRef})` });
    const price = await stripe.prices.create({
      unit_amount: params.amountMinor,
      currency: params.currency.toLowerCase(),
      recurring: { interval: 'month' },
      product: product.id,
    });
    const sub = await stripe.subscriptions.create({
      customer: customer.id,
      items: [{ price: price.id }],
      payment_behavior: 'default_incomplete',
      expand: ['latest_invoice.payment_intent'],
      metadata: { publicRef: params.publicRef },
    });
    const pi = (sub.latest_invoice as any)?.payment_intent as Stripe.PaymentIntent;
    return {
      gatewayOrderId: pi.id,
      gatewaySubId: sub.id,
      clientSecret: pi.client_secret,
    };
  }

  const intent = await stripe.paymentIntents.create({
    amount: params.amountMinor,
    currency: params.currency.toLowerCase(),
    receipt_email: params.donorEmail,
    automatic_payment_methods: { enabled: true },
    metadata: { publicRef: params.publicRef },
  });

  return {
    gatewayOrderId: intent.id,
    gatewaySubId: undefined,
    clientSecret: intent.client_secret,
  };
}

export function verifyStripeWebhook(rawBody: Buffer, signature: string): Stripe.Event {
  return stripe.webhooks.constructEvent(rawBody, signature, env.STRIPE_WEBHOOK_SECRET);
}
