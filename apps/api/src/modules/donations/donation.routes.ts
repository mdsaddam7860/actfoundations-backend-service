import { Router } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { Currency, PaymentGateway } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { validateBody } from '../../middleware/validate';
import { getFxRateToInr } from '../../services/fx.service';
import { createStripeIntent } from '../../services/stripe.service';
import { createRazorpayOrder } from '../../services/razorpay.service';
import { abandonedCheckoutQueue } from '../../workers/queues';

export const donationRouter = Router();

export const createIntentSchema = z.object({
  idempotencyKey: z.string().min(16).max(128).optional(),
  currency: z.nativeEnum(Currency),
  isRecurring: z.boolean().default(false),
  isAnonymous: z.boolean().default(false),
  fundraiserSlug: z.string().optional(),
  donor: z.object({
    email: z.string().email(),
    phone: z.string().optional(),
    firstName: z.string().min(1),
    lastName: z.string().min(1),
    nationality: z.string().length(2),
    country: z.string().length(2),
    address: z.string().optional(),
    pan: z.string().optional(),
  }),
  attribution: z.object({
    metaEventId: z.string().min(8),
    fbp: z.string().optional(),
    fbc: z.string().optional(),
    fbclid: z.string().optional(),
    utmSource: z.string().optional(),
    utmMedium: z.string().optional(),
    utmCampaign: z.string().optional(),
    utmContent: z.string().optional(),
    utmTerm: z.string().optional(),
    marketingConsent: z.boolean().default(false),
  }),
  items: z
    .array(
      z.object({
        causeId: z.string(),
        tierId: z.string().optional(),
        quantity: z.number().int().min(1).max(50),
        customUnitMinor: z.number().int().positive().optional(),
        ritual: z
          .object({
            beneficiaryNamesForDua: z.array(z.string().min(1)).default([]),
            animalOrShareOption: z.string().optional(),
            preferredIndianState: z.string().optional(),
            specialInstructions: z.string().max(500).optional(),
          })
          .optional(),
      })
    )
    .min(1),
});

donationRouter.post('/intent', validateBody(createIntentSchema), async (req, res, next) => {
  try {
    const idempotencyKey = (req.headers['idempotency-key'] as string) || req.body.idempotencyKey;
    if (!idempotencyKey) {
      return res.status(400).json({ success: false, error: { code: 'MISSING_IDEMPOTENCY_KEY', message: 'Idempotency-Key header is required' } });
    }

    const existing = await prisma.donationOrder.findUnique({ where: { idempotencyKey }, include: { lineItems: true } });
    if (existing) {
      return res.status(200).json({ success: true, data: { order: existing, reused: true } });
    }

    const input = req.body as z.infer<typeof createIntentSchema>;
    const causeIds = [...new Set(input.items.map((i) => i.causeId))];
    const causes = await prisma.cause.findMany({ where: { id: { in: causeIds }, isPublished: true }, include: { tiers: true } });
    const causeMap = new Map(causes.map((c) => [c.id, c]));

    const nowUtc = new Date();
    let totalMinor = 0;

    const preparedItems = input.items.map((item) => {
      const cause = causeMap.get(item.causeId);
      if (!cause) throw new Error(`Cause not found: ${item.causeId}`);
      if (cause.istCutoffAt && nowUtc > cause.istCutoffAt) {
        throw new Error(`IST cutoff passed for ${cause.title}`);
      }

      let unitMinor = item.customUnitMinor;
      let slotsNeeded = 0;
      if (item.tierId) {
        const tier = cause.tiers.find((t) => t.id === item.tierId && t.isActive);
        if (!tier) throw new Error(`Invalid tier for ${cause.title}`);
        const prices = tier.pricesMinor as Record<string, number>;
        unitMinor = prices[input.currency];
        if (!unitMinor) throw new Error(`Currency ${input.currency} unavailable for tier`);
        slotsNeeded = tier.slotsCost * item.quantity;
      }
      if (!unitMinor) throw new Error(`Amount required for ${cause.title}`);
      if (cause.maxSlotCapacity !== null && cause.soldSlots + slotsNeeded > cause.maxSlotCapacity) {
        throw new Error(`Insufficient slot capacity for ${cause.title}`);
      }

      const lineTotal = unitMinor * item.quantity;
      totalMinor += lineTotal;
      return { cause, tierId: item.tierId, quantity: item.quantity, unitMinor, lineTotal, slotsNeeded, ritual: item.ritual };
    });

    let fundraiserId: string | undefined;
    if (input.fundraiserSlug) {
      const fr = await prisma.peerFundraiser.findUnique({ where: { slug: input.fundraiserSlug } });
      if (fr) fundraiserId = fr.id;
    }

    const fxRateToInr = await getFxRateToInr(input.currency);
    const inrEquivalentMinor = Math.round(totalMinor * fxRateToInr);
    const gateway: PaymentGateway = input.currency === 'INR' && input.donor.nationality === 'IN' ? 'RAZORPAY' : 'STRIPE';
    const publicRef = `ACT-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const gw =
      gateway === 'STRIPE'
        ? await createStripeIntent({
            amountMinor: totalMinor,
            currency: input.currency,
            publicRef,
            donorEmail: input.donor.email,
            isRecurring: input.isRecurring,
          })
        : await createRazorpayOrder({ amountMinor: totalMinor, receipt: publicRef });

    const order = await prisma.donationOrder.create({
      data: {
        publicRef,
        idempotencyKey,
        fundraiserId,
        donorEmail: input.donor.email.toLowerCase(),
        donorPhone: input.donor.phone,
        donorFirstName: input.donor.firstName,
        donorLastName: input.donor.lastName,
        isAnonymous: input.isAnonymous,
        currency: input.currency,
        totalMinor,
        fxRateToInr,
        inrEquivalentMinor,
        gateway,
        gatewayOrderId: gw.gatewayOrderId,
        gatewaySubId: gw.gatewaySubId,
        isRecurring: input.isRecurring,
        metaEventId: input.attribution.metaEventId,
        fbp: input.attribution.fbp,
        fbc: input.attribution.fbc,
        fbclid: input.attribution.fbclid,
        utmSource: input.attribution.utmSource,
        utmMedium: input.attribution.utmMedium,
        utmCampaign: input.attribution.utmCampaign,
        utmContent: input.attribution.utmContent,
        utmTerm: input.attribution.utmTerm,
        marketingConsent: input.attribution.marketingConsent,
        clientIp: req.ip,
        clientUserAgent: req.headers['user-agent'],
        lineItems: {
          create: preparedItems.map((p) => ({
            causeId: p.cause.id,
            tierId: p.tierId,
            fundTag: p.cause.fundTag,
            quantity: p.quantity,
            unitAmountMinor: p.unitMinor,
            totalAmountMinor: p.lineTotal,
            slotsReserved: p.slotsNeeded,
            ...(p.cause.requiresRitualData
              ? {
                  fulfillment: {
                    create: {
                      beneficiaryNamesForDua: p.ritual?.beneficiaryNamesForDua ?? [],
                      animalOrShareOption: p.ritual?.animalOrShareOption,
                      preferredIndianState: p.ritual?.preferredIndianState ?? p.cause.targetIndianState,
                      specialInstructions: p.ritual?.specialInstructions,
                      status: 'QUEUED',
                    },
                  },
                }
              : {}),
          })),
        },
        complianceRecord: {
          create: {
            isForeignContribution: input.donor.nationality !== 'IN',
            donorNationality: input.donor.nationality,
            donorCountry: input.donor.country,
            donorAddress: input.donor.address,
            donorPan: input.donor.pan,
            fcraPurposeCodes: [...new Set(preparedItems.map((p) => p.cause.fcraPurposeCode))],
            targetIndianStates: [...new Set(preparedItems.map((p) => p.cause.targetIndianState))],
            exceeds50kInrThreshold: inrEquivalentMinor >= 5_000_000,
            is80gEligible: input.donor.nationality === 'IN' && preparedItems.every((p) => p.cause.is80gEligible),
          },
        },
      },
      include: { lineItems: { include: { fulfillment: true } } },
    });

    await abandonedCheckoutQueue.add('remind-pending', { orderId: order.id }, { delay: 60 * 60 * 1000, removeOnComplete: true }).catch(() => {});

    return res.status(201).json({
      success: true,
      data: {
        orderId: order.id,
        publicRef: order.publicRef,
        gateway,
        gatewayOrderId: gw.gatewayOrderId,
        clientSecret: gw.clientSecret,
        currency: order.currency,
        totalMinor: order.totalMinor,
        metaEventId: order.metaEventId,
      },
    });
  } catch (e) {
    next(e);
  }
});

donationRouter.get('/track', async (req, res, next) => {
  try {
    const ref = String(req.query.ref || '').trim();
    if (!ref) return res.status(400).json({ success: false, error: { code: 'MISSING_REF', message: 'Query parameter ref is required' } });

    const order = await prisma.donationOrder.findUnique({
      where: { publicRef: ref },
      select: {
        publicRef: true,
        paymentStatus: true,
        paidAt: true,
        currency: true,
        totalMinor: true,
        lineItems: {
          select: {
            id: true,
            fundTag: true,
            quantity: true,
            cause: { select: { title: true, slug: true, targetIndianState: true } },
            fulfillment: {
              select: {
                status: true,
                preferredIndianState: true,
                assignedDistrict: true,
                scheduledFor: true,
                executedAt: true,
                proofSentAt: true,
                proofMediaUrls: true,
              },
            },
          },
        },
      },
    });
    if (!order) return res.status(404).json({ success: false, error: { code: 'ORDER_NOT_FOUND', message: 'Donation reference not found' } });
    return res.json({ success: true, data: order });
  } catch (e) {
    next(e);
  }
});
