import { Router } from "express";
import type { Request } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { env } from "../config/env.js";
import { randomToken } from "../lib/crypto.js";
import { logger } from "../lib/logger.js";
import { ensureSubscription, remainingCredits, planCreditsFor, applyPlan } from "../services/credits.js";
import {
  getPaymentConfig,
  getPublicPaymentConfig,
  createBenixPayCheckout,
  verifyWebhookSignature,
  fulfillOrder,
  getUsdRwfRate,
} from "../services/payments.js";
import { asyncHandler, HttpError } from "../middleware/error.js";
import { requireAuth, requireVerified } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";

const router = Router();

function requestOrigin(req: Request): string {
  const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "https")
    .split(",")[0]
    .trim();
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "")
    .split(",")[0]
    .trim();
  return `${proto}://${host}`;
}

function makeReference() {
  const suffix = randomToken(6).replace(/[^A-Za-z0-9]/g, "").slice(0, 6).toUpperCase();
  return `TIQ-${Date.now().toString(36).toUpperCase()}-${suffix || "ORD"}`;
}

function orderView(o: {
  id: string;
  reference: string;
  purpose: string;
  tier: string | null;
  credits: number;
  amountUsd: number;
  amountRwf: number;
  currency: string;
  status: string;
  checkoutUrl?: string | null;
  paidAt?: Date | null;
  createdAt: Date;
}) {
  return {
    id: o.id,
    reference: o.reference,
    purpose: o.purpose,
    tier: o.tier,
    credits: o.credits,
    amountUsd: o.amountUsd,
    amountRwf: o.amountRwf,
    currency: o.currency,
    status: o.status,
    checkoutUrl: o.checkoutUrl ?? null,
    paidAt: o.paidAt ?? null,
    createdAt: o.createdAt,
  };
}

router.get(
  "/plans",
  requireAuth,
  asyncHandler(async (_req, res) => {
    const plans = await prisma.subscriptionPlan.findMany({
      where: { active: true },
      orderBy: { priceMonthly: "asc" },
    });
    res.json({ plans });
  }),
);

router.get(
  "/config",
  requireAuth,
  asyncHandler(async (_req, res) => {
    res.json(await getPublicPaymentConfig());
  }),
);

router.get(
  "/subscription",
  requireAuth,
  asyncHandler(async (req, res) => {
    const sub = await ensureSubscription(req.user!.id);
    const plan = await prisma.subscriptionPlan.findUnique({ where: { tier: sub.tier } });
    const monthly = await planCreditsFor(sub.tier);
    const remaining = await remainingCredits(req.user!.id);
    const orders = await prisma.paymentOrder.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: "desc" },
      take: 10,
    });
    res.json({
      subscription: sub,
      plan,
      unlimited: req.user!.role === "ADMIN",
      credits: {
        monthly,
        purchased: sub.purchasedCredits,
        used: sub.aiCreditsUsed,
        total: monthly + sub.purchasedCredits,
        remaining,
      },
      orders: orders.map(orderView),
    });
  }),
);

router.get(
  "/orders",
  requireAuth,
  asyncHandler(async (req, res) => {
    const orders = await prisma.paymentOrder.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    res.json({ orders: orders.map(orderView) });
  }),
);

router.get(
  "/orders/:reference",
  requireAuth,
  asyncHandler(async (req, res) => {
    const order = await prisma.paymentOrder.findFirst({
      where: { reference: req.params.reference, userId: req.user!.id },
    });
    if (!order) throw new HttpError(404, "Order not found");
    res.json({ order: orderView(order) });
  }),
);

/**
 * Self-serve plan change is limited to downgrading to FREE. Paid plans are
 * granted only by the payment webhook (or by an administrator).
 */
router.post(
  "/change-plan",
  requireAuth,
  validate(z.object({ tier: z.enum(["FREE", "PRO", "BUSINESS"]) })),
  asyncHandler(async (req, res) => {
    const tier = req.body.tier as "FREE" | "PRO" | "BUSINESS";
    const isAdmin = req.user!.role === "ADMIN";
    if (tier !== "FREE" && !isAdmin) {
      throw new HttpError(402, "Paid plans are activated after checkout. Use the payment button.", {
        code: "PAYMENT_REQUIRED",
      });
    }
    const sub = await applyPlan(req.user!.id, tier);
    res.json({ ok: true, subscription: sub });
  }),
);

const checkoutSchema = z.discriminatedUnion("purpose", [
  z.object({ purpose: z.literal("credits"), amountUsd: z.number().positive() }),
  z.object({ purpose: z.literal("subscription"), tier: z.enum(["PRO", "BUSINESS"]) }),
]);

router.post(
  "/benixpay/checkout",
  requireAuth,
  requireVerified,
  validate(checkoutSchema),
  asyncHandler(async (req, res) => {
    const config = await getPaymentConfig();
    if (!config.enabled) {
      throw new HttpError(
        503,
        "Payments are not configured yet. An administrator must add the BenixPay credentials in the admin panel.",
        { code: "PAYMENTS_NOT_CONFIGURED" },
      );
    }

    let purpose: "credits" | "subscription" = req.body.purpose;
    let amountUsd = 0;
    let credits = 0;
    let tier: "PRO" | "BUSINESS" | null = null;

    if (req.body.purpose === "subscription") {
      const selectedTier = req.body.tier;
      tier = selectedTier;
      const plan = await prisma.subscriptionPlan.findUnique({ where: { tier: selectedTier } });
      if (!plan || plan.priceMonthly <= 0) throw new HttpError(422, "Plan is not available for purchase");
      amountUsd = plan.priceMonthly;
      credits = 0;
    } else {
      amountUsd = Math.round(Number(req.body.amountUsd) * 100) / 100;
      if (amountUsd < config.minCreditPurchaseUsd) {
        throw new HttpError(
          422,
          `Minimum credit purchase is $${config.minCreditPurchaseUsd.toFixed(2)}.`,
        );
      }
      if (amountUsd > config.maxCreditPurchaseUsd) {
        throw new HttpError(422, `Maximum credit purchase is $${config.maxCreditPurchaseUsd}.`);
      }
      credits = Math.floor(amountUsd * config.creditsPerUsd);
      if (credits < 1) throw new HttpError(422, "Amount is too small to buy credits.");
    }

    let amountRwf = Math.round(amountUsd * 100) / 100;
    let rateUsed = config.usdToRwfRate;
    let rateSource: "live" | "manual" = "manual";
    if (config.currency === "RWF") {
      const fx = await getUsdRwfRate(config.usdToRwfRate);
      rateUsed = fx.rate;
      rateSource = fx.source;
      amountRwf = Math.max(1, Math.round(amountUsd * fx.rate));
    }

    const reference = makeReference();
    const origin = requestOrigin(req);
    const redirectUrl = `${origin}/subscription?payment=success&reference=${encodeURIComponent(reference)}`;

    const order = await prisma.paymentOrder.create({
      data: {
        userId: req.user!.id,
        reference,
        purpose,
        tier: tier ?? undefined,
        credits,
        amountUsd,
        amountRwf,
        currency: config.currency,
        status: "pending",
        metadata: {
          creditsPerUsd: config.creditsPerUsd,
          usdToRwfRate: rateUsed,
          rateSource,
          redirectUrl,
        },
      },
    });

    try {
      const result = await createBenixPayCheckout(config, {
        reference,
        amount: amountRwf,
        currency: config.currency,
        email: req.user!.email,
        phone: req.user!.phone ?? undefined,
        redirectUrl,
      });

      const updated = await prisma.paymentOrder.update({
        where: { id: order.id },
        data: {
          checkoutUrl: result.checkoutUrl,
          providerTransactionId: result.transactionId,
        },
      });

      res.json({ ok: true, checkoutUrl: result.checkoutUrl, order: orderView(updated) });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Checkout failed";
      logger.error({ err, reference }, "BenixPay checkout failed");
      await prisma.paymentOrder.update({
        where: { id: order.id },
        data: { status: "failed", metadata: { error: message } },
      });
      throw new HttpError(502, `Could not start the BenixPay checkout: ${message}`);
    }
  }),
);

/**
 * BenixPay webhook. Public endpoint (no session/CSRF) — authenticity is
 * verified with the HMAC-SHA256 signature over the raw request body.
 */
router.post(
  "/webhook/benixpay",
  asyncHandler(async (req, res) => {
    const config = await getPaymentConfig();
    if (!config.webhookSecret) {
      return res.status(503).json({ error: "Webhook not configured" });
    }

    const rawBody = (req as Request & { rawBody?: Buffer }).rawBody
      ? (req as Request & { rawBody?: Buffer }).rawBody!.toString("utf8")
      : JSON.stringify(req.body ?? {});

    const header = req.headers["x-benixpay-signature"];
    const signature = Array.isArray(header) ? header[0] : header;

    if (!verifyWebhookSignature(rawBody, signature, config.webhookSecret)) {
      return res.status(400).json({ error: "Invalid signature" });
    }

    const event = req.body as { event?: string; data?: Record<string, unknown> };
    if (
      event?.event === "payment.successful" &&
      event.data &&
      typeof event.data.order_reference === "string"
    ) {
      await fulfillOrder(event.data.order_reference, event.data);
    }

    res.json({ received: true });
  }),
);

export default router;
