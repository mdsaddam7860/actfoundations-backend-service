import { Router } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { authenticator } from 'otplib';
import QRCode from 'qrcode';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { validateBody } from '../../middleware/validate';
import { requireAuth } from '../../middleware/auth';
import { sendDonorOtpEmail } from '../../services/email.service';
import { sendWhatsAppOtp } from '../../services/whatsapp.service';
import { logAudit } from '../../services/audit.service';

export const authRouter = Router();

const staffLoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  totpCode: z.string().length(6).optional(),
});

const refreshSchema = z.object({ refreshToken: z.string().min(20) });

const donorOtpRequestSchema = z.object({
  email: z.string().email(),
  phone: z.string().optional(), // Optional WhatsApp OTP delivery
});

const donorOtpVerifySchema = z.object({
  email: z.string().email(),
  code: z.string().min(6).max(64),
});

function signTokens(user: { id: string; email: string; role: any; assignedState?: string | null }) {
  const accessToken = jwt.sign(
    { sub: user.id, email: user.email, role: user.role, assignedState: user.assignedState },
    env.JWT_ACCESS_SECRET,
    { expiresIn: env.JWT_ACCESS_TTL as any }
  );
  const rawRefresh = crypto.randomBytes(48).toString('hex');
  return { accessToken, rawRefresh };
}

authRouter.post('/staff/login', validateBody(staffLoginSchema), async (req, res, next) => {
  try {
    const email = req.body.email.toLowerCase();
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !user.passwordHash || !user.isActive || user.role === 'DONOR') {
      return res.status(401).json({ success: false, error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' } });
    }
    const valid = await bcrypt.compare(req.body.password, user.passwordHash);
    if (!valid) {
      return res.status(401).json({ success: false, error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' } });
    }

    if (user.totpEnabled && user.totpSecret) {
      if (!req.body.totpCode) {
        return res.status(200).json({ success: true, data: { requires2FA: true } });
      }
      const ok = authenticator.verify({ token: req.body.totpCode, secret: user.totpSecret });
      if (!ok) {
        return res.status(401).json({ success: false, error: { code: 'INVALID_2FA_CODE', message: 'Invalid 2FA authenticator code' } });
      }
    }

    const { accessToken, rawRefresh } = signTokens(user);
    const tokenHash = crypto.createHash('sha256').update(rawRefresh).digest('hex');
    await prisma.refreshToken.create({
      data: { userId: user.id, tokenHash, expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) },
    });

    await logAudit({ actorId: user.id, action: 'STAFF_LOGIN', entityType: 'User', entityId: user.id, ipAddress: req.ip });
    return res.json({
      success: true,
      data: {
        accessToken,
        refreshToken: rawRefresh,
        user: { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName, role: user.role, assignedState: user.assignedState, totpEnabled: user.totpEnabled },
      },
    });
  } catch (e) {
    next(e);
  }
});

authRouter.post('/staff/2fa/setup', requireAuth, async (req, res, next) => {
  try {
    const secret = authenticator.generateSecret();
    const otpauthUrl = authenticator.keyuri(req.user!.email, 'Act Foundations Admin', secret);
    const qrDataUrl = await QRCode.toDataURL(otpauthUrl);
    await prisma.user.update({ where: { id: req.user!.sub }, data: { totpSecret: secret } });
    return res.json({ success: true, data: { secret, otpauthUrl, qrDataUrl } });
  } catch (e) {
    next(e);
  }
});

authRouter.post('/staff/2fa/verify', requireAuth, async (req, res, next) => {
  try {
    const code = String(req.body.code || '');
    const user = await prisma.user.findUnique({ where: { id: req.user!.sub } });
    if (!user?.totpSecret) return res.status(400).json({ success: false, error: { code: '2FA_NOT_INITIALIZED', message: 'Run 2FA setup first' } });
    if (!authenticator.verify({ token: code, secret: user.totpSecret })) {
      return res.status(401).json({ success: false, error: { code: 'INVALID_2FA_CODE', message: 'Invalid authenticator code' } });
    }
    await prisma.user.update({ where: { id: user.id }, data: { totpEnabled: true } });
    await logAudit({ actorId: user.id, action: 'STAFF_2FA_ENABLED', entityType: 'User', entityId: user.id, ipAddress: req.ip });
    return res.json({ success: true, data: { totpEnabled: true } });
  } catch (e) {
    next(e);
  }
});

authRouter.post('/staff/refresh', validateBody(refreshSchema), async (req, res, next) => {
  try {
    const tokenHash = crypto.createHash('sha256').update(req.body.refreshToken).digest('hex');
    const stored = await prisma.refreshToken.findUnique({ where: { tokenHash }, include: { user: true } });
    if (!stored || stored.revokedAt || stored.expiresAt < new Date() || !stored.user.isActive) {
      return res.status(401).json({ success: false, error: { code: 'INVALID_REFRESH_TOKEN', message: 'Refresh token expired or revoked' } });
    }
    await prisma.refreshToken.update({ where: { id: stored.id }, data: { revokedAt: new Date() } });
    const { accessToken, rawRefresh } = signTokens(stored.user);
    await prisma.refreshToken.create({
      data: { userId: stored.userId, tokenHash: crypto.createHash('sha256').update(rawRefresh).digest('hex'), expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) },
    });
    return res.json({ success: true, data: { accessToken, refreshToken: rawRefresh } });
  } catch (e) {
    next(e);
  }
});

authRouter.post('/staff/logout', requireAuth, async (req, res, next) => {
  try {
    await prisma.refreshToken.updateMany({ where: { userId: req.user!.sub, revokedAt: null }, data: { revokedAt: new Date() } });
    return res.json({ success: true, data: { loggedOut: true } });
  } catch (e) {
    next(e);
  }
});

authRouter.get('/me', requireAuth, async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.sub },
      select: { id: true, email: true, phone: true, firstName: true, lastName: true, role: true, assignedState: true, totpEnabled: true, isActive: true },
    });
    if (!user) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'User not found' } });
    return res.json({ success: true, data: user });
  } catch (e) {
    next(e);
  }
});

authRouter.post('/donor/otp/request', validateBody(donorOtpRequestSchema), async (req, res, next) => {
  try {
    const email = req.body.email.toLowerCase();
    let user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      user = await prisma.user.create({ data: { email, phone: req.body.phone, firstName: 'Donor', lastName: '', role: 'DONOR' } });
    }

    const otp = String(crypto.randomInt(100000, 999999));
    const codeHash = crypto.createHash('sha256').update(otp).digest('hex');
    await prisma.otpToken.create({ data: { userId: user.id, codeHash, expiresAt: new Date(Date.now() + 10 * 60 * 1000) } });

    const magicLink = `${env.PUBLIC_WEB_URL}/portal?email=${encodeURIComponent(email)}&code=${otp}`;
    await sendDonorOtpEmail({ to: email, otp, magicLink });
    if (req.body.phone) {
      await sendWhatsAppOtp({ phone: req.body.phone, otp }).catch(() => {});
    }

    return res.json({ success: true, data: { message: 'OTP and magic link sent', expiresInSeconds: 600 } });
  } catch (e) {
    next(e);
  }
});

authRouter.post('/donor/otp/verify', validateBody(donorOtpVerifySchema), async (req, res, next) => {
  try {
    const email = req.body.email.toLowerCase();
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) return res.status(401).json({ success: false, error: { code: 'INVALID_OTP', message: 'Invalid verification code' } });

    const codeHash = crypto.createHash('sha256').update(req.body.code).digest('hex');
    const token = await prisma.otpToken.findFirst({
      where: { userId: user.id, codeHash, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    if (!token) return res.status(401).json({ success: false, error: { code: 'INVALID_OTP', message: 'Code invalid or expired' } });

    await prisma.otpToken.update({ where: { id: token.id }, data: { usedAt: new Date() } });
    const { accessToken, rawRefresh } = signTokens(user);
    return res.json({
      success: true,
      data: { accessToken, refreshToken: rawRefresh, user: { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName, role: user.role } },
    });
  } catch (e) {
    next(e);
  }
});
