import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const schema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default(process.env.VERCEL ? "production" : "development"),
  PORT: z.coerce.number().default(4000),

  DATABASE_URL: z.string().min(1),
  // Optional: used only by the migration script when your provider requires an
  // unpooled/direct connection. Falls back to DATABASE_URL.
  DIRECT_URL: z.string().optional(),

  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().optional(),
  OPENAI_IMAGE_MODEL: z.string().optional(),
  OPENAI_IMAGE_BASE_URL: z.string().optional(),

  DEEPSEEK_API_KEY: z.string().optional(),
  DEEPSEEK_BASE_URL: z.string().optional(),
  DEEPSEEK_MODEL: z.string().optional(),
  AI_TEXT_PROVIDER: z.enum(["deepseek", "openai"]).optional(),

  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_REDIRECT_URI: z.string().optional(),
  YOUTUBE_API_KEY: z.string().optional(),

  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  // SMTP fallback / alternative provider
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().optional(),
  SMTP_SECURE: z.string().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().optional(),
  ADMIN_NOTIFY_EMAIL: z.string().optional(),

  // BenixPay (optional env fallback; admin can also configure in the panel).
  BENIXPAY_BASE_URL: z.string().optional(),
  BENIXPAY_SECRET_KEY: z.string().optional(),
  BENIXPAY_WEBHOOK_SECRET: z.string().optional(),
  BENIXPAY_CURRENCY: z.string().optional(),
  BENIXPAY_USD_RWF_RATE: z.coerce.number().optional(),
  EXCHANGE_RATE_API_URL: z.string().optional(),
  CREDITS_PER_USD: z.coerce.number().optional(),
  MIN_CREDIT_PURCHASE_USD: z.coerce.number().optional(),
  MAX_CREDIT_PURCHASE_USD: z.coerce.number().optional(),

  SESSION_SECRET: z.string().min(8),
  JWT_SECRET: z.string().min(8),
  ENCRYPTION_KEY: z.string().min(16),

  // Optional. When unset, background queues are disabled and work runs inline.
  REDIS_URL: z.string().optional(),

  APP_URL: z.string().optional(),
  FRONTEND_URL: z.string().optional(),
  BACKEND_URL: z.string().optional(),
  CORS_ORIGINS: z.string().optional(),

  ADMIN_EMAIL: z.string().email().optional(),

  FREE_AI_CREDITS: z.coerce.number().default(25),
  PRO_AI_CREDITS: z.coerce.number().default(500),
  BUSINESS_AI_CREDITS: z.coerce.number().default(2000),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  // eslint-disable-next-line no-console
  console.error("❌ Invalid environment variables:\n", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const data = parsed.data;

// On Vercel these are provided automatically, so APP_URL/FRONTEND_URL/
// BACKEND_URL/GOOGLE_REDIRECT_URI usually need not be set manually.
const vercelUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  : process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : undefined;

const appUrl = data.APP_URL || vercelUrl || "http://localhost:5173";
const backendUrl = data.BACKEND_URL || vercelUrl || "http://localhost:4000";

export const env = {
  ...data,
  APP_URL: appUrl,
  FRONTEND_URL: data.FRONTEND_URL || appUrl,
  BACKEND_URL: backendUrl,
  // Optional. When unset, the OAuth redirect URI is derived per-request from
  // the domain the user is visiting (falling back to BACKEND_URL).
  GOOGLE_REDIRECT_URI: data.GOOGLE_REDIRECT_URI,
  // With a Resend key but no custom sender, fall back to Resend's test sender
  // so password reset / verification emails still work.
  EMAIL_FROM: data.EMAIL_FROM || (data.RESEND_API_KEY ? "TubeIQ <onboarding@resend.dev>" : undefined),
};

export const isProd = env.NODE_ENV === "production";

export const corsOrigins = [
  env.FRONTEND_URL,
  env.APP_URL,
  ...(env.CORS_ORIGINS ? env.CORS_ORIGINS.split(",").map((s) => s.trim()) : []),
].filter(Boolean);
