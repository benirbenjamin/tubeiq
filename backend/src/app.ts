import express from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import pinoHttp from "pino-http";
import { randomUUID } from "node:crypto";
import { corsOrigins, env } from "./config/env.js";
import { logger } from "./lib/logger.js";
import { apiLimiter } from "./middleware/rateLimit.js";
import { csrfGuard, loadSession } from "./middleware/auth.js";
import { errorHandler, notFound } from "./middleware/error.js";

import authRoutes from "./routes/auth.js";
import youtubeRoutes from "./routes/youtube.js";
import channelRoutes from "./routes/channels.js";
import videoRoutes from "./routes/videos.js";
import aiRoutes from "./routes/ai.js";
import thumbnailRoutes from "./routes/thumbnails.js";
import optimizationRoutes from "./routes/optimization.js";
import analyticsRoutes from "./routes/analytics.js";
import competitorRoutes from "./routes/competitors.js";
import contentRoutes from "./routes/content.js";
import billingRoutes from "./routes/billing.js";
import accountRoutes from "./routes/account.js";
import adminRoutes from "./routes/admin.js";

export function createApp() {
  const app = express();

  app.set("trust proxy", 1);
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  app.use(
    cors({
      origin: (origin, cb) => {
        // Same-origin requests have no Origin header. For cross-origin, only
        // reflect the origin when it is allowlisted (no error, just no CORS).
        if (!origin) return cb(null, true);
        return cb(null, corsOrigins.includes(origin));
      },
      credentials: true,
    }),
  );
  app.use(
    express.json({
      limit: "12mb",
      // Keep the raw body for HMAC verification of payment webhooks.
      verify: (req, _res, buf) => {
        (req as unknown as { rawBody?: Buffer }).rawBody = buf;
      },
    }),
  );
  app.use(cookieParser());

  // Some serverless platforms invoke the function without the `/api` prefix.
  // Normalize so the same Express routes work locally and on Vercel.
  app.use((req, _res, next) => {
    if (!req.url.startsWith("/api") && !req.url.startsWith("/health")) {
      req.url = `/api${req.url.startsWith("/") ? req.url : `/${req.url}`}`;
    }
    next();
  });
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => (req.headers["x-request-id"] as string) ?? randomUUID(),
    }),
  );

  app.get(["/health", "/api/health"], (_req, res) => {
    res.json({
      ok: true,
      service: "tubeiq-api",
      env: env.NODE_ENV,
      time: new Date().toISOString(),
      // Presence flags (never values) to help diagnose deployment env issues.
      configured: {
        database: Boolean(process.env.DATABASE_URL),
        deepseek: Boolean(env.DEEPSEEK_API_KEY),
        openai: Boolean(env.OPENAI_API_KEY),
        google: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
        email: Boolean(env.RESEND_API_KEY && env.EMAIL_FROM),
        redis: Boolean(env.REDIS_URL),
      },
    });
  });

  app.use("/api", apiLimiter, csrfGuard, loadSession);

  app.use("/api/auth", authRoutes);
  app.use("/api/youtube", youtubeRoutes);
  app.use("/api/channels", channelRoutes);
  app.use("/api/videos", videoRoutes);
  app.use("/api/ai", aiRoutes);
  app.use("/api/thumbnails", thumbnailRoutes);
  app.use("/api/optimization", optimizationRoutes);
  app.use("/api/analytics", analyticsRoutes);
  app.use("/api/competitors", competitorRoutes);
  app.use("/api/content", contentRoutes);
  app.use("/api/billing", billingRoutes);
  app.use("/api/account", accountRoutes);
  app.use("/api/admin", adminRoutes);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
