import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { logger } from "./lib/logger.js";
import { prisma } from "./lib/prisma.js";

const app = createApp();

const server = app.listen(env.PORT, () => {
  logger.info(`🚀 TubeIQ API listening on ${env.BACKEND_URL} (port ${env.PORT})`);
  logger.info(`   Allowed frontend origins: ${env.FRONTEND_URL}`);
  if (!env.OPENAI_MODEL) logger.warn("⚠️  OPENAI_MODEL is not set — AI features will fail. Run `npm run ai:verify`.");
});

async function shutdown(signal: string) {
  logger.info(`${signal} received, shutting down...`);
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
