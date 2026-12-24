import type { Request, Response, NextFunction } from "express";
import { prisma } from "../lib/prisma.js";
import { sha256 } from "../lib/crypto.js";
import { isProd } from "../config/env.js";

export const SESSION_COOKIE = "tubeiq_session";
export const DEVICE_COOKIE = "tubeiq_device";

export function sessionCookieOptions(maxAgeDays = 1) {
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax" as const,
    path: "/",
    maxAge: maxAgeDays * 24 * 60 * 60 * 1000,
  };
}

/**
 * Loads the session + user from the session cookie.
 * Anonymous requests pass through with req.user undefined.
 */
export async function loadSession(req: Request, _res: Response, next: NextFunction) {
  try {
    const raw = req.cookies?.[SESSION_COOKIE];
    if (!raw) return next();

    const tokenHash = sha256(raw);
    const session = await prisma.session.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!session || session.revokedAt || session.expiresAt < new Date()) {
      return next();
    }
    if (session.user.status !== "active") {
      return next();
    }

    req.session = session;
    req.user = session.user;

    // Sliding lastSeen (throttled to once per 10 min).
    if (Date.now() - session.lastSeenAt.getTime() > 10 * 60 * 1000) {
      prisma.session
        .update({ where: { id: session.id }, data: { lastSeenAt: new Date() } })
        .catch(() => {});
    }
    return next();
  } catch (err) {
    return next(err);
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.user || !req.session) {
    return res.status(401).json({ error: "Authentication required" });
  }
  return next();
}

export function requireVerified(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: "Authentication required" });
  if (!req.user.emailVerified) {
    return res.status(403).json({ error: "Email verification required" });
  }
  return next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: "Authentication required" });
  if (req.user.role !== "ADMIN") {
    return res.status(403).json({ error: "Administrator access required" });
  }
  return next();
}

/**
 * Lightweight CSRF hardening for cookie-based sessions.
 * Combined with SameSite=Lax cookies, requires a custom header on all
 * state-changing requests. Browsers cannot set this header cross-site
 * without a CORS preflight, which we do not allow for foreign origins.
 */
export function csrfGuard(req: Request, res: Response, next: NextFunction) {
  const method = req.method.toUpperCase();
  if (["GET", "HEAD", "OPTIONS"].includes(method)) return next();
  // Payment webhooks are authenticated by HMAC signature, not cookies.
  const fullUrl = req.originalUrl || req.url || "";
  if (fullUrl.includes("/billing/webhook")) return next();
  const header = req.headers["x-requested-with"];
  if (header !== "tubeiq") {
    return res.status(403).json({ error: "CSRF check failed" });
  }
  return next();
}
