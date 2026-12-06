import { prisma } from "../lib/prisma.js";
import { HttpError } from "../middleware/error.js";

const DEFAULT_CREDITS: Record<string, number> = { FREE: 25, PRO: 500, BUSINESS: 2000 };

export async function ensureSubscription(userId: string) {
  const existing = await prisma.subscription.findUnique({ where: { userId } });
  if (existing) return existing;
  return prisma.subscription.create({ data: { userId, tier: "FREE" } });
}

async function planCreditsFor(tier: string): Promise<number> {
  const plan = await prisma.subscriptionPlan.findUnique({
    where: { tier: tier as "FREE" | "PRO" | "BUSINESS" },
  });
  return plan?.aiCredits ?? DEFAULT_CREDITS[tier] ?? 25;
}

export async function remainingCredits(userId: string) {
  const sub = await ensureSubscription(userId);
  const total = await planCreditsFor(sub.tier);
  return Math.max(0, total - sub.aiCreditsUsed);
}

/** Throws 402 when the user is out of credits. */
export async function assertCredits(userId: string, cost = 1) {
  const remaining = await remainingCredits(userId);
  if (remaining < cost) {
    throw new HttpError(402, "AI credits exhausted. Upgrade your plan to continue.", {
      code: "CREDITS_EXHAUSTED",
      details: { remaining, required: cost },
    });
  }
  return remaining;
}

export async function consumeCredits(userId: string, cost = 1) {
  await ensureSubscription(userId);
  await prisma.subscription.update({
    where: { userId },
    data: { aiCreditsUsed: { increment: cost } },
  });
}

/** Monthly reset — called by the scheduler worker. */
export async function resetMonthlyCredits() {
  await prisma.subscription.updateMany({ data: { aiCreditsUsed: 0, aiCreditsReset: new Date() } });
}
