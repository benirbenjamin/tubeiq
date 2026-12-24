import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { asyncHandler, HttpError } from "../middleware/error.js";
import { requireAdmin } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { getQueueCounts } from "../workers/queues.js";
import { getAdminPaymentConfig, savePaymentConfig, fulfillOrder } from "../services/payments.js";
import { emailService } from "../services/email.js";
import { audit } from "../services/audit.js";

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
    const [total, users, plans] = await Promise.all([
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
          subscription: {
            select: {
              tier: true,
              status: true,
              aiCreditsUsed: true,
              purchasedCredits: true,
              aiCreditsReset: true,
              currentPeriodEnd: true,
            },
          },
          _count: { select: { connections: true } },
        },
      }),
      prisma.subscriptionPlan.findMany({ select: { tier: true, aiCredits: true } }),
    ]);
    const planCredits = new Map(plans.map((p) => [p.tier, p.aiCredits]));
    const shaped = users.map((u) => {
      if (!u.subscription) return u;
      const monthly = planCredits.get(u.subscription.tier) ?? 0;
      return {
        ...u,
        subscription: {
          ...u.subscription,
          monthlyCredits: monthly,
          remaining: Math.max(
            0,
            monthly + u.subscription.purchasedCredits - u.subscription.aiCreditsUsed,
          ),
        },
      };
    });
    res.json({ users: shaped, total, page, pageSize });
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

/** Manually grant AI credits to a user (administrator action). */
router.post(
  "/users/:id/credits",
  validate(
    z.object({
      credits: z.number().int().min(1).max(1_000_000),
      note: z.string().max(300).optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.params.id },
      include: { subscription: true },
    });
    if (!user) throw new HttpError(404, "User not found");

    if (!user.subscription) {
      await prisma.subscription.create({ data: { userId: user.id, tier: "FREE" } });
    }
    const updated = await prisma.subscription.update({
      where: { userId: user.id },
      data: { purchasedCredits: { increment: req.body.credits } },
    });

    await prisma.notification.create({
      data: {
        userId: user.id,
        type: "payment",
        title: "Credits added by admin",
        body: `${req.body.credits} AI credits were added to your account.`,
      },
    });
    await audit("admin.credits_added", {
      userId: req.user!.id,
      metadata: {
        targetUserId: user.id,
        credits: req.body.credits,
        note: req.body.note,
        purchasedCreditsAfter: updated.purchasedCredits,
      },
      ipAddress: req.ip,
    });

    res.json({ ok: true, subscription: updated });
  }),
);

/** Manually change a user's plan (administrator action). */
router.patch(
  "/users/:id/plan",
  validate(
    z.object({
      tier: z.enum(["FREE", "PRO", "BUSINESS"]),
      resetUsage: z.boolean().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.params.id },
      include: { subscription: true },
    });
    if (!user) throw new HttpError(404, "User not found");

    const previousTier = user.subscription?.tier ?? "FREE";
    const tier = req.body.tier as "FREE" | "PRO" | "BUSINESS";
    const reset = req.body.resetUsage === true || previousTier !== tier;
    const periodEnd = new Date();
    periodEnd.setDate(periodEnd.getDate() + 30);

    const updated = await prisma.subscription.upsert({
      where: { userId: user.id },
      update: {
        tier,
        status: "active",
        ...(reset ? { aiCreditsUsed: 0, aiCreditsReset: new Date() } : {}),
        currentPeriodEnd: tier === "FREE" ? null : periodEnd,
      },
      create: {
        userId: user.id,
        tier,
        status: "active",
        currentPeriodEnd: tier === "FREE" ? null : periodEnd,
      },
    });

    await prisma.notification.create({
      data: {
        userId: user.id,
        type: "payment",
        title: "Plan updated by admin",
        body: `Your plan is now ${tier}.`,
      },
    });
    await audit("admin.plan_changed", {
      userId: req.user!.id,
      metadata: { targetUserId: user.id, from: previousTier, to: tier, usageReset: reset },
      ipAddress: req.ip,
    });

    res.json({ ok: true, subscription: updated });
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

/** Payment orders for manual review/approval. */
router.get(
  "/payments",
  asyncHandler(async (req, res) => {
    const status = req.query.status ? String(req.query.status) : undefined;
    const page = Math.max(1, Number(req.query.page ?? 1));
    const pageSize = 50;
    const where =
      status && ["pending", "paid", "failed", "canceled"].includes(status) ? { status } : {};
    const [total, orders, summary] = await Promise.all([
      prisma.paymentOrder.count({ where }),
      prisma.paymentOrder.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { user: { select: { id: true, email: true, fullName: true } } },
      }),
      prisma.paymentOrder.groupBy({
        by: ["status"],
        _count: true,
        _sum: { amountUsd: true },
      }),
    ]);
    res.json({
      orders,
      total,
      page,
      pageSize,
      summary: summary.map((s) => ({
        status: s.status,
        count: typeof s._count === "number" ? s._count : 0,
        amountUsd: s._sum.amountUsd ?? 0,
      })),
    });
  }),
);

/** Manually approve a payment order and grant its credits/plan. */
router.post(
  "/payments/:id/approve",
  validate(
    z.object({
      approved: z.literal(true),
      note: z.string().max(300).optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const order = await prisma.paymentOrder.findUnique({
      where: { id: req.params.id },
      include: { user: { select: { email: true, fullName: true } } },
    });
    if (!order) throw new HttpError(404, "Payment order not found");
    if (order.status === "paid") throw new HttpError(409, "This payment is already approved");

    const manualTx = order.providerTransactionId ?? `manual-${order.reference}`;
    const fulfilled = await fulfillOrder(order.reference, {
      transaction_id: manualTx,
      manual: true,
      approved_by: req.user!.id,
    });
    if (!fulfilled) throw new HttpError(500, "Could not fulfil this order");

    const existingMeta = (order.metadata as Record<string, unknown> | null) ?? {};
    const updated = await prisma.paymentOrder.update({
      where: { id: order.id },
      data: {
        providerTransactionId: manualTx,
        metadata: {
          ...existingMeta,
          manualApproval: true,
          approvedBy: req.user!.id,
          approvedAt: new Date().toISOString(),
          ...(req.body.note ? { adminNote: req.body.note } : {}),
        },
      },
      include: { user: { select: { id: true, email: true, fullName: true } } },
    });

    await audit("admin.payment_approved", {
      userId: req.user!.id,
      metadata: {
        orderId: order.id,
        reference: order.reference,
        targetUserId: order.userId,
        purpose: order.purpose,
        credits: order.credits,
        tier: order.tier,
      },
      ipAddress: req.ip,
    });

    res.json({ ok: true, order: updated });
  }),
);

/** Manually reject a payment order (never grants credits/plan). */
router.post(
  "/payments/:id/reject",
  validate(z.object({ reason: z.string().max(500).optional() })),
  asyncHandler(async (req, res) => {
    const order = await prisma.paymentOrder.findUnique({ where: { id: req.params.id } });
    if (!order) throw new HttpError(404, "Payment order not found");
    if (order.status === "paid") throw new HttpError(409, "Approved payments cannot be rejected");

    const existingMeta = (order.metadata as Record<string, unknown> | null) ?? {};
    const reason =
      req.body.reason?.trim() ||
      (typeof existingMeta.adminNote === "string" ? existingMeta.adminNote : "");
    const updated = await prisma.paymentOrder.update({
      where: { id: order.id },
      data: {
        status: "failed",
        metadata: {
          ...existingMeta,
          ...(reason ? { adminNote: reason } : {}),
          rejectedBy: req.user!.id,
          rejectedAt: new Date().toISOString(),
        },
      },
      include: { user: { select: { id: true, email: true, fullName: true } } },
    });

    await prisma.notification.create({
      data: {
        userId: order.userId,
        type: "payment",
        title: "Payment not approved",
        body: `Your payment ${order.reference} was not approved${reason ? `: ${reason}` : "."}`,
      },
    });
    await audit("admin.payment_rejected", {
      userId: req.user!.id,
      metadata: { orderId: order.id, reference: order.reference, targetUserId: order.userId, reason },
      ipAddress: req.ip,
    });

    res.json({ ok: true, order: updated });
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
