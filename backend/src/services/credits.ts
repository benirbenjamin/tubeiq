import { prisma } from "../lib/prisma.js";
import { HttpError } from "../middleware/error.js";

const DEFAULT_CREDITS: Record<string, number> = { FREE: 15, PRO: 80, BUSINESS: 240 };

/** Admins get unlimited AI usage: no credit checks or credit deductions. */
export async function isAdminUser(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  return user?.role === "ADMIN";
}

export async function ensureSubscription(userId: string) {
  let sub = await prisma.subscription.findUnique({ where: { userId } });
  if (!sub) {
    sub = await prisma.subscription.create({ data: { userId, tier: "FREE" } });
  }

  // Lazy monthly reset: no worker required. Resets only the monthly allowance
  // usage; purchased credits always remain available.
  const startOfMonth = new Date();
  startOfMonth.setUTCDate(1);
  startOfMonth.setUTCHours(0, 0, 0, 0);
  if (sub.aiCreditsReset < startOfMonth) {
    sub = await prisma.subscription.update({
      where: { userId },
      data: { aiCreditsUsed: 0, aiCreditsReset: new Date() },
    });
  }
  return sub;
}

export async function planCreditsFor(tier: string): Promise<number> {
  const plan = await prisma.subscriptionPlan.findUnique({
    where: { tier: tier as "FREE" | "PRO" | "BUSINESS" },
  });
  return plan?.aiCredits ?? DEFAULT_CREDITS[tier] ?? 15;
}

export async function remainingCredits(userId: string) {
  const sub = await ensureSubscription(userId);
  const monthly = await planCreditsFor(sub.tier);
  const total = monthly + sub.purchasedCredits;
  return Math.max(0, total - sub.aiCreditsUsed);
}

/** Throws 402 when the user is out of credits. Admins are unlimited. */
export async function assertCredits(userId: string, cost = 1) {
  if (await isAdminUser(userId)) return Number.MAX_SAFE_INTEGER;
  const remaining = await remainingCredits(userId);
  if (remaining < cost) {
    throw new HttpError(402, "AI credits exhausted. Buy more credits or upgrade your plan.", {
      code: "CREDITS_EXHAUSTED",
      details: { remaining, required: cost },
    });
  }
  return remaining;
}

export async function consumeCredits(userId: string, cost = 1) {
  if (await isAdminUser(userId)) return;
  await ensureSubscription(userId);
  await prisma.subscription.update({
    where: { userId },
    data: { aiCreditsUsed: { increment: cost } },
  });
}

/** Adds purchased credits to the user's persistent balance. */
export async function addPurchasedCredits(userId: string, credits: number) {
  await ensureSubscription(userId);
  await prisma.subscription.update({
    where: { userId },
    data: { purchasedCredits: { increment: Math.max(0, Math.floor(credits)) } },
  });
}

/** Applies a plan change. Idempotent so credits can't be reset by switching. */
export async function applyPlan(userId: string, tier: "FREE" | "PRO" | "BUSINESS") {
  const existing = await ensureSubscription(userId);
  if (existing.tier === tier) return existing;
  const periodEnd = new Date();
  periodEnd.setDate(periodEnd.getDate() + 30);
  return prisma.subscription.update({
    where: { userId },
    data: {
      tier,
      status: "active",
      aiCreditsUsed: 0,
      aiCreditsReset: new Date(),
      currentPeriodEnd: periodEnd,
    },
  });
}

/** Monthly reset — kept for the optional scheduler worker. */
export async function resetMonthlyCredits() {
  await prisma.subscription.updateMany({ data: { aiCreditsUsed: 0, aiCreditsReset: new Date() } });
}
