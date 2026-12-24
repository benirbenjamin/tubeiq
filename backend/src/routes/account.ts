import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { asyncHandler, HttpError } from "../middleware/error.js";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { emailService } from "../services/email.js";

const router = Router();

router.patch(
  "/profile",
  requireAuth,
  validate(
    z.object({
      fullName: z.string().min(2).max(120).optional(),
      phone: z.string().regex(/^\+[1-9]\d{6,14}$/).optional().or(z.literal("")),
      country: z.string().min(2).max(60).optional(),
      timezone: z.string().max(60).optional(),
      bio: z.string().max(500).optional(),
      avatarUrl: z.string().url().optional(),
      onboardingDone: z.boolean().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const { fullName, phone, country, timezone, bio, avatarUrl, onboardingDone } = req.body;
    const user = await prisma.user.update({
      where: { id: req.user!.id },
      data: {
        ...(fullName ? { fullName } : {}),
        ...(phone !== undefined ? { phone: phone || null } : {}),
        ...(country !== undefined ? { country } : {}),
        ...(onboardingDone !== undefined ? { onboardingDone } : {}),
      },
    });
    const profile = await prisma.userProfile.upsert({
      where: { userId: user.id },
      update: { ...(timezone ? { timezone } : {}), ...(bio !== undefined ? { bio } : {}), ...(avatarUrl ? { avatarUrl } : {}) },
      create: { userId: user.id, timezone: timezone ?? "UTC", bio, avatarUrl },
    });
    res.json({ ok: true, user: { id: user.id, fullName: user.fullName }, profile });
  }),
);

router.get(
  "/notifications",
  requireAuth,
  asyncHandler(async (req, res) => {
    const notifications = await prisma.notification.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    const unread = await prisma.notification.count({ where: { userId: req.user!.id, read: false } });
    res.json({ notifications, unread });
  }),
);

router.post(
  "/notifications/read",
  requireAuth,
  validate(z.object({ ids: z.array(z.string()).optional(), all: z.boolean().optional() })),
  asyncHandler(async (req, res) => {
    await prisma.notification.updateMany({
      where: {
        userId: req.user!.id,
        ...(req.body.all ? {} : { id: { in: req.body.ids ?? [] } }),
      },
      data: { read: true },
    });
    res.json({ ok: true });
  }),
);

router.get(
  "/support/tickets",
  requireAuth,
  asyncHandler(async (req, res) => {
    const tickets = await prisma.supportTicket.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: "desc" },
    });
    res.json({ tickets });
  }),
);

router.post(
  "/support/tickets",
  requireAuth,
  validate(
    z.object({
      subject: z.string().min(3).max(140),
      message: z.string().min(10).max(4000),
      priority: z.enum(["low", "normal", "high"]).optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const ticket = await prisma.supportTicket.create({
      data: {
        userId: req.user!.id,
        subject: req.body.subject,
        message: req.body.message,
        priority: req.body.priority ?? "normal",
      },
    });

    // In-app notification for the user + admins, and email to admins.
    await prisma.notification.create({
      data: {
        userId: req.user!.id,
        type: "ticket",
        title: "Support ticket received",
        body: `We received "${ticket.subject}". We'll reply here and by email.`,
      },
    });
    const admins = await prisma.user.findMany({
      where: { role: "ADMIN" },
      select: { id: true },
    });
    for (const admin of admins) {
      await prisma.notification.create({
        data: {
          userId: admin.id,
          type: "ticket",
          title: "New support ticket",
          body: `${req.user!.fullName} (${req.user!.email}): ${ticket.subject}`,
        },
      });
    }
    await emailService.sendSupportTicketToAdmin(ticket, {
      email: req.user!.email,
      fullName: req.user!.fullName,
    });

    res.status(201).json({ ticket });
  }),
);

router.get(
  "/audit",
  requireAuth,
  asyncHandler(async (req, res) => {
    const logs = await prisma.auditLog.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    res.json({ logs });
  }),
);

export default router;
