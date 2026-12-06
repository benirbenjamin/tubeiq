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
      aiCredits: 25,
      maxChannels: 1,
      maxVideosAnalyzed: 20,
      thumbnailGeneration: false,
      competitorAnalysis: false,
      features: ["1 channel", "Basic analysis", "25 AI credits/mo", "20 video analyses"],
    },
    {
      tier: "PRO" as const,
      name: "Pro",
      priceMonthly: 19,
      priceYearly: 190,
      aiCredits: 500,
      maxChannels: 3,
      maxVideosAnalyzed: 500,
      thumbnailGeneration: true,
      competitorAnalysis: false,
      features: [
        "3 channels",
        "Full channel analysis",
        "500 AI credits/mo",
        "Thumbnail generation",
        "Advanced SEO",
        "30-day content calendar",
        "Historical analytics",
      ],
    },
    {
      tier: "BUSINESS" as const,
      name: "Business",
      priceMonthly: 49,
      priceYearly: 490,
      aiCredits: 2000,
      maxChannels: 10,
      maxVideosAnalyzed: 5000,
      thumbnailGeneration: true,
      competitorAnalysis: true,
      features: [
        "10 channels",
        "2,000 AI credits/mo",
        "Competitor analysis",
        "Advanced reporting",
        "More optimization operations",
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
