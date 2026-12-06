import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { fetchPublicChannel, fetchPublicRecentVideos } from "../services/youtube.js";
import { ai } from "../services/openai.js";
import { asyncHandler, HttpError } from "../middleware/error.js";
import { requireAuth, requireVerified } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { aiLimiter } from "../middleware/rateLimit.js";

const router = Router();

/** Accepts @handle, a channel URL, or a raw channel id. */
function parseChannelInput(input: string): { handle?: string; id?: string; username?: string } {
  const value = input.trim();
  if (value.startsWith("UC") && value.length >= 20) return { id: value };

  const at = /(?:youtube\.com\/)?@([\w.-]+)/i.exec(value);
  if (at) return { handle: `@${at[1]}` };

  const ch = /youtube\.com\/channel\/([\w-]+)/i.exec(value);
  if (ch) return { id: ch[1] };

  const user = /youtube\.com\/user\/([\w-]+)/i.exec(value);
  if (user) return { username: user[1] };

  const custom = /youtube\.com\/c\/([\w-]+)/i.exec(value);
  if (custom) return { handle: custom[1] };

  return { handle: value.startsWith("@") ? value : `@${value}` };
}

router.get(
  "/",
  requireAuth,
  asyncHandler(async (req, res) => {
    const competitors = await prisma.competitorChannel.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: "desc" },
    });
    res.json({
      competitors: competitors.map((c) => ({
        ...c,
        subscriberCount: Number(c.subscriberCount),
        viewCount: Number(c.viewCount),
      })),
    });
  }),
);

router.post(
  "/",
  requireAuth,
  requireVerified,
  validate(z.object({ input: z.string().min(1), channelId: z.string().optional() })),
  asyncHandler(async (req, res) => {
    const parsed = parseChannelInput(req.body.input);
    const snapshot = await fetchPublicChannel(parsed);
    if (!snapshot) throw new HttpError(404, "Competitor channel not found");

    const competitor = await prisma.competitorChannel.upsert({
      where: { userId_youtubeId: { userId: req.user!.id, youtubeId: snapshot.youtubeId } },
      update: {
        title: snapshot.title,
        avatarUrl: snapshot.avatarUrl,
        subscriberCount: BigInt(snapshot.subscriberCount),
        viewCount: BigInt(snapshot.viewCount),
        videoCount: snapshot.videoCount,
        lastSyncedAt: new Date(),
      },
      create: {
        userId: req.user!.id,
        channelId: req.body.channelId ?? null,
        youtubeId: snapshot.youtubeId,
        title: snapshot.title,
        avatarUrl: snapshot.avatarUrl,
        subscriberCount: BigInt(snapshot.subscriberCount),
        viewCount: BigInt(snapshot.viewCount),
        videoCount: snapshot.videoCount,
        lastSyncedAt: new Date(),
      },
    });

    res.status(201).json({
      competitor: {
        ...competitor,
        subscriberCount: Number(competitor.subscriberCount),
        viewCount: Number(competitor.viewCount),
      },
    });
  }),
);

router.post(
  "/:id/analyze",
  requireAuth,
  requireVerified,
  aiLimiter,
  asyncHandler(async (req, res) => {
    const competitor = await prisma.competitorChannel.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (!competitor) throw new HttpError(404, "Competitor not found");

    const snapshot = await fetchPublicChannel({ id: competitor.youtubeId });
    const recent = snapshot?.uploadsPlaylistId
      ? await fetchPublicRecentVideos(snapshot.uploadsPlaylistId, 20)
      : [];

    const yourChannel = competitor.channelId
      ? await prisma.youTubeChannel.findUnique({ where: { id: competitor.channelId } })
      : await prisma.youTubeChannel.findFirst({ where: { userId: req.user!.id } });

    const analysis = await ai.analyzeCompetitor(req.user!.id, {
      competitorTitle: competitor.title,
      competitorStats: {
        subscribers: Number(competitor.subscriberCount),
        views: Number(competitor.viewCount),
        videos: competitor.videoCount,
      },
      recentVideos: recent.map((r) => ({ title: r.title, publishedAt: r.publishedAt })),
      yourNiche: yourChannel?.title,
    });

    await prisma.competitorChannel.update({
      where: { id: competitor.id },
      data: { analysis: analysis as object },
    });

    res.json({ analysis });
  }),
);

router.delete(
  "/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    const competitor = await prisma.competitorChannel.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (!competitor) throw new HttpError(404, "Competitor not found");
    await prisma.competitorChannel.delete({ where: { id: competitor.id } });
    res.json({ ok: true });
  }),
);

export default router;
