import pino from "pino";
import { env } from "../config/env.js";

export const logger = pino({
  level: env.NODE_ENV === "production" ? "info" : "debug",
  redact: {
    paths: [
      "req.headers.cookie",
      "req.headers.authorization",
      "password",
      "*.password",
      "*.passwordHash",
      "*.accessToken",
      "*.refreshToken",
      "OPENAI_API_KEY",
    ],
    censor: "[redacted]",
  },
});
