import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { asyncHandler, HttpError } from "../middleware/error.js";
import { requireAdmin } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { getQueueCounts } from "../workers/queues.js";
import { getAdminPaymentConfig, savePaymentConfig } from "../services/payments.js";
import { emailService } from "../services/email.js";

const router = Router();
router.use(requireAdmin);

router.get(
  "/stats",
  asyncHandler(async (_req, res) => {
    const since = new Date(Date.now() - 30 * 86_400_000);
    const [users, channels, videos, subscriptions, aiAgg, aiCount30d, tickets] = await Promise.all([
      prisma.user.count(),
      prisma.youTubeChannel.count(),
      prisma.youTubeVideo.count(),
      prisma.subscription.groupBy({ by: ["tier"], _count: true }),
      prisma.aIUsage.aggregate({ _sum: { costUsd: true, inputTokens: true, outputTokens: true } }),
      prisma.aIUsage.count({ where: { createdAt: { gte: since } } }),
      prisma.supportTicket.count({ where: { status: "open" } }),
    ]);
    res.json({
      users,
      channels,
      videos,
      subscriptions: subscriptions.map((s) => ({ tier: s.tier, count: s._count })),
      ai: {
        totalCostUsd: aiAgg._sum.costUsd ?? 0,
        inputTokens: aiAgg._sum.inputTokens ?? 0,
        outputTokens: aiAgg._sum.outputTokens ?? 0,
        requestsLast30d: aiCount30d,
      },
      openTickets: tickets,
    });
  }),
);

router.get(
  "/users",
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const page = Math.max(1, Number(req.query.page ?? 1));
    const pageSize = 25;
    const where = q
      ? {
          OR: [
            { email: { contains: q, mode: "insensitive" as const } },
            { fullName: { contains: q, mode: "insensitive" as const } },
          ],
        }
      : {};
    const [total, users] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          email: true,
          fullName: true,
          role: true,
          status: true,
          emailVerified: true,
          createdAt: true,
          lastLoginAt: true,
          subscription: { select: { tier: true, aiCreditsUsed: true, purchasedCredits: true } },
          _count: { select: { connections: true } },
        },
      }),
    ]);
    res.json({ users, total, page, pageSize });
  }),
);

router.patch(
  "/users/:id",
  validate(
    z.object({
      status: z.enum(["active", "suspended"]).optional(),
      role: z.enum(["USER", "ADMIN"]).optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const user = await prisma.user.update({
      where: { id: req.params.id },
      data: {
        ...(req.body.status ? { status: req.body.status } : {}),
        ...(req.body.role ? { role: req.body.role } : {}),
      },
    });
    res.json({ ok: true, user: { id: user.id, status: user.status, role: user.role } });
  }),
);

router.get(
  "/ai-usage",
  asyncHandler(async (_req, res) => {
    const since = new Date(Date.now() - 30 * 86_400_000);
    const byFeature = await prisma.aIUsage.groupBy({
      by: ["feature"],
      where: { createdAt: { gte: since } },
      _sum: { costUsd: true, inputTokens: true, outputTokens: true },
      _count: true,
    });
    const recent = await prisma.aIUsage.findMany({ orderBy: { createdAt: "desc" }, take: 100 });
    res.json({ byFeature, recent });
  }),
);

router.get(
  "/plans",
  asyncHandler(async (_req, res) => {
    const plans = await prisma.subscriptionPlan.findMany({ orderBy: { priceMonthly: "asc" } });
    res.json({ plans });
  }),
);

router.patch(
  "/plans/:tier",
  validate(
    z.object({
      name: z.string().optional(),
      priceMonthly: z.number().min(0).optional(),
      priceYearly: z.number().min(0).optional(),
      aiCredits: z.number().min(0).optional(),
      maxChannels: z.number().min(1).optional(),
      maxVideosAnalyzed: z.number().min(0).optional(),
      thumbnailGeneration: z.boolean().optional(),
      competitorAnalysis: z.boolean().optional(),
      active: z.boolean().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const tier = req.params.tier as "FREE" | "PRO" | "BUSINESS";
    const plan = await prisma.subscriptionPlan.upsert({
      where: { tier },
      update: req.body,
      create: { tier, name: req.body.name ?? tier, ...req.body },
    });
    res.json({ plan });
  }),
);

router.get(
  "/channels",
  asyncHandler(async (_req, res) => {
    const channels = await prisma.youTubeChannel.findMany({
      orderBy: { createdAt: "desc" },
      take: 200,
      include: { user: { select: { email: true } }, _count: { select: { videos: true } } },
    });
    res.json({
      channels: channels.map((c) => ({
        ...c,
        subscriberCount: Number(c.subscriberCount),
        viewCount: Number(c.viewCount),
      })),
    });
  }),
);

router.get(
  "/jobs",
  asyncHandler(async (_req, res) => {
    const counts = await getQueueCounts();
    res.json({ counts });
  }),
);

router.get(
  "/audit",
  asyncHandler(async (req, res) => {
    const page = Math.max(1, Number(req.query.page ?? 1));
    const [total, logs] = await Promise.all([
      prisma.auditLog.count(),
      prisma.auditLog.findMany({
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * 50,
        take: 50,
        include: { user: { select: { email: true } } },
      }),
    ]);
    res.json({ logs, total });
  }),
);

router.get(
  "/tickets",
  asyncHandler(async (_req, res) => {
    const tickets = await prisma.supportTicket.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { user: { select: { email: true, fullName: true } } },
    });
    res.json({ tickets });
  }),
);

router.patch(
  "/tickets/:id",
  validate(
    z.object({
      status: z.enum(["open", "pending", "closed"]).optional(),
      adminReply: z.string().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const existing = await prisma.supportTicket.findUnique({
      where: { id: req.params.id },
      include: { user: { select: { email: true, fullName: true } } },
    });
    if (!existing) throw new HttpError(404, "Ticket not found");

    const ticket = await prisma.supportTicket.update({ where: { id: req.params.id }, data: req.body });
    const reply = typeof req.body.adminReply === "string" ? req.body.adminReply.trim() : "";
    if (reply && reply !== existing.adminReply) {
      await prisma.notification.create({
        data: {
          userId: existing.userId,
          type: "ticket",
          title: "Support replied to your ticket",
          body: `${ticket.subject}: ${reply.slice(0, 180)}`,
        },
      });
      if (existing.user?.email) {
        await emailService.sendSupportReplyToUser(existing.user.email, {
          subject: ticket.subject,
          message: ticket.message,
          adminReply: reply,
        });
      }
    }
    res.json({ ticket });
  }),
);

router.get(
  "/announcements",
  asyncHandler(async (_req, res) => {
    const announcements = await prisma.announcement.findMany({ orderBy: { createdAt: "desc" } });
    res.json({ announcements });
  }),
);

router.post(
  "/announcements",
  validate(z.object({ title: z.string().min(2), body: z.string().min(2) })),
  asyncHandler(async (req, res) => {
    const announcement = await prisma.announcement.create({ data: req.body });
    res.status(201).json({ announcement });
  }),
);

router.delete(
  "/announcements/:id",
  asyncHandler(async (req, res) => {
    await prisma.announcement.delete({ where: { id: req.params.id } }).catch(() => {
      throw new HttpError(404, "Announcement not found");
    });
    res.json({ ok: true });
  }),
);

router.get(
  "/payment-settings",
  asyncHandler(async (_req, res) => {
    res.json({ settings: await getAdminPaymentConfig() });
  }),
);

router.put(
  "/payment-settings",
  validate(
    z.object({
      baseUrl: z.string().url().optional(),
      secretKey: z.string().optional(),
      webhookSecret: z.string().optional(),
      clearSecretKey: z.boolean().optional(),
      clearWebhookSecret: z.boolean().optional(),
      currency: z.string().length(3).optional(),
      usdToRwfRate: z.number().positive().optional(),
      creditsPerUsd: z.number().min(1).max(25).optional(),
      minCreditPurchaseUsd: z.number().min(0.5).max(100).optional(),
      maxCreditPurchaseUsd: z.number().min(1).max(10000).optional(),
      enabled: z.boolean().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const settings = await savePaymentConfig(req.body);
    res.json({ settings });
  }),
);

router.get(
  "/error-logs",
  asyncHandler(async (_req, res) => {
    const logs = await prisma.aIUsage.findMany({
      where: { success: false },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { user: { select: { email: true } } },
    });
    res.json({ logs });
  }),
);

export default router;
