import { Router } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { Currency, PaymentGateway } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../middleware/errorHandler';
import { getFxRateToInr } from '../../services/fx.service';
import { createStripeIntent } from '../../services/stripe.service';
import { createRazorpayOrder } from '../../services/razorpay.service';
import { abandonedCheckoutQueue } from '../../workers/queues';
import { assertActiveFundTag } from '../fund-tags/fund-tag.service';

export const donationRouter = Router();

export const createIntentSchema = z.object({
  idempotencyKey: z.string().min(16).max(128).optional(),
  currency: z.nativeEnum(Currency),
  isRecurring: z.boolean().default(false),
  isAnonymous: z.boolean().default(false),
  fundraiserSlug: z.string().trim().optional(),
  donor: z.object({
    email: z.string().email(),
    phone: z.string().trim().optional(),
    firstName: z.string().trim().min(1),
    lastName: z.string().trim().min(1),
    nationality: z.string().trim().length(2),
    country: z.string().trim().length(2),
    address: z.string().trim().optional(),
    pan: z.string().trim().optional(),
  }),
  attribution: z.object({
    metaEventId: z.string().trim().min(8),
    fbp: z.string().trim().optional(),
    fbc: z.string().trim().optional(),
    fbclid: z.string().trim().optional(),
    utmSource: z.string().trim().optional(),
    utmMedium: z.string().trim().optional(),
    utmCampaign: z.string().trim().optional(),
    utmContent: z.string().trim().optional(),
    utmTerm: z.string().trim().optional(),
    marketingConsent: z.boolean().default(false),
  }),
  items: z
    .array(
      z.object({
        causeId: z.string().trim().min(1),
        tierId: z.string().trim().optional(),
        fundTag: z.string().trim().min(1).optional(),
        quantity: z.number().int().min(1).max(50),
        customUnitMinor: z.number().int().positive().optional(),
        ritual: z
          .object({
            beneficiaryNamesForDua: z.array(z.string().trim().min(1)).default([]),
            animalOrShareOption: z.string().trim().optional(),
            preferredIndianState: z.string().trim().optional(),
            specialInstructions: z.string().trim().max(500).optional(),
          })
          .optional(),
      })
    )
    .min(1),
});

donationRouter.post('/intent', validateBody(createIntentSchema), async (req, res, next) => {
  try {
    const headerKey = req.header('idempotency-key') || req.header('Idempotency-Key');
    const bodyKey = typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey.trim() : '';
    const idempotencyKey = (headerKey ? headerKey.trim() : '') || bodyKey;

    if (!idempotencyKey || idempotencyKey.length < 16) {
      throw new AppError(
        400,
        'Idempotency-Key header (min 16 characters) is required',
        'MISSING_IDEMPOTENCY_KEY',
        undefined,
        'donation.intent.idempotency'
      );
    }

    const input = req.body as z.infer<typeof createIntentSchema>;
    const causeIds = [...new Set(input.items.map((i) => i.causeId))];
    const causes = await prisma.cause.findMany({
      where: { id: { in: causeIds }, isPublished: true },
      include: { tiers: true },
    });
    const causeMap = new Map(causes.map((c) => [c.id, c]));

    const nowUtc = new Date();
    let totalMinor = 0;

    // 1. Handle existing order for the same idempotencyKey
    const existing = await prisma.donationOrder.findFirst({
      where: {
        OR: [
          { idempotencyKey: input.idempotencyKey },
          { metaEventId: input.attribution.metaEventId },
        ],
      },
      include: { lineItems: { include: { fulfillment: true } }, complianceRecord: true },
    });
    if (existing) {
      if (existing.paymentStatus === 'PAID') {
        throw new AppError(
          409,
          'This donation has already been paid. Start a new checkout to donate again.',
          'ORDER_ALREADY_PAID',
          { publicRef: existing.publicRef },
          'donation.intent.idempotency'
        );
      }

      // Previous attempt is PENDING or FAILED -> delete unpaid records and recreate cleanly
      await prisma.$transaction(async (tx) => {
        const lineItemIds = existing.lineItems.map((li) => li.id);
        if (lineItemIds.length > 0) {
          await tx.ritualFulfillment.deleteMany({
            where: { lineItemId: { in: lineItemIds } },
          });
          await tx.donationLineItem.deleteMany({
            where: { orderId: existing.id },
          });
        }
        await tx.complianceRecord.deleteMany({
          where: { orderId: existing.id },
        });
        await tx.donationOrder.delete({
          where: { id: existing.id },
        });
      });
    }



    const preparedItems: Array<{
      cause: (typeof causes)[number];
      tierId?: string;
      fundTagCode: string;
      quantity: number;
      unitMinor: number;
      lineTotal: number;
      slotsNeeded: number;
      ritual?: (typeof input.items)[number]['ritual'];
    }> = [];

    for (const item of input.items) {
      const cause = causeMap.get(item.causeId);
      if (!cause || !cause.isPublished) {
        throw new AppError(
          404,
          `Cause not found: ${item.causeId}`,
          'CAUSE_NOT_FOUND',
          { causeId: item.causeId },
          'donation.intent.cause'
        );
      }

      if (cause.istCutoffAt && nowUtc > cause.istCutoffAt) {
        throw new AppError(
          422,
          `IST cutoff passed for ${cause.title}`,
          'IST_CUTOFF_PASSED',
          { causeId: cause.id, istCutoffAt: cause.istCutoffAt.toISOString() },
          'donation.intent.cutoff'
        );
      }

      const tagConfig = await assertActiveFundTag(
        item.fundTag || cause.fundTag,
        'donation.intent.fundTag'
      );

      let unitMinor = item.customUnitMinor;
      let slotsNeeded = 0;

      if (item.tierId) {
        const tier = cause.tiers.find((t) => t.id === item.tierId && t.isActive);
        if (!tier) {
          throw new AppError(
            422,
            `Invalid tier for ${cause.title}`,
            'INVALID_TIER',
            { causeId: cause.id, tierId: item.tierId },
            'donation.intent.tier'
          );
        }
        const prices = (tier.pricesMinor ?? {}) as Record<string, number>;
        unitMinor = prices[input.currency];
        if (!unitMinor) {
          throw new AppError(
            422,
            `Currency ${input.currency} unavailable for tier`,
            'CURRENCY_UNAVAILABLE',
            { causeId: cause.id, tierId: tier.id, currency: input.currency },
            'donation.intent.currency'
          );
        }
        slotsNeeded = tier.slotsCost * item.quantity;
      }

      if (!unitMinor) {
        throw new AppError(
          422,
          `Amount required for ${cause.title}`,
          'AMOUNT_REQUIRED',
          { causeId: cause.id },
          'donation.intent.amount'
        );
      }

      if (cause.maxSlotCapacity !== null && cause.soldSlots + slotsNeeded > cause.maxSlotCapacity) {
        throw new AppError(
          409,
          `Insufficient slot capacity for ${cause.title}`,
          'INSUFFICIENT_SLOTS',
          {
            causeId: cause.id,
            maxSlotCapacity: cause.maxSlotCapacity,
            soldSlots: cause.soldSlots,
            slotsNeeded,
          },
          'donation.intent.slots'
        );
      }

      const lineTotal = unitMinor * item.quantity;
      totalMinor += lineTotal;

      preparedItems.push({
        cause,
        tierId: item.tierId,
        fundTagCode: tagConfig.code,
        quantity: item.quantity,
        unitMinor,
        lineTotal,
        slotsNeeded,
        ritual: item.ritual,
      });
    }

    let fundraiserId: string | undefined;
    if (input.fundraiserSlug) {
      const fr = await prisma.peerFundraiser.findUnique({ where: { slug: input.fundraiserSlug } });
      if (fr) fundraiserId = fr.id;
    }

    const fxRateToInr = await getFxRateToInr(input.currency);
    const inrEquivalentMinor = Math.round(totalMinor * fxRateToInr);
    const normalizedNationality = input.donor.nationality.toUpperCase();
    const normalizedCountry = input.donor.country.toUpperCase();

    const gateway: PaymentGateway =
      input.currency === 'INR' && normalizedNationality === 'IN' ? 'RAZORPAY' : 'STRIPE';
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
        clientUserAgent: req.get('user-agent'),
        lineItems: {
          create: preparedItems.map((p) => ({
            causeId: p.cause.id,
            tierId: p.tierId,
            fundTag: p.fundTagCode,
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
                    preferredIndianState:
                      p.ritual?.preferredIndianState ?? p.cause.targetIndianState,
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
            isForeignContribution: normalizedNationality !== 'IN',
            donorNationality: normalizedNationality,
            donorCountry: normalizedCountry,
            donorAddress: input.donor.address,
            donorPan: input.donor.pan,
            fcraPurposeCodes: [...new Set(preparedItems.map((p) => p.cause.fcraPurposeCode))],
            targetIndianStates: [...new Set(preparedItems.map((p) => p.cause.targetIndianState))],
            exceeds50kInrThreshold: inrEquivalentMinor >= 5_000_000,
            is80gEligible:
              normalizedNationality === 'IN' &&
              preparedItems.every((p) => p.cause.is80gEligible),
          },
        },
      },
      include: { lineItems: { include: { fulfillment: true } } },
    });

    await abandonedCheckoutQueue
      .add('remind-pending', { orderId: order.id }, { delay: 60 * 60 * 1000, removeOnComplete: true })
      .catch(() => { });

    return res.status(201).json({
      success: true,
      data: {
        order,
        orderId: order.id,
        publicRef: order.publicRef,
        gateway,
        gatewayOrderId: gw.gatewayOrderId,
        clientSecret: gw.clientSecret,
        currency: order.currency,
        totalMinor: order.totalMinor,
        metaEventId: order.metaEventId,
        reused: false,
      },
    });
  } catch (e) {
    next(e);
  }
});

donationRouter.get('/track', async (req, res, next) => {
  try {
    const ref = String(req.query.ref || '').trim();
    if (!ref) {
      throw new AppError(
        400,
        'Query parameter ref is required',
        'MISSING_REF',
        undefined,
        'donation.track'
      );
    }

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

    if (!order) {
      throw new AppError(
        404,
        'Donation reference not found',
        'ORDER_NOT_FOUND',
        { ref },
        'donation.track'
      );
    }

    return res.json({ success: true, data: order });
  } catch (e) {
    next(e);
  }
});