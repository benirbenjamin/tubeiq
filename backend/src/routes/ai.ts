import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { ai } from "../services/openai.js";
import { buildChannelContext } from "../services/sync.js";
import { asyncHandler, HttpError } from "../middleware/error.js";
import { requireAuth, requireVerified } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { aiLimiter } from "../middleware/rateLimit.js";

const router = Router();

async function ownedVideo(userId: string, videoId: string) {
  const video = await prisma.youTubeVideo.findFirst({
    where: { id: videoId, channel: { userId } },
    include: { channel: true },
  });
  if (!video) throw new HttpError(404, "Video not found");
  return video;
}

router.post(
  "/titles",
  requireAuth,
  requireVerified,
  aiLimiter,
  validate(z.object({ videoId: z.string().min(1) })),
  asyncHandler(async (req, res) => {
    const video = await ownedVideo(req.user!.id, req.body.videoId);
    const result = await ai.generateVideoTitles(req.user!.id, {
      title: video.title,
      description: video.description,
      tags: video.tags,
      niche: video.channel.title,
    });
    res.json({ original: video.title, ...result });
  }),
);

router.post(
  "/description",
  requireAuth,
  requireVerified,
  aiLimiter,
  validate(
    z.object({
      videoId: z.string().min(1),
      keywords: z.array(z.string()).optional(),
      timestamps: z.string().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const video = await ownedVideo(req.user!.id, req.body.videoId);
    const result = await ai.generateVideoDescription(req.user!.id, {
      title: video.title,
      currentDescription: video.description,
      keywords: req.body.keywords,
      timestamps: req.body.timestamps,
    });
    res.json({ original: video.description, ...result });
  }),
);

router.post(
  "/keywords",
  requireAuth,
  requireVerified,
  aiLimiter,
  validate(z.object({ videoId: z.string().min(1) })),
  asyncHandler(async (req, res) => {
    const video = await ownedVideo(req.user!.id, req.body.videoId);
    const result = await ai.generateVideoKeywords(req.user!.id, {
      title: video.title,
      description: video.description,
      niche: video.channel.title,
    });
    res.json({ currentTags: video.tags, ...result });
  }),
);

router.post(
  "/thumbnail-concept",
  requireAuth,
  requireVerified,
  aiLimiter,
  validate(z.object({ videoId: z.string().min(1), style: z.string().optional() })),
  asyncHandler(async (req, res) => {
    const video = await ownedVideo(req.user!.id, req.body.videoId);
    const result = await ai.generateThumbnailConcept(req.user!.id, {
      title: video.title,
      description: video.description,
      niche: video.channel.title,
      style: req.body.style,
    });
    res.json(result);
  }),
);

router.post(
  "/thumbnail-analysis",
  requireAuth,
  requireVerified,
  aiLimiter,
  validate(z.object({ videoId: z.string().min(1) })),
  asyncHandler(async (req, res) => {
    const video = await ownedVideo(req.user!.id, req.body.videoId);
    const result = await ai.analyzeThumbnail(req.user!.id, {
      imageUrl: video.thumbnailUrl ?? undefined,
      title: video.title,
      description: video.description ?? undefined,
    });
    res.json(result);
  }),
);

router.post(
  "/content-ideas",
  requireAuth,
  requireVerified,
  aiLimiter,
  validate(
    z.object({
      channelId: z.string().min(1),
      count: z.number().min(3).max(30).optional(),
      save: z.boolean().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const channel = await prisma.youTubeChannel.findFirst({
      where: { id: req.body.channelId, userId: req.user!.id },
    });
    if (!channel) throw new HttpError(404, "Channel not found");

    const ctx = await buildChannelContext(channel.id);
    const result = await ai.generateContentIdeas(req.user!.id, ctx, req.body.count ?? 10);

    if (req.body.save !== false) {
      for (const idea of result.ideas) {
        await prisma.contentIdea.create({
          data: {
            userId: req.user!.id,
            channelId: channel.id,
            title: idea.title,
            description: idea.description,
            thumbnailConcept: idea.thumbnailConcept,
            audience: idea.audience,
            format: idea.format,
            rationale: idea.rationale,
            score: idea.score,
          },
        });
      }
    }
    res.json(result);
  }),
);

router.post(
  "/content-calendar",
  requireAuth,
  requireVerified,
  aiLimiter,
  validate(
    z.object({
      channelId: z.string().min(1),
      month: z.string().regex(/^\d{4}-\d{2}$/, "Use YYYY-MM"),
    }),
  ),
  asyncHandler(async (req, res) => {
    const channel = await prisma.youTubeChannel.findFirst({
      where: { id: req.body.channelId, userId: req.user!.id },
    });
    if (!channel) throw new HttpError(404, "Channel not found");

    const ctx = await buildChannelContext(channel.id);
    const result = await ai.generateContentCalendar(req.user!.id, ctx, req.body.month);

    const calendar = await prisma.contentCalendar.upsert({
      where: { id: `${channel.id}-${req.body.month}` },
      update: { entries: result.entries },
      create: {
        id: `${channel.id}-${req.body.month}`,
        userId: req.user!.id,
        channelId: channel.id,
        month: req.body.month,
        entries: result.entries,
      },
    });
    res.json({ calendar, entries: result.entries });
  }),
);

router.post(
  "/channel-report",
  requireAuth,
  requireVerified,
  aiLimiter,
  validate(z.object({ channelId: z.string().min(1) })),
  asyncHandler(async (req, res) => {
    const channel = await prisma.youTubeChannel.findFirst({
      where: { id: req.body.channelId, userId: req.user!.id },
    });
    if (!channel) throw new HttpError(404, "Channel not found");
    const ctx = await buildChannelContext(channel.id);
    const result = await ai.generateChannelReport(req.user!.id, ctx);
    res.json(result);
  }),
);

router.post(
  "/performance-changes",
  requireAuth,
  requireVerified,
  aiLimiter,
  validate(
    z.object({
      channelId: z.string().min(1),
      daysA: z.number().positive().default(28),
      daysB: z.number().positive().default(28),
    }),
  ),
  asyncHandler(async (req, res) => {
    const channel = await prisma.youTubeChannel.findFirst({
      where: { id: req.body.channelId, userId: req.user!.id },
    });
    if (!channel) throw new HttpError(404, "Channel not found");

    const now = new Date();
    const aStart = new Date(now.getTime() - req.body.daysA * 86_400_000);
    const bStart = new Date(now.getTime() - (req.body.daysA + req.body.daysB) * 86_400_000);

    const rows = await prisma.channelAnalytics.findMany({
      where: { channelId: channel.id, date: { gte: bStart } },
      orderBy: { date: "asc" },
    });

    const agg = (from: Date, to: Date) => {
      const slice = rows.filter((r) => r.date >= from && r.date < to);
      return {
        views: slice.reduce((s, r) => s + r.views, 0),
        watchTime: Math.round(slice.reduce((s, r) => s + (r.watchTimeMinutes ?? 0), 0)),
        subsGained: slice.reduce((s, r) => s + (r.subscribersGained ?? 0), 0),
        subsLost: slice.reduce((s, r) => s + (r.subscribersLost ?? 0), 0),
      };
    };

    const result = await ai.analyzePerformanceChanges(req.user!.id, {
      periodA: agg(aStart, now),
      periodB: agg(bStart, aStart),
      labelA: `Last ${req.body.daysA} days`,
      labelB: `Previous ${req.body.daysB} days`,
    });
    res.json(result);
  }),
);

export default router;
