import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { asyncHandler, HttpError } from "../middleware/error.js";
import { requireAuth, requireVerified } from "../middleware/auth.js";
import { enqueue } from "../workers/queues.js";
import { syncChannel } from "../services/sync.js";
import { computeChannelHealth } from "../services/scoring.js";
import { ai, activeTextModelName } from "../services/openai.js";
import { buildChannelContext } from "../services/sync.js";
import { emailService } from "../services/email.js";
import { logger } from "../lib/logger.js";
import { loadChannelAudit } from "../services/channelAudit.js";
import { updateChannelMetadata } from "../services/youtube.js";
import { parseKeywordList } from "../lib/keywords.js";
import { audit } from "../services/audit.js";
import { z } from "zod";
import { validate } from "../middleware/validate.js";

const router = Router();

function serialiseChannel(c: {
  subscriberCount: bigint;
  viewCount: bigint;
  [k: string]: unknown;
}) {
  return { ...c, subscriberCount: Number(c.subscriberCount), viewCount: Number(c.viewCount) };
}

/** List the user's connected channels (optionally with health score). */
router.get(
  "/",
  requireAuth,
  asyncHandler(async (req, res) => {
    const channels = await prisma.youTubeChannel.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: "desc" },
      include: {
        _count: { select: { videos: true } },
        aiAnalyses: {
          where: { kind: "channel" },
          orderBy: { createdAt: "desc" },
          take: 1,
        },
      },
    });

    const result = channels.map((c) => {
      const latest = c.aiAnalyses[0];
      const health = latest ? (latest.output as { health?: { overall?: number } }).health : undefined;
      const { aiAnalyses, ...rest } = c;
      return {
        ...serialiseChannel(rest),
        videoCount: c._count.videos,
        overallScore: health?.overall ?? null,
        lastAnalysisAt: latest?.createdAt ?? null,
      };
    });

    res.json({ channels: result });
  }),
);

router.get(
  "/summary",
  requireAuth,
  asyncHandler(async (req, res) => {
    const channels = await prisma.youTubeChannel.findMany({
      where: { userId: req.user!.id },
      select: {
        id: true,
        subscriberCount: true,
        viewCount: true,
        videoCount: true,
        syncStatus: true,
      },
    });
    const totals = channels.reduce(
      (acc, c) => ({
        subscribers: acc.subscribers + Number(c.subscriberCount),
        views: acc.views + Number(c.viewCount),
        videos: acc.videos + c.videoCount,
      }),
      { subscribers: 0, views: 0, videos: 0 },
    );
    const pendingOptimizations = await prisma.aIRecommendation.count({
      where: { userId: req.user!.id, status: "pending" },
    });
    res.json({ channels: channels.length, ...totals, pendingOptimizations });
  }),
);

router.get(
  "/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    const channel = await prisma.youTubeChannel.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
      include: {
        aiAnalyses: { where: { kind: "channel" }, orderBy: { createdAt: "desc" }, take: 1 },
      },
    });
    if (!channel) throw new HttpError(404, "Channel not found");
    const { aiAnalyses, ...rest } = channel;
    res.json({
      channel: serialiseChannel(rest),
      analysis: aiAnalyses[0]?.output ?? null,
    });
  }),
);

/** Trigger a full sync (background worker, with inline fallback). */
router.post(
  "/:id/sync",
  requireAuth,
  asyncHandler(async (req, res) => {
    const channel = await prisma.youTubeChannel.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (!channel) throw new HttpError(404, "Channel not found");

    const { enqueued } = await enqueue({
      queue: "channel-sync",
      name: "sync-channel",
      data: { channelId: channel.id },
    });

    if (!enqueued) {
      // Serverless / no Redis: run inline and await so the request completes.
      await syncChannel(channel.id);
    }

    res.json({ ok: true, background: enqueued });
  }),
);

/** Deterministic content, monetization and reused-content audit. */
router.get(
  "/:id/audit",
  requireAuth,
  asyncHandler(async (req, res) => {
    const channel = await prisma.youTubeChannel.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
      select: { id: true },
    });
    if (!channel) throw new HttpError(404, "Channel not found");
    const { audit: result } = await loadChannelAudit(channel.id);
    res.json({ audit: result });
  }),
);

/** Update channel branding (title, description, keywords, country) with approval. */
router.patch(
  "/:id/settings",
  requireAuth,
  requireVerified,
  validate(
    z.object({
      title: z.string().trim().min(1).max(100).optional(),
      description: z.string().max(1000).optional(),
      keywords: z.union([z.array(z.string()), z.string()]).optional(),
      country: z.string().trim().regex(/^[A-Za-z]{2}$/, "Country must be a 2-letter ISO code").optional().or(z.literal("")),
      approved: z.literal(true),
    }),
  ),
  asyncHandler(async (req, res) => {
    const channel = await prisma.youTubeChannel.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
      include: { connection: true },
    });
    if (!channel) throw new HttpError(404, "Channel not found");
    if (channel.connection.revoked) throw new HttpError(422, "YouTube connection is revoked. Reconnect to update settings.");

    const body = req.body as {
      title?: string;
      description?: string;
      keywords?: string[] | string;
      country?: string;
    };
    const keywordList =
      body.keywords === undefined
        ? undefined
        : Array.isArray(body.keywords)
          ? parseKeywordList(body.keywords.join(", "))
          : parseKeywordList(body.keywords);

    if (
      body.title === undefined &&
      body.description === undefined &&
      keywordList === undefined &&
      body.country === undefined
    ) {
      throw new HttpError(422, "No channel settings to update");
    }

    const before = {
      title: channel.title,
      description: channel.description,
      keywords: channel.keywords,
      country: channel.country,
    };

    try {
      await updateChannelMetadata(channel.connectionId, channel.youtubeId, {
        title: body.title,
        description: body.description,
        keywords: keywordList,
        country: body.country || undefined,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "YouTube update failed";
      throw new HttpError(502, `YouTube rejected the channel update: ${message}`);
    }

    const updated = await prisma.youTubeChannel.update({
      where: { id: channel.id },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(keywordList !== undefined ? { keywords: keywordList.join(", ") } : {}),
        ...(body.country ? { country: body.country.toUpperCase() } : {}),
      },
    });

    await audit("channel.settings_updated", {
      userId: req.user!.id,
      metadata: { channelId: channel.id, before, after: { title: updated.title, description: updated.description, keywords: updated.keywords, country: updated.country } },
      ipAddress: req.ip,
    });

    res.json({ ok: true, channel: serialiseChannel(updated) });
  }),
);

/** Deterministic health score (always available from stored data). */
router.get(
  "/:id/health",
  requireAuth,
  asyncHandler(async (req, res) => {
    const channel = await prisma.youTubeChannel.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
      include: {
        videos: { take: 60, orderBy: { publishedAt: "desc" } },
        channelAnalytics: { orderBy: { date: "desc" }, take: 28 },
      },
    });
    if (!channel) throw new HttpError(404, "Channel not found");

    const avp = channel.channelAnalytics.length
      ? channel.channelAnalytics.reduce((s, r) => s + (r.averageViewPercentage ?? 0), 0) /
        channel.channelAnalytics.length
      : null;

    const health = computeChannelHealth({
      title: channel.title,
      description: channel.description,
      keywords: channel.keywords,
      subscriberCount: Number(channel.subscriberCount),
      videoCount: channel.videoCount,
      videos: channel.videos.map((v) => ({
        title: v.title,
        description: v.description,
        tags: v.tags,
        thumbnailUrl: v.thumbnailUrl,
        viewCount: Number(v.viewCount),
        likeCount: Number(v.likeCount),
        commentCount: Number(v.commentCount),
        publishedAt: v.publishedAt,
      })),
      analytics: { averageViewPercentage: avp },
    });
    res.json({ health });
  }),
);

/** Run the AI channel analysis (blocking; enqueued for large channels). */
router.post(
  "/:id/analyze",
  requireAuth,
  requireVerified,
  asyncHandler(async (req, res) => {
    const channel = await prisma.youTubeChannel.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (!channel) throw new HttpError(404, "Channel not found");

    const ctx = await buildChannelContext(channel.id);
    const analysis = await ai.analyzeChannel(req.user!.id, ctx, `channel:${channel.id}`);

    const videos = await prisma.youTubeVideo.findMany({ where: { channelId: channel.id }, take: 60 });
    const health = computeChannelHealth({
      title: channel.title,
      description: channel.description,
      keywords: channel.keywords,
      subscriberCount: Number(channel.subscriberCount),
      videoCount: channel.videoCount,
      videos: videos.map((v) => ({
        title: v.title,
        description: v.description,
        tags: v.tags,
        thumbnailUrl: v.thumbnailUrl,
        viewCount: Number(v.viewCount),
        likeCount: Number(v.likeCount),
        commentCount: Number(v.commentCount),
        publishedAt: v.publishedAt,
      })),
      analytics: { averageViewPercentage: Number(ctx.analyticsSummary.averageViewPercentage ?? 0) },
    });

    const record = await prisma.aIAnalysis.create({
      data: {
        userId: req.user!.id,
        channelId: channel.id,
        kind: "channel",
        model: activeTextModelName(),
        output: { analysis, health } as any,
      },
    });

    const supportedChannelTypes = new Set(["title", "description", "keywords", "channel_description"]);
    let createdRecommendations = 0;
    for (const r of analysis.priorityRecommendations) {
      if (!supportedChannelTypes.has(r.type)) continue;
      await prisma.aIRecommendation.create({
        data: {
          userId: req.user!.id,
          channelId: channel.id,
          type: r.type,
          priority: r.priority,
          currentValue: r.currentValue,
          suggestedValue: r.suggestedValue,
          reason: r.reason,
          expectedBenefit: r.expectedBenefit,
          sourceAnalysisId: record.id,
        },
      });
      createdRecommendations++;
    }

    await prisma.notification.create({
      data: {
        userId: req.user!.id,
        type: "analysis",
        title: "Channel analysis ready",
        body: `${channel.title}: ${createdRecommendations} recommendation${createdRecommendations === 1 ? "" : "s"} ready in the Optimization Center.`,
      },
    });
    await emailService.sendAnalysisReady(req.user!.email, channel.title, createdRecommendations);

    res.json({ analysis, health });
  }),
);

export default router;
