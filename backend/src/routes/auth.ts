import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { env, isProd } from "../config/env.js";
import { sha256, randomNumericCode, randomToken } from "../lib/crypto.js";
import { emailService, emailConfigured } from "../services/email.js";
import { createSession, revokeSession, revokeAllSessions, clearSessionCookie } from "../services/session.js";
import { ensureSubscription } from "../services/credits.js";
import { audit } from "../services/audit.js";
import { logger } from "../lib/logger.js";
import { asyncHandler, HttpError } from "../middleware/error.js";
import { validate } from "../middleware/validate.js";
import { requireAuth } from "../middleware/auth.js";
import { authLimiter } from "../middleware/rateLimit.js";

const router = Router();

// The app owner's email is always an administrator. ADMIN_EMAIL (comma-
// separated) can add more. Existing accounts are promoted on next login.
const DEFAULT_ADMIN_EMAILS = ["benirabok@gmail.com"];
function adminEmails(): string[] {
  const configured = env.ADMIN_EMAIL ? env.ADMIN_EMAIL.split(",") : [];
  return [...DEFAULT_ADMIN_EMAILS, ...configured]
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}
function isAdminEmail(email: string) {
  return adminEmails().includes(email.trim().toLowerCase());
}

const passwordRule = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .regex(/[A-Za-z]/, "Must contain a letter")
  .regex(/[0-9]/, "Must contain a number");

const registerSchema = z
  .object({
    fullName: z.string().min(2).max(120),
    email: z.string().email().toLowerCase(),
    password: passwordRule,
    confirmPassword: z.string(),
    phone: z
      .string()
      .regex(/^\+[1-9]\d{6,14}$/, "Phone must be in international format (e.g. +14155550123)")
      .optional()
      .or(z.literal("")),
    country: z.string().min(2).max(60).optional(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

router.post(
  "/register",
  authLimiter,
  validate(registerSchema),
  asyncHandler(async (req, res) => {
    const { fullName, email, password, phone, country } = req.body;

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new HttpError(409, "An account with this email already exists");
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const role = isAdminEmail(email) ? "ADMIN" : "USER";

    const user = await prisma.user.create({
      data: {
        fullName,
        email,
        passwordHash,
        role,
        phone: phone || undefined,
        country: country || undefined,
        profile: { create: {} },
        subscription: { create: { tier: "FREE" } },
      },
    });

    const code = randomNumericCode(6);

    // If no email provider is configured, activate the account immediately so
    // the app is usable with only the required env vars.
    if (!emailConfigured) {
      await prisma.user.update({ where: { id: user.id }, data: { emailVerified: true } });
      await ensureSubscription(user.id);
      await createSession(user.id, false, res, {
        ipAddress: req.ip,
        userAgent: req.headers["user-agent"],
      });
      await audit("auth.register.auto_verified", { userId: user.id, ipAddress: req.ip });
      return res.status(201).json({
        ok: true,
        verified: true,
        user: publicUser({ ...user, emailVerified: true }),
      });
    }

    await prisma.emailVerification.create({
      data: {
        userId: user.id,
        codeHash: sha256(code),
        purpose: "signup",
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      },
    });

    await emailService.sendVerificationCode(email, code);
    await audit("auth.register", { userId: user.id, ipAddress: req.ip });

    res.status(201).json({
      ok: true,
      requiresVerification: true,
      email,
      ...(isProd ? {} : { devCode: code }),
    });
  }),
);

const verifySchema = z.object({
  email: z.string().email().toLowerCase(),
  code: z.string().length(6),
});

router.post(
  "/verify-email",
  authLimiter,
  validate(verifySchema),
  asyncHandler(async (req, res) => {
    const { email, code } = req.body;
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) throw new HttpError(404, "Account not found");

    const record = await prisma.emailVerification.findFirst({
      where: { userId: user.id, purpose: "signup", consumed: false },
      orderBy: { createdAt: "desc" },
    });
    if (!record) throw new HttpError(400, "No active verification code. Request a new one.");
    if (record.expiresAt < new Date()) throw new HttpError(400, "Verification code expired");
    if (record.attempts >= 5) throw new HttpError(429, "Too many attempts. Request a new code.");

    if (record.codeHash !== sha256(code)) {
      await prisma.emailVerification.update({
        where: { id: record.id },
        data: { attempts: { increment: 1 } },
      });
      throw new HttpError(400, "Incorrect verification code");
    }

    await prisma.$transaction([
      prisma.emailVerification.update({ where: { id: record.id }, data: { consumed: true } }),
      prisma.user.update({ where: { id: user.id }, data: { emailVerified: true } }),
    ]);

    await ensureSubscription(user.id);
    await createSession(user.id, false, res, {
      ipAddress: req.ip,
      userAgent: req.headers["user-agent"],
    });

    res.json({ ok: true, user: publicUser({ ...user, emailVerified: true }) });
  }),
);

router.post(
  "/resend-code",
  authLimiter,
  validate(z.object({ email: z.string().email().toLowerCase() })),
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({ where: { email: req.body.email } });
    // Do not reveal whether the account exists.
    if (user && !user.emailVerified) {
      const code = randomNumericCode(6);
      await prisma.emailVerification.create({
        data: {
          userId: user.id,
          codeHash: sha256(code),
          purpose: "signup",
          expiresAt: new Date(Date.now() + 15 * 60 * 1000),
        },
      });
      await emailService.sendVerificationCode(user.email, code);
      return res.json({ ok: true, ...(isProd ? {} : { devCode: code }) });
    }
    res.json({ ok: true });
  }),
);

const loginSchema = z.object({
  email: z.string().email().toLowerCase(),
  password: z.string().min(1),
  remember: z.boolean().optional().default(false),
});

router.post(
  "/login",
  authLimiter,
  validate(loginSchema),
  asyncHandler(async (req, res) => {
    const { email, password, remember } = req.body;
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) throw new HttpError(401, "Invalid email or password");

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) throw new HttpError(401, "Invalid email or password");
    if (user.status !== "active") throw new HttpError(403, "This account is suspended");
    if (!user.emailVerified) throw new HttpError(403, "Please verify your email first");

    const effectiveUser = await prisma.user.update({
      where: { id: user.id },
      data: {
        lastLoginAt: new Date(),
        ...(user.role !== "ADMIN" && isAdminEmail(user.email) ? { role: "ADMIN" } : {}),
      },
    });
    await createSession(user.id, remember, res, {
      ipAddress: req.ip,
      userAgent: req.headers["user-agent"],
    });
    await audit("auth.login", { userId: user.id, ipAddress: req.ip });

    res.json({ ok: true, user: publicUser(effectiveUser) });
  }),
);

router.post(
  "/logout",
  asyncHandler(async (req, res) => {
    if (req.session) await revokeSession(req.session.id);
    clearSessionCookie(res);
    res.json({ ok: true });
  }),
);

router.get(
  "/me",
  asyncHandler(async (req, res) => {
    if (!req.user) return res.json({ user: null });
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      include: { profile: true, subscription: true },
    });
    if (!user) {
      clearSessionCookie(res);
      return res.json({ user: null });
    }
    res.json({ user: publicUser(user), profile: user.profile, subscription: user.subscription });
  }),
);

router.post(
  "/forgot-password",
  authLimiter,
  validate(z.object({ email: z.string().email().toLowerCase() })),
  asyncHandler(async (req, res) => {
    if (!emailConfigured && isProd) {
      throw new HttpError(
        503,
        "Email delivery is not configured. Set RESEND_API_KEY (and EMAIL_FROM) to enable password reset.",
      );
    }

    const user = await prisma.user.findUnique({ where: { email: req.body.email } });
    if (user) {
      const raw = randomToken(32);
      await prisma.passwordReset.create({
        data: {
          userId: user.id,
          tokenHash: sha256(raw),
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });
      const resetUrl = `${env.APP_URL}/reset-password?token=${raw}`;
      try {
        await emailService.sendPasswordReset(user.email, resetUrl);
      } catch (err) {
        logger.error({ err }, "Password reset email failed");
        if (isProd) {
          throw new HttpError(502, "Could not send the password reset email. Please contact support.");
        }
      }
      return res.json({ ok: true, ...(isProd ? {} : { resetToken: raw }) });
    }
    res.json({ ok: true });
  }),
);

router.post(
  "/reset-password",
  authLimiter,
  validate(z.object({ token: z.string().min(10), password: passwordRule })),
  asyncHandler(async (req, res) => {
    const { token, password } = req.body;
    const record = await prisma.passwordReset.findUnique({
      where: { tokenHash: sha256(token) },
    });
    if (!record || record.used || record.expiresAt < new Date()) {
      throw new HttpError(400, "Invalid or expired reset link");
    }
    const passwordHash = await bcrypt.hash(password, 12);
    await prisma.$transaction([
      prisma.user.update({ where: { id: record.userId }, data: { passwordHash } }),
      prisma.passwordReset.update({ where: { id: record.id }, data: { used: true } }),
    ]);
    await revokeAllSessions(record.userId);
    await audit("auth.password_reset", { userId: record.userId, ipAddress: req.ip });
    res.json({ ok: true });
  }),
);

router.post(
  "/change-password",
  requireAuth,
  validate(z.object({ currentPassword: z.string(), newPassword: passwordRule })),
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const valid = await bcrypt.compare(req.body.currentPassword, user.passwordHash);
    if (!valid) throw new HttpError(401, "Current password is incorrect");
    const passwordHash = await bcrypt.hash(req.body.newPassword, 12);
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash } });
    await audit("auth.password_change", { userId: user.id, ipAddress: req.ip });
    res.json({ ok: true });
  }),
);

router.get(
  "/sessions",
  requireAuth,
  asyncHandler(async (req, res) => {
    const sessions = await prisma.session.findMany({
      where: { userId: req.user!.id, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastSeenAt: "desc" },
      select: {
        id: true,
        ipAddress: true,
        userAgent: true,
        remembered: true,
        lastSeenAt: true,
        createdAt: true,
        expiresAt: true,
      },
    });
    res.json({
      sessions: sessions.map((s) => ({ ...s, current: s.id === req.session?.id })),
    });
  }),
);

router.delete(
  "/sessions/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    const session = await prisma.session.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (!session) throw new HttpError(404, "Session not found");
    await revokeSession(session.id);
    if (session.id === req.session?.id) clearSessionCookie(res);
    res.json({ ok: true });
  }),
);

router.delete(
  "/account",
  requireAuth,
  validate(z.object({ password: z.string() })),
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const valid = await bcrypt.compare(req.body.password, user.passwordHash);
    if (!valid) throw new HttpError(401, "Password is incorrect");
    await prisma.user.delete({ where: { id: user.id } });
    clearSessionCookie(res);
    await audit("auth.account_deleted", { userId: user.id, ipAddress: req.ip });
    res.json({ ok: true });
  }),
);

function publicUser(u: {
  id: string;
  email: string;
  fullName: string;
  role: string;
  emailVerified: boolean;
  phone?: string | null;
  country?: string | null;
  onboardingDone?: boolean;
}) {
  return {
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    role: u.role,
    emailVerified: u.emailVerified,
    phone: u.phone ?? null,
    country: u.country ?? null,
    onboardingDone: u.onboardingDone ?? false,
  };
}

export default router;
