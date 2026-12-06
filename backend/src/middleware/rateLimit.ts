import rateLimit from "express-rate-limit";

const common = {
  standardHeaders: "draft-7" as const,
  legacyHeaders: false,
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
  ...common,
  message: { error: "Too many authentication attempts. Try again later." },
});

export const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  ...common,
  message: { error: "AI rate limit reached. Please wait a moment." },
});
