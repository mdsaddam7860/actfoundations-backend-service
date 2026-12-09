import { Router } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import { z } from 'zod';
import { Currency, FulfillmentStatus, Role } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { requireAuth, requireRoles } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { uploadProofMedia } from '../../services/media.service';
import { proofDispatchQueue } from '../../workers/queues';
import { logAudit } from '../../services/audit.service';
import { getFxRateToInr } from '../../services/fx.service';
// import { Currency, FulfillmentStatus, Role } from '@prisma/client';
import { assertActiveFundTag, revalidateStorefrontTags } from '../fund-tags/fund-tag.service';

export const adminRouter = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

adminRouter.use(requireAuth);
adminRouter.use(requireRoles(Role.SUPER_ADMIN, Role.FINANCE_COMPLIANCE, Role.CAMPAIGN_MANAGER, Role.FIELD_COORDINATOR));

// 1. Bento Dashboard KPIs
adminRouter.get('/dashboard/kpis', async (_req, res, next) => {
  try {
    const [paidAgg, queuedProofs, highValueCount, adminExp, totalExp] = await Promise.all([
      prisma.donationOrder.aggregate({ where: { paymentStatus: 'PAID' }, _sum: { inrEquivalentMinor: true }, _count: true }),
      prisma.ritualFulfillment.count({ where: { status: { in: ['QUEUED', 'SCHEDULED', 'EXECUTED'] } } }),
      prisma.complianceRecord.count({ where: { exceeds50kInrThreshold: true } }),
      prisma.expenseLedger.aggregate({ where: { isFcraAccount: true, isAdminExpense: true }, _sum: { amountInrMinor: true } }),
      prisma.expenseLedger.aggregate({ where: { isFcraAccount: true }, _sum: { amountInrMinor: true } }),
    ]);

    const adminMinor = adminExp._sum.amountInrMinor || 0;
    const totalMinor = totalExp._sum.amountInrMinor || 0;
    const adminRatioPct = totalMinor > 0 ? Number(((adminMinor / totalMinor) * 100).toFixed(2)) : 0;

    return res.json({
      success: true,
      data: {
        totalRaisedInrMinor: paidAgg._sum.inrEquivalentMinor || 0,
        paidOrdersCount: paidAgg._count,
        pendingFulfillmentsCount: queuedProofs,
        fcraHighValueFlagsCount: highValueCount,
        fcraAdminExpenseRatioPct: adminRatioPct,
        fcraAdminExpenseAlert: adminRatioPct > 18,
      },
    });
  } catch (e) {
    next(e);
  }
});

// 2. Donation Ledger Search & Filters + CSV Export
adminRouter.get('/reports/donations', requireRoles(Role.SUPER_ADMIN, Role.FINANCE_COMPLIANCE, Role.CAMPAIGN_MANAGER), async (req, res, next) => {
  try {
    const { status, fundTag, currency, search, format } = req.query;
    const orders = await prisma.donationOrder.findMany({
      where: {
        ...(status ? { paymentStatus: status as any } : {}),
        ...(currency ? { currency: currency as any } : {}),
        ...(search
          ? {
            OR: [
              { publicRef: { contains: String(search), mode: 'insensitive' } },
              { donorEmail: { contains: String(search), mode: 'insensitive' } },
            ],
          }
          : {}),
        ...(fundTag ? { lineItems: { some: { fundTag: fundTag as any } } } : {}),
      },
      include: { lineItems: { include: { cause: { select: { title: true } } } }, complianceRecord: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });

    if (format === 'csv') {
      const header = 'publicRef,paidAt,donorEmail,currency,totalMinor,inrEquivalentMinor,gateway,paymentStatus,utmSource,fbclid';
      const rows = orders.map((o) =>
        [o.publicRef, o.paidAt?.toISOString() || '', o.donorEmail, o.currency, o.totalMinor, o.inrEquivalentMinor, o.gateway, o.paymentStatus, o.utmSource || '', o.fbclid || ''].join(',')
      );
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="act-donations.csv"');
      return res.send([header, ...rows].join('\n'));
    }

    return res.json({ success: true, data: orders });
  } catch (e) {
    next(e);
  }
});

// 3. Manual Wire / Offline Donation Entry
const manualDonationSchema = z.object({
  donorEmail: z.string().email(),
  donorPhone: z.string().optional(),
  donorFirstName: z.string().min(1),
  donorLastName: z.string().min(1),
  donorNationality: z.string().length(2),
  donorCountry: z.string().length(2),
  donorAddress: z.string().optional(),
  donorPan: z.string().optional(),
  currency: z.nativeEnum(Currency),
  causeId: z.string(),
  fundTag: z.string().trim().min(1),
  amountMinor: z.number().int().positive(),
  wireReference: z.string().min(3),
  kycNotes: z.string().optional(),
});

adminRouter.post(
  '/donations/manual',
  requireRoles(Role.SUPER_ADMIN, Role.FINANCE_COMPLIANCE),
  validateBody(manualDonationSchema),
  async (req, res, next) => {
    try {
      const d = req.body as z.infer<typeof manualDonationSchema>;
      const tagConfig = await assertActiveFundTag(d.fundTag, 'admin.manual-donation');
      const fx = await getFxRateToInr(d.currency);
      const inrMinor = Math.round(d.amountMinor * fx);
      const publicRef = `ACT-MAN-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

      const order = await prisma.donationOrder.create({
        data: {
          publicRef,
          idempotencyKey: `manual_${d.wireReference}_${Date.now()}`,
          donorEmail: d.donorEmail.toLowerCase(),
          donorPhone: d.donorPhone,
          donorFirstName: d.donorFirstName,
          donorLastName: d.donorLastName,
          currency: d.currency,
          totalMinor: d.amountMinor,
          fxRateToInr: fx,
          inrEquivalentMinor: inrMinor,
          gateway: 'MANUAL_WIRE',
          gatewayPaymentId: d.wireReference,
          paymentStatus: 'PAID',
          paidAt: new Date(),
          metaEventId: `man_${crypto.randomUUID()}`,
          lineItems: {
            create: [
              {
                causeId: d.causeId,
                fundTag: tagConfig.code,
                quantity: 1,
                unitAmountMinor: d.amountMinor,
                totalAmountMinor: d.amountMinor,
              },
            ],
          },
          complianceRecord: {
            create: {
              isForeignContribution: d.donorNationality !== 'IN',
              donorNationality: d.donorNationality,
              donorCountry: d.donorCountry,
              donorAddress: d.donorAddress,
              donorPan: d.donorPan,
              kycNotes: d.kycNotes,
              fcraPurposeCodes: ['RELIGIOUS_HUMANITARIAN_RELIEF'],
              targetIndianStates: ['Pan-India'],
              exceeds50kInrThreshold: inrMinor >= 5_000_000,
              is80gEligible: d.donorNationality === 'IN',
              receiptSerialNumber: `ACT/MAN/${publicRef.slice(-6)}`,
            },
          },
        },
        include: { complianceRecord: true },
      });

      await logAudit({ actorId: req.user!.sub, action: 'MANUAL_DONATION_CREATED', entityType: 'DonationOrder', entityId: order.id, ipAddress: req.ip });
      return res.status(201).json({ success: true, data: order });
    } catch (e) {
      next(e);
    }
  }
);

// 4. FCRA Compliance Export & 20% Admin Expense Ratio Monitor
adminRouter.get('/reports/fcra-export', requireRoles(Role.SUPER_ADMIN, Role.FINANCE_COMPLIANCE), async (req, res, next) => {
  try {
    const records = await prisma.complianceRecord.findMany({
      where: { isForeignContribution: true, order: { paymentStatus: 'PAID' } },
      include: { order: true },
      orderBy: { createdAt: 'desc' },
    });

    if (req.query.format === 'csv') {
      const header = 'receiptSerialNumber,publicRef,paidAt,donorName,nationality,country,address,currency,totalMinor,inrEquivalentMinor,purposeCodes,indianStates,exceeds50kInr,directExecution';
      const rows = records.map((r) =>
        [
          r.receiptSerialNumber || '',
          r.order.publicRef,
          r.order.paidAt?.toISOString() || '',
          `"${r.order.donorFirstName} ${r.order.donorLastName}"`,
          r.donorNationality,
          r.donorCountry,
          `"${(r.donorAddress || '').replace(/"/g, '""')}"`,
          r.order.currency,
          r.order.totalMinor,
          r.order.inrEquivalentMinor,
          `"${r.fcraPurposeCodes.join('|')}"`,
          `"${r.targetIndianStates.join('|')}"`,
          r.exceeds50kInrThreshold,
          r.isDirectExecution,
        ].join(',')
      );
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="act-fcra-2026-export.csv"');
      return res.send([header, ...rows].join('\n'));
    }

    return res.json({ success: true, data: records });
  } catch (e) {
    next(e);
  }
});

// 5. Fulfillment Queue, Bulk Assignment, Proof Upload & WhatsApp/Email Dispatch
adminRouter.get('/fulfillments', async (req, res, next) => {
  try {
    const { status, state, district } = req.query;
    const isCoordinator = req.user!.role === Role.FIELD_COORDINATOR;
    const items = await prisma.ritualFulfillment.findMany({
      where: {
        ...(status ? { status: status as FulfillmentStatus } : {}),
        ...(state ? { preferredIndianState: String(state) } : {}),
        ...(district ? { assignedDistrict: String(district) } : {}),
        ...(isCoordinator && req.user!.assignedState ? { preferredIndianState: req.user!.assignedState } : {}),
      },
      include: {
        coordinator: { select: { id: true, firstName: true, lastName: true } },
        lineItem: {
          include: {
            cause: { select: { title: true, slug: true } },
            order: { select: { publicRef: true, donorFirstName: true, donorLastName: true, donorPhone: true, donorEmail: true, paymentStatus: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ success: true, data: items });
  } catch (e) {
    next(e);
  }
});

adminRouter.patch('/fulfillments/bulk-assign', requireRoles(Role.SUPER_ADMIN, Role.CAMPAIGN_MANAGER), async (req, res, next) => {
  try {
    const schema = z.object({
      fulfillmentIds: z.array(z.string()).min(1),
      coordinatorId: z.string(),
      assignedDistrict: z.string().min(2),
      scheduledFor: z.string().datetime().optional(),
    });
    const body = schema.parse(req.body);
    const updated = await prisma.ritualFulfillment.updateMany({
      where: { id: { in: body.fulfillmentIds } },
      data: {
        coordinatorId: body.coordinatorId,
        assignedDistrict: body.assignedDistrict,
        status: 'SCHEDULED',
        ...(body.scheduledFor ? { scheduledFor: new Date(body.scheduledFor) } : {}),
      },
    });
    return res.json({ success: true, data: { updatedCount: updated.count } });
  } catch (e) {
    next(e);
  }
});

adminRouter.patch('/fulfillments/:id', async (req, res, next) => {
  try {
    const schema = z.object({
      status: z.nativeEnum(FulfillmentStatus).optional(),
      assignedDistrict: z.string().optional(),
      coordinatorId: z.string().optional(),
      coordinatorNotes: z.string().optional(),
      geoLat: z.number().optional(),
      geoLng: z.number().optional(),
    });
    const data = schema.parse(req.body);
    const updated = await prisma.ritualFulfillment.update({
      where: { id: String(req.params.id) },
      data: {
        ...data,
        ...(data.status === 'EXECUTED' ? { executedAt: new Date() } : {}),
      },
    });
    return res.json({ success: true, data: updated });
  } catch (e) {
    next(e);
  }
});

adminRouter.post('/fulfillments/:id/proof', upload.array('media', 5), async (req, res, next) => {
  try {
    const files = (req.files as Express.Multer.File[]) || [];
    if (!files.length) return res.status(400).json({ success: false, error: { code: 'NO_FILES', message: 'At least one photo or video is required' } });

    const uploads = await Promise.all(files.map((f) => uploadProofMedia(f, 'act-proofs')));
    const updated = await prisma.ritualFulfillment.update({
      where: { id: String(req.params.id) },
      data: {
        proofMediaUrls: { push: uploads.map((u) => u.originalUrl) },
        whatsappMediaUrls: { push: uploads.map((u) => u.whatsappUrl) },
        status: 'EXECUTED',
        executedAt: new Date(),
      },
    });

    await logAudit({ actorId: req.user!.sub, action: 'FULFILLMENT_PROOF_UPLOADED', entityType: 'RitualFulfillment', entityId: updated.id, ipAddress: req.ip });
    return res.json({ success: true, data: updated });
  } catch (e) {
    next(e);
  }
});

adminRouter.post('/fulfillments/:id/dispatch-proof', async (req, res, next) => {
  try {
    await prisma.ritualFulfillment.update({
      where: { id: String(req.params.id) },
      data: { whatsappDispatchStatus: 'QUEUED', emailDispatchStatus: 'QUEUED' },
    });
    await proofDispatchQueue.add('send-proof', { fulfillmentId: String(req.params.id) }, { attempts: 3, backoff: { type: 'exponential', delay: 5000 } });
    await logAudit({ actorId: req.user!.sub, action: 'FULFILLMENT_PROOF_DISPATCH_QUEUED', entityType: 'RitualFulfillment', entityId: String(req.params.id), ipAddress: req.ip });
    return res.json({ success: true, data: { queued: true, fulfillmentId: String(req.params.id) } });
  } catch (e) {
    next(e);
  }
});

// 6. Causes CRUD (POST, PATCH, PUT with Cause + Tiers support)
const tierInputSchema = z.object({
  id: z.string().optional().nullable(),
  label: z.string().min(1),
  description: z.string().optional().nullable(),
  slotsCost: z.number().int().min(0).default(1),
  pricesMinor: z.record(z.string(), z.number().int().positive()),
  sortOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
});
const causePayloadSchema = z.object({
  slug: z.string().min(2),
  title: z.string().min(2),
  subtitle: z.string().optional().nullable(),
  description: z.string().min(5),
  category: z.enum([
    'CORE_ISLAMIC_SEASONAL',
    'SADAQAH_JARIYAH',
    'FOOD_HUNGER_RELIEF',
    'SOCIAL_EDUCATION_WELFARE',
    'HEALTHCARE_RELIEF',
  ]),
  fundTag: z.string().trim().min(1),
  isRecurringEligible: z.boolean().default(false),
  requiresRitualData: z.boolean().default(false),
  fcraPurposeCode: z.string().min(2),
  targetIndianState: z.string().min(2),
  is80gEligible: z.boolean().default(true),
  maxSlotCapacity: z.number().int().positive().optional().nullable(),
  istCutoffAt: z.string().datetime().optional().nullable(),
  hijriLabel: z.string().optional().nullable(),
  gregorianLabel: z.string().optional().nullable(),
  heroImageUrl: z.string().url().optional().nullable(),
  seoTitle: z.string().optional().nullable(),
  seoDescription: z.string().optional().nullable(),
  isPublished: z.boolean().default(false),
  tiers: z.array(tierInputSchema).optional(),
});

// CREATE Cause + Tiers
adminRouter.post(
  '/causes',
  requireRoles(Role.SUPER_ADMIN, Role.CAMPAIGN_MANAGER),
  validateBody(causePayloadSchema),
  async (req, res, next) => {
    try {
      const { tiers, istCutoffAt, ...causeData } = req.body as z.infer<typeof causePayloadSchema>;

      // Validate fundTag against active FundTagConfig rows in DB & normalize code
      const tagConfig = await assertActiveFundTag(causeData.fundTag, 'cause.create');

      const cause = await prisma.cause.create({
        data: {
          ...causeData,
          fundTag: tagConfig.code,
          fcraPurposeCode:
            causeData.fcraPurposeCode ||
            tagConfig.defaultFcraPurposeCode ||
            'GENERAL_HUMANITARIAN_RELIEF',
          istCutoffAt: istCutoffAt ? new Date(istCutoffAt) : null,
          ...(tiers?.length
            ? {
              tiers: {
                create: tiers.map(({ id: _id, ...t }) => t),
              },
            }
            : {}),
        },
        include: { tiers: { orderBy: { sortOrder: 'asc' } } },
      });

      await logAudit({
        actorId: req.user!.sub,
        action: 'CAUSE_CREATED',
        entityType: 'Cause',
        entityId: cause.id,
        ipAddress: req.ip,
      });
      await revalidateStorefrontTags(['causes', 'fund-tags']);

      return res.status(201).json({ success: true, data: cause });
    } catch (e) {
      next(e);
    }
  }
);

// UPDATE Cause + Tiers (Shared handler for PATCH and PUT)
const updateCauseHandler = async (req: any, res: any, next: any) => {
  try {
    const id = String(req.params.id);
    const parsed = causePayloadSchema.partial().parse(req.body);
    const { tiers, istCutoffAt, ...causeData } = parsed;

    let normalizedFundTag: string | undefined;
    if (causeData.fundTag !== undefined) {
      const tagConfig = await assertActiveFundTag(causeData.fundTag, 'cause.update');
      normalizedFundTag = tagConfig.code;
    }

    const cause = await prisma.$transaction(async (tx) => {
      if (tiers) {
        const existingTiers = await tx.causeTier.findMany({
          where: { causeId: id },
          select: { id: true },
        });
        const existingIdSet = new Set(existingTiers.map((t) => t.id));

        const matchedExistingIds = tiers
          .filter((t) => t.id && existingIdSet.has(t.id))
          .map((t) => t.id as string);

        await tx.causeTier.updateMany({
          where: {
            causeId: id,
            ...(matchedExistingIds.length ? { id: { notIn: matchedExistingIds } } : {}),
          },
          data: { isActive: false },
        });

        for (const tier of tiers) {
          const { id: tierId, ...tierFields } = tier;
          if (tierId && existingIdSet.has(tierId)) {
            await tx.causeTier.update({ where: { id: tierId }, data: tierFields });
          } else {
            await tx.causeTier.create({ data: { ...tierFields, causeId: id } });
          }
        }
      }

      return tx.cause.update({
        where: { id },
        data: {
          ...causeData,
          ...(normalizedFundTag !== undefined ? { fundTag: normalizedFundTag } : {}),
          ...(istCutoffAt !== undefined ? { istCutoffAt: istCutoffAt ? new Date(istCutoffAt) : null } : {}),
        },
        include: { tiers: { orderBy: { sortOrder: 'asc' } } },
      });
    });

    await logAudit({
      actorId: req.user!.sub,
      action: 'CAUSE_UPDATED',
      entityType: 'Cause',
      entityId: cause.id,
      ipAddress: req.ip,
    });
    await revalidateStorefrontTags(['causes', 'fund-tags']);

    return res.json({ success: true, data: cause });
  } catch (e) {
    next(e);
  }
};

// DELETE (or Archive/Unpublish if referenced by donations/fundraisers) Cause
adminRouter.delete(
  '/causes/:id',
  requireRoles(Role.SUPER_ADMIN, Role.CAMPAIGN_MANAGER),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);

      const cause = await prisma.cause.findUnique({
        where: { id },
        include: {
          _count: {
            select: { lineItems: true, fundraisers: true },
          },
        },
      });

      if (!cause) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Campaign cause not found' },
        });
      }

      const hasHistory = cause._count.lineItems > 0 || cause._count.fundraisers > 0;

      if (hasHistory) {
        await prisma.$transaction([
          prisma.causeTier.updateMany({
            where: { causeId: id },
            data: { isActive: false },
          }),
          prisma.cause.update({
            where: { id },
            data: { isPublished: false },
          }),
        ]);

        await logAudit({
          actorId: req.user!.sub,
          action: 'CAUSE_ARCHIVED',
          entityType: 'Cause',
          entityId: id,
          metadata: {
            lineItemsCount: cause._count.lineItems,
            fundraisersCount: cause._count.fundraisers,
          },
          ipAddress: req.ip,
        });

        await revalidateStorefrontTags(['causes', 'fund-tags']);

        return res.json({
          success: true,
          data: {
            id,
            deleted: false,
            archived: true,
            message: 'Campaign has existing donations/fundraisers; unpublished and deactivated tiers to preserve audit records.',
          },
        });
      }

      await prisma.$transaction([
        prisma.causeTier.deleteMany({ where: { causeId: id } }),
        prisma.cause.delete({ where: { id } }),
      ]);

      await logAudit({
        actorId: req.user!.sub,
        action: 'CAUSE_DELETED',
        entityType: 'Cause',
        entityId: id,
        ipAddress: req.ip,
      });

      await revalidateStorefrontTags(['causes', 'fund-tags']);

      return res.json({
        success: true,
        data: { id, deleted: true, archived: false },
      });
    } catch (e) {
      next(e);
    }
  }
);

adminRouter.patch('/causes/:id', requireRoles(Role.SUPER_ADMIN, Role.CAMPAIGN_MANAGER), updateCauseHandler);
adminRouter.put('/causes/:id', requireRoles(Role.SUPER_ADMIN, Role.CAMPAIGN_MANAGER), updateCauseHandler);

// 7. CMS Modular Block Pages CRUD + Publish & Next.js Revalidation
adminRouter.get('/cms/pages', requireRoles(Role.SUPER_ADMIN, Role.CAMPAIGN_MANAGER), async (_req, res, next) => {
  try {
    const pages = await prisma.cmsPage.findMany({ orderBy: { updatedAt: 'desc' } });
    return res.json({ success: true, data: pages });
  } catch (e) {
    next(e);
  }
});

adminRouter.put('/cms/pages/:slug', requireRoles(Role.SUPER_ADMIN, Role.CAMPAIGN_MANAGER), async (req, res, next) => {
  try {
    const { title, blocks, seoTitle, seoDescription, isPublished } = req.body;
    const page = await prisma.cmsPage.upsert({
      where: { slug: String(req.params.slug) },
      update: { title, blocks, seoTitle, seoDescription, isPublished, ...(isPublished ? { publishedAt: new Date() } : {}) },
      create: { slug: String(req.params.slug), title, blocks, seoTitle, seoDescription, isPublished: Boolean(isPublished), ...(isPublished ? { publishedAt: new Date() } : {}) },
    });

    if (isPublished) {
      fetch(`${env.PUBLIC_WEB_URL}/api/revalidate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-revalidate-secret': process.env.NEXT_REVALIDATE_SECRET || '' },
        body: JSON.stringify({ path: `/${page.slug}` }),
      }).catch(() => { });
    }

    return res.json({ success: true, data: page });
  } catch (e) {
    next(e);
  }
});

// 8. Impact Stories CRUD
adminRouter.post('/cms/stories', requireRoles(Role.SUPER_ADMIN, Role.CAMPAIGN_MANAGER), async (req, res, next) => {
  try {
    const story = await prisma.impactStory.create({ data: req.body });
    return res.status(201).json({ success: true, data: story });
  } catch (e) {
    next(e);
  }
});

// 9. Staff Management
adminRouter.post('/users', requireRoles(Role.SUPER_ADMIN), async (req, res, next) => {
  try {
    const { email, password, firstName, lastName, role, assignedState } = req.body;
    const passwordHash = await bcrypt.hash(password, 12);
    const user = await prisma.user.create({
      data: { email: email.toLowerCase(), passwordHash, firstName, lastName, role, assignedState },
      select: { id: true, email: true, firstName: true, lastName: true, role: true, assignedState: true },
    });
    return res.status(201).json({ success: true, data: user });
  } catch (e) {
    next(e);
  }
});

// 10. Meta CAPI Diagnostic Logs
adminRouter.get('/diagnostics/meta-capi', requireRoles(Role.SUPER_ADMIN, Role.CAMPAIGN_MANAGER, Role.FINANCE_COMPLIANCE), async (_req, res, next) => {
  try {
    const logs = await prisma.metaCapiLog.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
    return res.json({ success: true, data: logs });
  } catch (e) {
    next(e);
  }
});
