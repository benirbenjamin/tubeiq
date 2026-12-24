import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  const plans = [
    {
      tier: "FREE" as const,
      name: "Free",
      priceMonthly: 0,
      priceYearly: 0,
      aiCredits: 15,
      maxChannels: 1,
      maxVideosAnalyzed: 20,
      thumbnailGeneration: false,
      competitorAnalysis: false,
      features: ["1 channel", "15 AI credits/mo", "Basic channel & video analysis", "20 video analyses"],
    },
    {
      tier: "PRO" as const,
      name: "Pro",
      priceMonthly: 5,
      priceYearly: 50,
      aiCredits: 80,
      maxChannels: 3,
      maxVideosAnalyzed: 500,
      thumbnailGeneration: true,
      competitorAnalysis: false,
      features: [
        "3 channels",
        "80 AI credits/mo",
        "Thumbnail generation",
        "Advanced SEO tools",
        "30-day content calendar",
        "Historical analytics",
      ],
    },
    {
      tier: "BUSINESS" as const,
      name: "Business",
      priceMonthly: 14,
      priceYearly: 140,
      aiCredits: 240,
      maxChannels: 10,
      maxVideosAnalyzed: 5000,
      thumbnailGeneration: true,
      competitorAnalysis: true,
      features: [
        "10 channels",
        "240 AI credits/mo",
        "Competitor analysis",
        "Advanced reporting",
        "2x optimization operations",
        "Priority support",
      ],
    },
  ];

  for (const plan of plans) {
    await prisma.subscriptionPlan.upsert({
      where: { tier: plan.tier },
      update: plan,
      create: plan,
    });
  }

  // Optional demo admin (only when SEED_ADMIN_PASSWORD is provided).
  const adminEmail = process.env.ADMIN_EMAIL;
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  if (adminEmail && adminPassword) {
    const passwordHash = await bcrypt.hash(adminPassword, 12);
    await prisma.user.upsert({
      where: { email: adminEmail.toLowerCase() },
      update: { role: "ADMIN", emailVerified: true },
      create: {
        email: adminEmail.toLowerCase(),
        fullName: "TubeIQ Admin",
        passwordHash,
        role: "ADMIN",
        emailVerified: true,
        profile: { create: {} },
        subscription: { create: { tier: "BUSINESS" } },
      },
    });
    console.log(`Admin account ready: ${adminEmail}`);
  }

  console.log("Seed complete: subscription plans upserted.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
