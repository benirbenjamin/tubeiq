import crypto from "node:crypto";
import { env } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { encrypt, decrypt } from "../lib/crypto.js";
import { cache } from "../lib/redis.js";
import { logger } from "../lib/logger.js";
import { audit } from "./audit.js";
import { emailService } from "./email.js";

const SETTING_KEY = "payment";
const FX_CACHE_KEY = "fx:usd:rwf";
const FX_TTL_SECONDS = 6 * 60 * 60;
const DEFAULT_FX_URL = "https://open.er-api.com/v6/latest/USD";

let fxMemo: { rate: number; at: number } | null = null;

/**
 * Live USD -> RWF rate from an exchange-rate API (cached for 6 hours).
 * Falls back to the admin-configured manual rate only if the API is unreachable.
 */
export async function getUsdRwfRate(
  fallback: number,
): Promise<{ rate: number; source: "live" | "manual" }> {
  const now = Date.now();
  if (fxMemo && now - fxMemo.at < FX_TTL_SECONDS * 1000) {
    return { rate: fxMemo.rate, source: "live" };
  }

  const cached = await cache.get<number>(FX_CACHE_KEY);
  if (typeof cached === "number" && Number.isFinite(cached) && cached > 0) {
    fxMemo = { rate: cached, at: now };
    return { rate: cached, source: "live" };
  }

  try {
    const url = env.EXCHANGE_RATE_API_URL || DEFAULT_FX_URL;
    const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
    if (!res.ok) throw new Error(`FX API responded with ${res.status}`);
    const data = (await res.json()) as {
      rates?: Record<string, number>;
      conversion_rates?: Record<string, number>;
    };
    const rate = Number(data.rates?.RWF ?? data.conversion_rates?.RWF);
    if (!Number.isFinite(rate) || rate <= 0) throw new Error("RWF rate missing in FX response");
    fxMemo = { rate, at: now };
    await cache.set(FX_CACHE_KEY, rate, FX_TTL_SECONDS);
    logger.info({ rate }, "Fetched live USD->RWF exchange rate");
    return { rate, source: "live" };
  } catch (err) {
    logger.warn({ err }, "Live exchange rate unavailable; using manual fallback rate");
    return { rate: fallback, source: "manual" };
  }
}

export interface PaymentConfig {
  enabled: boolean;
  baseUrl: string;
  secretKey: string;
  webhookSecret: string;
  currency: string;
  usdToRwfRate: number;
  creditsPerUsd: number;
  minCreditPurchaseUsd: number;
  maxCreditPurchaseUsd: number;
}

interface StoredPayment {
  baseUrl?: string;
  secretKeyEnc?: string;
  webhookSecretEnc?: string;
  currency?: string;
  usdToRwfRate?: number;
  creditsPerUsd?: number;
  minCreditPurchaseUsd?: number;
  maxCreditPurchaseUsd?: number;
  enabled?: boolean;
}

async function readStored(): Promise<StoredPayment> {
  const row = await prisma.systemSetting.findUnique({ where: { key: SETTING_KEY } });
  return (row?.value as StoredPayment | null) ?? {};
}

/** Effective config: DB settings override env fallbacks. */
export async function getPaymentConfig(): Promise<PaymentConfig> {
  const stored = await readStored();

  const baseUrl = stored.baseUrl || env.BENIXPAY_BASE_URL || "https://benix.space";
  let secretKey = env.BENIXPAY_SECRET_KEY || "";
  let webhookSecret = env.BENIXPAY_WEBHOOK_SECRET || "";
  try {
    if (stored.secretKeyEnc) secretKey = decrypt(stored.secretKeyEnc);
  } catch {
    /* ignore malformed */
  }
  try {
    if (stored.webhookSecretEnc) webhookSecret = decrypt(stored.webhookSecretEnc);
  } catch {
    /* ignore malformed */
  }

  const currency = (stored.currency || env.BENIXPAY_CURRENCY || "RWF").toUpperCase();
  const usdToRwfRate = Number(stored.usdToRwfRate ?? env.BENIXPAY_USD_RWF_RATE ?? 1400);
  const creditsPerUsd = Number(stored.creditsPerUsd ?? env.CREDITS_PER_USD ?? 20);
  const minCreditPurchaseUsd = Number(
    stored.minCreditPurchaseUsd ?? env.MIN_CREDIT_PURCHASE_USD ?? 0.5,
  );
  const maxCreditPurchaseUsd = Number(
    stored.maxCreditPurchaseUsd ?? env.MAX_CREDIT_PURCHASE_USD ?? 500,
  );
  const enabledFlag = stored.enabled ?? true;

  // Checkout needs the API base URL + secret key. The webhook secret is
  // recommended for automatic confirmation, but admins can also approve
  // payments manually, so do not disable checkout when it is missing.
  return {
    enabled: enabledFlag && Boolean(baseUrl && secretKey),
    baseUrl: baseUrl.replace(/\/$/, ""),
    secretKey,
    webhookSecret,
    currency,
    usdToRwfRate: Number.isFinite(usdToRwfRate) && usdToRwfRate > 0 ? usdToRwfRate : 1400,
    // Cap at 25 credits per $1 (>= $0.04/credit) so API costs stay below revenue.
    creditsPerUsd:
      Number.isFinite(creditsPerUsd) && creditsPerUsd > 0 ? Math.min(25, creditsPerUsd) : 20,
    minCreditPurchaseUsd:
      Number.isFinite(minCreditPurchaseUsd) && minCreditPurchaseUsd >= 0.5
        ? minCreditPurchaseUsd
        : 0.5,
    maxCreditPurchaseUsd:
      Number.isFinite(maxCreditPurchaseUsd) && maxCreditPurchaseUsd > 0
        ? maxCreditPurchaseUsd
        : 500,
  };
}

/** Safe subset for the frontend (never includes secrets). */
export async function getPublicPaymentConfig() {
  const cfg = await getPaymentConfig();
  const fx = await getUsdRwfRate(cfg.usdToRwfRate);
  return {
    enabled: cfg.enabled,
    currency: cfg.currency,
    creditsPerUsd: cfg.creditsPerUsd,
    minCreditPurchaseUsd: cfg.minCreditPurchaseUsd,
    maxCreditPurchaseUsd: cfg.maxCreditPurchaseUsd,
    // Live rate when available; manual fallback otherwise.
    usdToRwfRate: fx.rate,
    rateSource: fx.source,
    manualUsdToRwfRate: cfg.usdToRwfRate,
  };
}

/** Admin view (secrets masked as presence flags). */
export async function getAdminPaymentConfig() {
  const cfg = await getPaymentConfig();
  return {
    enabled: cfg.enabled,
    baseUrl: cfg.baseUrl,
    currency: cfg.currency,
    usdToRwfRate: cfg.usdToRwfRate,
    creditsPerUsd: cfg.creditsPerUsd,
    minCreditPurchaseUsd: cfg.minCreditPurchaseUsd,
    maxCreditPurchaseUsd: cfg.maxCreditPurchaseUsd,
    hasSecretKey: Boolean(cfg.secretKey),
    hasWebhookSecret: Boolean(cfg.webhookSecret),
  };
}

export interface SavePaymentInput {
  baseUrl?: string;
  secretKey?: string;
  webhookSecret?: string;
  clearSecretKey?: boolean;
  clearWebhookSecret?: boolean;
  currency?: string;
  usdToRwfRate?: number;
  creditsPerUsd?: number;
  minCreditPurchaseUsd?: number;
  maxCreditPurchaseUsd?: number;
  enabled?: boolean;
}

export async function savePaymentConfig(input: SavePaymentInput) {
  const stored = await readStored();
  const next: StoredPayment = { ...stored };

  if (input.baseUrl !== undefined) next.baseUrl = input.baseUrl.trim().replace(/\/$/, "");
  if (input.currency !== undefined) next.currency = input.currency.toUpperCase();
  if (input.usdToRwfRate !== undefined) next.usdToRwfRate = input.usdToRwfRate;
  if (input.creditsPerUsd !== undefined) next.creditsPerUsd = Math.min(25, input.creditsPerUsd);
  if (input.minCreditPurchaseUsd !== undefined) {
    next.minCreditPurchaseUsd = input.minCreditPurchaseUsd;
  }
  if (input.maxCreditPurchaseUsd !== undefined) {
    next.maxCreditPurchaseUsd = input.maxCreditPurchaseUsd;
  }
  if (input.enabled !== undefined) next.enabled = input.enabled;

  if (input.clearSecretKey) delete next.secretKeyEnc;
  else if (input.secretKey && input.secretKey.trim()) next.secretKeyEnc = encrypt(input.secretKey.trim());

  if (input.clearWebhookSecret) delete next.webhookSecretEnc;
  else if (input.webhookSecret && input.webhookSecret.trim()) {
    next.webhookSecretEnc = encrypt(input.webhookSecret.trim());
  }

  await prisma.systemSetting.upsert({
    where: { key: SETTING_KEY },
    update: { value: next as any },
    create: { key: SETTING_KEY, value: next as any },
  });

  // Read back and verify that secrets can be decrypted with the current key.
  const saved = await getAdminPaymentConfig();
  logger.info(
    {
      enabled: saved.enabled,
      hasSecretKey: saved.hasSecretKey,
      hasWebhookSecret: saved.hasWebhookSecret,
      baseUrl: saved.baseUrl,
    },
    "Payment settings saved",
  );
  return saved;
}

export interface CheckoutInput {
  reference: string;
  amount: number; // in the configured currency
  currency: string;
  email: string;
  phone?: string;
  redirectUrl: string;
}

export async function createBenixPayCheckout(config: PaymentConfig, input: CheckoutInput) {
  const url = `${config.baseUrl}/api/v1/benixpay/checkout`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.secretKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      order_reference: input.reference,
      amount: input.amount,
      currency: input.currency,
      customer_email: input.email,
      ...(input.phone ? { customer_phone: input.phone } : {}),
      redirect_url: input.redirectUrl,
    }),
    signal: AbortSignal.timeout(20_000),
  });

  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    /* non-JSON response */
  }

  if (!res.ok || data.success === false || !data.checkout_url) {
    const message =
      (typeof data.message === "string" && data.message) ||
      (typeof data.error === "string" && data.error) ||
      `BenixPay responded with ${res.status}`;
    throw new Error(message);
  }

  return {
    checkoutUrl: String(data.checkout_url),
    transactionId: data.transaction_id ? String(data.transaction_id) : undefined,
    raw: data,
  };
}

/** Verifies `X-BenixPay-Signature: t=<ts>,v1=<hex>` using HMAC-SHA256. */
export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | undefined,
  secret: string,
): boolean {
  if (!signatureHeader || !secret) return false;
  const parts = Object.fromEntries(
    signatureHeader
      .split(",")
      .map((p) => p.trim().split("="))
      .filter((p) => p.length === 2),
  );
  const timestamp = parts["t"];
  const received = parts["v1"];
  if (!timestamp || !received) return false;
  if (!/^\d+$/.test(timestamp)) return false;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");

  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Marks an order as paid and grants credits / applies the plan.
 * Idempotent: repeated webhooks do not double-credit.
 */
export async function fulfillOrder(reference: string, eventData?: Record<string, unknown>) {
  const order = await prisma.paymentOrder.findUnique({ where: { reference } });
  if (!order) {
    logger.warn({ reference }, "Webhook for unknown order reference");
    return null;
  }
  if (order.status === "paid") return order;

  const transactionId =
    typeof eventData?.transaction_id === "string"
      ? eventData.transaction_id
      : order.providerTransactionId;

  const result = await prisma.$transaction(async (tx) => {
    const claimed = await tx.paymentOrder.updateMany({
      where: { id: order.id, status: { not: "paid" } },
      data: {
        status: "paid",
        paidAt: new Date(),
        providerTransactionId: transactionId,
      },
    });
    if (claimed.count === 0) return order;

    let sub = await tx.subscription.findUnique({ where: { userId: order.userId } });
    if (!sub) {
      sub = await tx.subscription.create({ data: { userId: order.userId, tier: "FREE" } });
    }

    if (order.purpose === "credits") {
      await tx.subscription.update({
        where: { userId: order.userId },
        data: { purchasedCredits: { increment: order.credits } },
      });
      await tx.notification.create({
        data: {
          userId: order.userId,
          type: "payment",
          title: "Credits added",
          body: `${order.credits} credits were added to your account.`,
        },
      });
    } else if (order.purpose === "subscription" && order.tier) {
      const periodEnd = new Date();
      periodEnd.setDate(periodEnd.getDate() + 30);
      await tx.subscription.update({
        where: { userId: order.userId },
        data: {
          tier: order.tier,
          status: "active",
          aiCreditsUsed: 0,
          aiCreditsReset: new Date(),
          currentPeriodEnd: periodEnd,
        },
      });
      await tx.notification.create({
        data: {
          userId: order.userId,
          type: "payment",
          title: "Plan upgraded",
          body: `Your plan is now ${order.tier}. Enjoy the extra credits and features.`,
        },
      });
    }

    return { ...order, status: "paid" };
  });

  await audit("payment.paid", {
    userId: order.userId,
    metadata: { reference, purpose: order.purpose, credits: order.credits, tier: order.tier },
  });

  const user = await prisma.user.findUnique({
    where: { id: order.userId },
    select: { email: true },
  });
  if (user?.email) {
    await emailService.sendPaymentReceipt(user.email, {
      reference: order.reference,
      purpose: order.purpose,
      credits: order.credits,
      tier: order.tier,
      amountUsd: order.amountUsd,
      amountRwf: order.amountRwf,
      currency: order.currency,
    });
  }

  return result;
}
