import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { asyncHandler, HttpError } from "../middleware/error.js";
import { requireAuth, requireVerified } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { audit } from "../services/audit.js";
import { parseKeywordList } from "../lib/keywords.js";
import { sanitizeTags } from "../lib/tags.js";
import { loadTrendingKeywords } from "../services/trendingKeywords.js";
import { updateChannelMetadata, updateVideoMetadata } from "../services/youtube.js";

const router = Router();

/** Trending keywords feed for a channel (estimated search volume + demand signals). */
router.get(
  "/keywords",
  requireAuth,
  asyncHandler(async (req, res) => {
    const channelId = String(req.query.channelId ?? "");
    if (!channelId) throw new HttpError(422, "channelId is required");
    const channel = await prisma.youTubeChannel.findFirst({
      where: { id: channelId, userId: req.user!.id },
      select: { id: true },
    });
    if (!channel) throw new HttpError(404, "Channel not found");

    const limit = Math.min(50, Math.max(5, Number(req.query.limit ?? 25) || 25));
    const result = await loadTrendingKeywords(channel.id, limit);
    res.json(result);
  }),
);

/** Trending tags tailored to a specific video's topic. */
router.get(
  "/video-tags",
  requireAuth,
  asyncHandler(async (req, res) => {
    const videoId = String(req.query.videoId ?? "");
    if (!videoId) throw new HttpError(422, "videoId is required");
    const video = await prisma.youTubeVideo.findFirst({
      where: { id: videoId, channel: { userId: req.user!.id } },
      include: { channel: { select: { id: true } } },
    });
    if (!video) throw new HttpError(404, "Video not found");

    const feed = await loadTrendingKeywords(video.channelId, 50);
    const videoTokens = new Set(
      `${video.title} ${video.description ?? ""} ${video.tags.join(" ")}`
        .toLowerCase()
        .match(/[a-z0-9]{3,}/g) ?? [],
    );
    const videoRelevance = (keyword: string) => {
      const words = keyword
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length >= 3);
      if (!words.length) return 0;
      const hits = words.filter((w) => videoTokens.has(w)).length;
      return Math.round((hits / words.length) * 100);
    };

    const ranked = feed.keywords
      .map((k) => ({ ...k, videoRelevance: videoRelevance(k.keyword) }))
      .filter((k) => k.videoRelevance > 0 && k.keyword.length <= 30)
      .sort(
        (a, b) =>
          b.videoRelevance * 1.5 + b.opportunityScore - (a.videoRelevance * 1.5 + a.opportunityScore),
      )
      .slice(0, 15);

    const fallback = feed.keywords
      .filter((k) => k.keyword.length <= 30)
      .slice(0, 8)
      .map((k) => ({ ...k, videoRelevance: 0 }));
    const keywords = ranked.length ? ranked : fallback;

    const existingTags = sanitizeTags(video.tags, 15);
    const existingKeys = new Set(existingTags.map((t) => t.toLowerCase()));
    const newTags = sanitizeTags(
      keywords
        .map((k) => k.keyword)
        .filter((k) => !existingKeys.has(k.toLowerCase())),
      15,
    );
    const suggestedTags = sanitizeTags([...existingTags.slice(0, 10), ...newTags], 15);

    res.json({
      videoId: video.id,
      currentTags: video.tags,
      suggestedTags,
      newTags,
      keywords,
    });
  }),
);

/** Apply trending/suggested keywords to a video's tags or to channel keywords. */
router.post(
  "/apply",
  requireAuth,
  requireVerified,
  validate(
    z.object({
      channelId: z.string().min(1),
      keywords: z
        .array(z.string().trim().min(1).max(80))
        .min(1)
        .max(15),
      target: z.enum(["video_tags", "channel_keywords"]),
      videoId: z.string().min(1).optional(),
      approved: z.literal(true),
    }),
  ),
  asyncHandler(async (req, res) => {
    const { channelId, target, videoId, keywords } = req.body as {
      channelId: string;
      keywords: string[];
      target: "video_tags" | "channel_keywords";
      videoId?: string;
    };
    const channel = await prisma.youTubeChannel.findFirst({
      where: { id: channelId, userId: req.user!.id },
      include: { connection: true },
    });
    if (!channel) throw new HttpError(404, "Channel not found");
    if (channel.connection.revoked) {
      throw new HttpError(422, "YouTube connection is revoked. Reconnect your channel first.");
    }

    const requested: string[] = Array.from(
      new Set(keywords.map((k) => k.trim()).filter(Boolean)),
    );

    if (target === "video_tags") {
      if (!videoId) throw new HttpError(422, "videoId is required to apply keywords to a video");
      const video = await prisma.youTubeVideo.findFirst({
        where: { id: videoId, channelId: channel.id },
      });
      if (!video) throw new HttpError(404, "Video not found");

      const clean = sanitizeTags(requested, 15);
      if (!clean.length) {
        throw new HttpError(422, "Video tags must be 30 characters or fewer.");
      }

      const merged = sanitizeTags([...clean, ...video.tags], 15);
      if (JSON.stringify(merged) === JSON.stringify(video.tags)) {
        return res.json({ ok: true, unchanged: true, tags: merged });
      }

      const history = await prisma.optimizationHistory.create({
        data: {
          userId: req.user!.id,
          videoId: video.id,
          operation: "apply_trending_keywords",
          beforeValue: { tags: video.tags } as object,
          afterValue: { tags: merged } as object,
          status: "pending",
        },
      });

      try {
        await updateVideoMetadata(channel.connectionId, video.youtubeId, { tags: merged });
        await prisma.$transaction([
          prisma.optimizationHistory.update({
            where: { id: history.id },
            data: { status: "success", youtubeResponse: { ok: true } },
          }),
          prisma.youTubeVideo.update({
            where: { id: video.id },
            data: { tags: merged, optimizationStatus: "optimized" },
          }),
        ]);
      } catch (err) {
        const message = err instanceof Error ? err.message : "YouTube update failed";
        await prisma.optimizationHistory.update({
          where: { id: history.id },
          data: { status: "failed", error: message },
        });
        throw new HttpError(502, `YouTube rejected the tag update: ${message}`);
      }

      await audit("feed.keywords_applied", {
        userId: req.user!.id,
        metadata: {
          channelId: channel.id,
          videoId: video.id,
          target,
          keywords: clean,
        },
        ipAddress: req.ip,
      });

      return res.json({ ok: true, tags: merged, videoId: video.id });
    }

    // Channel-wide keywords
    const existing = parseKeywordList(channel.keywords ?? "");
    const mergedList = parseKeywordList([...requested, ...existing].join(", "));
    if (!mergedList.length) throw new HttpError(422, "No valid keywords to apply.");
    const keywordString = mergedList.join(", ");
    if (keywordString === (channel.keywords ?? "")) {
      return res.json({ ok: true, unchanged: true, keywords: mergedList });
    }

    try {
      await updateChannelMetadata(channel.connectionId, channel.youtubeId, {
        keywords: mergedList,
      });
      await prisma.youTubeChannel.update({
        where: { id: channel.id },
        data: { keywords: keywordString },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "YouTube update failed";
      throw new HttpError(502, `YouTube rejected the channel keyword update: ${message}`);
    }

    await audit("feed.keywords_applied", {
      userId: req.user!.id,
      metadata: { channelId: channel.id, target, keywords: mergedList },
      ipAddress: req.ip,
    });

    res.json({ ok: true, keywords: mergedList, keywordString });
  }),
);

export default router;
