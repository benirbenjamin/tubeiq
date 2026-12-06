import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { env } from "../config/env.js";
import { randomToken, encrypt, decrypt } from "../lib/crypto.js";
import { cache } from "../lib/redis.js";
import { getAuthUrl, exchangeCodeForTokens, fetchMyChannels, revokeConnection } from "../services/youtube.js";
import { enqueue } from "../workers/queues.js";
import { asyncHandler, HttpError } from "../middleware/error.js";
import { requireAuth, requireVerified } from "../middleware/auth.js";
import { audit } from "../services/audit.js";
import { logger } from "../lib/logger.js";

const router = Router();

// In-memory fallback for OAuth state when Redis is unavailable.
const stateFallback = new Map<string, { userId: string; exp: number }>();

async function storeState(state: string, userId: string) {
  stateFallback.set(state, { userId, exp: Date.now() + 10 * 60 * 1000 });
  await cache.set(`oauth:state:${state}`, userId, 600);
}

async function consumeState(state: string): Promise<string | null> {
  const fromRedis = await cache.get<string>(`oauth:state:${state}`);
  if (fromRedis) return fromRedis;
  const mem = stateFallback.get(state);
  if (mem && mem.exp > Date.now()) {
    stateFallback.delete(state);
    return mem.userId;
  }
  return null;
}

/** Returns the Google consent URL for the logged-in user. */
router.get(
  "/oauth/start",
  requireAuth,
  requireVerified,
  asyncHandler(async (req, res) => {
    const state = randomToken(24);
    await storeState(state, req.user!.id);
    const url = getAuthUrl(state);
    res.json({ url });
  }),
);

/** Google redirects here. Validates state, stores encrypted tokens, syncs channels. */
router.get(
  "/oauth/callback",
  asyncHandler(async (req, res) => {
    const { code, state, error } = req.query as Record<string, string | undefined>;
    if (error) return res.redirect(`${env.APP_URL}/channels?error=${encodeURIComponent(error)}`);
    if (!code || !state) return res.redirect(`${env.APP_URL}/channels?error=missing_code`);

    const userId = await consumeState(state);
    if (!userId) return res.redirect(`${env.APP_URL}/channels?error=invalid_state`);

    const result = await exchangeCodeForTokens(code);
    if (!result.refreshToken) {
      // Without a refresh token we cannot keep access alive.
      logger.warn({ userId }, "No refresh token returned by Google");
    }

    const connection = await prisma.youTubeConnection.upsert({
      where: { userId_googleSub: { userId, googleSub: result.identity.sub || "unknown" } },
      update: {
        accessToken: encrypt(result.accessToken),
        refreshToken: result.refreshToken
          ? encrypt(result.refreshToken)
          : undefined,
        scope: result.scope,
        tokenExpiry: result.expiryDate ? new Date(result.expiryDate) : null,
        email: result.identity.email,
        revoked: false,
      },
      create: {
        userId,
        googleSub: result.identity.sub || "unknown",
        email: result.identity.email,
        accessToken: encrypt(result.accessToken),
        refreshToken: encrypt(result.refreshToken),
        scope: result.scope,
        tokenExpiry: result.expiryDate ? new Date(result.expiryDate) : null,
      },
    });

    // Fetch & store channels.
    const snapshots = await fetchMyChannels(connection.id);
    for (const c of snapshots) {
      const channel = await prisma.youTubeChannel.upsert({
        where: { youtubeId: c.youtubeId },
        update: {
          userId,
          connectionId: connection.id,
          title: c.title,
          handle: c.handle,
          description: c.description,
          avatarUrl: c.avatarUrl,
          bannerUrl: c.bannerUrl,
          subscriberCount: BigInt(c.subscriberCount),
          viewCount: BigInt(c.viewCount),
          videoCount: c.videoCount,
          keywords: c.keywords,
          country: c.country,
          syncStatus: "idle",
        },
        create: {
          userId,
          connectionId: connection.id,
          youtubeId: c.youtubeId,
          title: c.title,
          handle: c.handle,
          description: c.description,
          avatarUrl: c.avatarUrl,
          bannerUrl: c.bannerUrl,
          subscriberCount: BigInt(c.subscriberCount),
          viewCount: BigInt(c.viewCount),
          videoCount: c.videoCount,
          keywords: c.keywords,
          country: c.country,
        },
      });
      // Kick off full sync in the background.
      await enqueue({ queue: "channel-sync", name: "sync-channel", data: { channelId: channel.id } });
    }

    await audit("youtube.connected", {
      userId,
      metadata: { channels: snapshots.length },
      ipAddress: req.ip,
    });

    res.redirect(`${env.APP_URL}/channels?connected=1`);
  }),
);

router.get(
  "/connections",
  requireAuth,
  asyncHandler(async (req, res) => {
    const connections = await prisma.youTubeConnection.findMany({
      where: { userId: req.user!.id },
      select: {
        id: true,
        email: true,
        revoked: true,
        createdAt: true,
        channels: {
          select: {
            id: true,
            youtubeId: true,
            title: true,
            avatarUrl: true,
            subscriberCount: true,
            videoCount: true,
            syncStatus: true,
            lastSyncedAt: true,
          },
        },
      },
    });
    res.json({ connections });
  }),
);

router.delete(
  "/connections/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    const conn = await prisma.youTubeConnection.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (!conn) throw new HttpError(404, "Connection not found");

    await revokeConnection(conn.id);
    await prisma.youTubeConnection.delete({ where: { id: conn.id } });
    await audit("youtube.disconnected", { userId: req.user!.id, ipAddress: req.ip });
    res.json({ ok: true });
  }),
);

export default router;
