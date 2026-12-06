import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { ensureSubscription } from "../services/credits.js";
import { asyncHandler, HttpError } from "../middleware/error.js";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";

const router = Router();

router.get(
  "/plans",
  requireAuth,
  asyncHandler(async (_req, res) => {
    const plans = await prisma.subscriptionPlan.findMany({ where: { active: true }, orderBy: { priceMonthly: "asc" } });
    res.json({ plans });
  }),
);

router.get(
  "/subscription",
  requireAuth,
  asyncHandler(async (req, res) => {
    const sub = await ensureSubscription(req.user!.id);
    const plan = await prisma.subscriptionPlan.findUnique({ where: { tier: sub.tier } });
    res.json({
      subscription: sub,
      plan,
      credits: { used: sub.aiCreditsUsed, total: plan?.aiCredits ?? 25, remaining: Math.max(0, (plan?.aiCredits ?? 25) - sub.aiCreditsUsed) },
    });
  }),
);

/**
 * Self-serve plan change. Paid upgrades require a payment provider; without one
 * this returns 402 and instructs the user to contact support. Downgrades to
 * FREE and (dev) upgrades are allowed. Admins assign paid plans via /admin.
 */
router.post(
  "/change-plan",
  requireAuth,
  validate(z.object({ tier: z.enum(["FREE", "PRO", "BUSINESS"]) })),
  asyncHandler(async (req, res) => {
    const tier = req.body.tier as "FREE" | "PRO" | "BUSINESS";
    const plan = await prisma.subscriptionPlan.findUnique({ where: { tier } });
    if (!plan) throw new HttpError(404, "Plan not found");

    const isAdmin = req.user!.role === "ADMIN";
    const selfServe = process.env.ALLOW_SELF_SERVE_UPGRADE === "true";

    if (!isAdmin && tier !== "FREE" && plan.priceMonthly > 0 && !selfServe) {
      throw new HttpError(
        402,
        "Paid plan upgrades require a payment provider (e.g. Stripe). Configure billing or contact support.",
        { code: "PAYMENT_PROVIDER_REQUIRED" },
      );
    }

    const sub = await prisma.subscription.upsert({
      where: { userId: req.user!.id },
      update: { tier, status: "active", aiCreditsUsed: 0 },
      create: { userId: req.user!.id, tier, status: "active" },
    });
    res.json({ ok: true, subscription: sub });
  }),
);

export default router;
