import rateLimit from "express-rate-limit";
import type { Request } from "express";

const isAdminRequest = (req: Request) => req.user?.role === "ADMIN";

const common = {
  standardHeaders: "draft-7" as const,
  legacyHeaders: false,
  skip: isAdminRequest,
};

export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 240,
  ...common,
  message: { error: "Too many requests, slow down." },
});

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-7" as const,
  legacyHeaders: false,
  message: { error: "Too many authentication attempts. Try again later." },
});

export const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  ...common,
  message: { error: "AI rate limit reached. Please wait a moment." },
});
