import type { Response } from "express";
import { prisma } from "../lib/prisma.js";
import { sha256, randomToken } from "../lib/crypto.js";
import { SESSION_COOKIE, DEVICE_COOKIE, sessionCookieOptions } from "../middleware/auth.js";
import { isProd } from "../config/env.js";

export interface SessionMeta {
  ipAddress?: string;
  userAgent?: string;
}

export async function createSession(
  userId: string,
  remember: boolean,
  res: Response,
  meta: SessionMeta = {},
) {
  const raw = randomToken(32);
  const days = remember ? 30 : 1;
  const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

  const session = await prisma.session.create({
    data: {
      userId,
      tokenHash: sha256(raw),
      remembered: remember,
      expiresAt,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    },
  });

  res.cookie(SESSION_COOKIE, raw, sessionCookieOptions(days));

  if (remember) {
    const deviceRaw = randomToken(24);
    const deviceHash = sha256(deviceRaw);
    res.cookie(DEVICE_COOKIE, deviceRaw, sessionCookieOptions(30));
    await prisma.rememberedDevice.upsert({
      where: { userId_deviceHash: { userId, deviceHash } },
      update: { lastUsedAt: new Date(), label: meta.userAgent?.slice(0, 120) },
      create: {
        userId,
        deviceHash,
        label: meta.userAgent?.slice(0, 120),
        lastUsedAt: new Date(),
      },
    });
  }

  return session;
}

export async function revokeSession(sessionId: string) {
  await prisma.session.update({
    where: { id: sessionId },
    data: { revokedAt: new Date() },
  });
}

export async function revokeAllSessions(userId: string, exceptId?: string) {
  await prisma.session.updateMany({
    where: { userId, revokedAt: null, ...(exceptId ? { id: { not: exceptId } } : {}) },
    data: { revokedAt: new Date() },
  });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(SESSION_COOKIE, { path: "/", secure: isProd, sameSite: "lax" });
}
