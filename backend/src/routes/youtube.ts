import { Router } from "express";
import type { Request } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { env, isProd } from "../config/env.js";
import { randomToken, encrypt, decrypt } from "../lib/crypto.js";
import { cache } from "../lib/redis.js";
import { getAuthUrl, exchangeCodeForTokens, fetchMyChannels, revokeConnection } from "../services/youtube.js";
import { enqueue } from "../workers/queues.js";
import { syncChannel } from "../services/sync.js";
import { ensureSubscription } from "../services/credits.js";
import { asyncHandler, HttpError } from "../middleware/error.js";
import { requireAuth, requireVerified } from "../middleware/auth.js";
import { audit } from "../services/audit.js";
import { logger } from "../lib/logger.js";

const router = Router();

// In-memory fallback for OAuth state when Redis is unavailable.
interface OAuthState {
  userId: string;
  redirectUri: string;
}
const stateFallback = new Map<string, OAuthState & { exp: number }>();

function requestOrigin(req: Request): string {
  const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "https")
    .split(",")[0]
    .trim();
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "")
    .split(",")[0]
    .trim();
  return `${proto}://${host}`;
}

async function storeState(state: string, payload: OAuthState) {
  stateFallback.set(state, { ...payload, exp: Date.now() + 10 * 60 * 1000 });
  await cache.set(`oauth:state:${state}`, payload, 600);
}

async function consumeState(state: string): Promise<OAuthState | null> {
  const fromRedis = await cache.get<OAuthState>(`oauth:state:${state}`);
  if (fromRedis && fromRedis.userId) return fromRedis;
  const mem = stateFallback.get(state);
  if (mem && mem.exp > Date.now()) {
    stateFallback.delete(state);
    return { userId: mem.userId, redirectUri: mem.redirectUri };
  }
  return null;
}

/** Returns the Google consent URL for the logged-in user. */
router.get(
  "/oauth/start",
  requireAuth,
  requireVerified,
  asyncHandler(async (req, res) => {
    // Enforce the plan's channel limit, except when reconnecting an existing
    // Google connection to refresh permissions/scopes.
    const reconnect = req.query.reconnect === "1" || req.query.reconnect === "true";
    const sub = await ensureSubscription(req.user!.id);
    const plan = await prisma.subscriptionPlan.findUnique({ where: { tier: sub.tier } });
    const maxChannels =
      plan?.maxChannels ?? (sub.tier === "BUSINESS" ? 10 : sub.tier === "PRO" ? 3 : 1);
    const owned = await prisma.youTubeChannel.count({ where: { userId: req.user!.id } });
    if (!reconnect && owned >= maxChannels) {
      throw new HttpError(
        403,
        `Your ${sub.tier} plan allows up to ${maxChannels} channel(s). Upgrade to connect more.`,
      );
    }

    const state = randomToken(24);
    const origin = requestOrigin(req);
    const redirectUri = env.GOOGLE_REDIRECT_URI || `${origin}/api/youtube/oauth/callback`;

    // Persist the OAuth state in an encrypted HTTP-only cookie so it works
    // across serverless invocations without Redis.
    const payload = encrypt(
      JSON.stringify({
        state,
        userId: req.user!.id,
        redirectUri,
        exp: Date.now() + 10 * 60 * 1000,
      }),
    );
    res.cookie("tubeiq_oauth_state", payload, {
      httpOnly: true,
      secure: isProd,
      sameSite: "lax",
      maxAge: 10 * 60 * 1000,
      path: "/",
    });
    await storeState(state, { userId: req.user!.id, redirectUri });
    const url = getAuthUrl(state, redirectUri);
    res.json({ url });
  }),
);

/** Google redirects here. Validates state, stores encrypted tokens, syncs channels. */
router.get(
  "/oauth/callback",
  asyncHandler(async (req, res) => {
    const origin = requestOrigin(req);
    const { code, state, error } = req.query as Record<string, string | undefined>;
    if (error) return res.redirect(`${origin}/channels?error=${encodeURIComponent(error)}`);
    if (!code || !state) return res.redirect(`${origin}/channels?error=missing_code`);

    let stateData: OAuthState | null = null;
    const cookiePayload = req.cookies?.["tubeiq_oauth_state"];
    if (cookiePayload) {
      try {
        const parsed = JSON.parse(decrypt(cookiePayload)) as {
          state: string;
          userId: string;
          redirectUri: string;
          exp: number;
        };
        if (parsed.state === state && parsed.exp > Date.now()) {
          stateData = { userId: parsed.userId, redirectUri: parsed.redirectUri };
        }
      } catch {
        /* fall through to server-side state */
      }
    }
    res.clearCookie("tubeiq_oauth_state", { path: "/" });
    if (!stateData) stateData = await consumeState(state);
    if (!stateData) return res.redirect(`${origin}/channels?error=invalid_state`);
    const { userId, redirectUri } = stateData;

    const result = await exchangeCodeForTokens(code, redirectUri);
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
      // Kick off full sync in the background; on serverless (no queue) run it inline.
      const { enqueued } = await enqueue({
        queue: "channel-sync",
        name: "sync-channel",
        data: { channelId: channel.id },
      });
      if (!enqueued) {
        try {
          await syncChannel(channel.id);
        } catch (err) {
          logger.error({ err, channelId: channel.id }, "Initial channel sync failed");
        }
      }
    }

    await audit("youtube.connected", {
      userId,
      metadata: { channels: snapshots.length },
      ipAddress: req.ip,
    });

    res.redirect(`${origin}/channels?connected=1`);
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
    res.json({
      connections: connections.map((c) => ({
        ...c,
        channels: c.channels.map((ch) => ({ ...ch, subscriberCount: Number(ch.subscriberCount) })),
      })),
    });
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
