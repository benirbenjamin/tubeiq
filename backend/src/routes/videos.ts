import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { asyncHandler, HttpError } from "../middleware/error.js";
import { requireAuth, requireVerified } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { ai, activeTextModelName } from "../services/openai.js";
import { updateVideoMetadata } from "../services/youtube.js";
import { enqueue } from "../workers/queues.js";

const router = Router();

function serialiseVideo(v: {
  viewCount: bigint;
  likeCount: bigint;
  commentCount: bigint;
  [k: string]: unknown;
}) {
  return { ...v, viewCount: Number(v.viewCount), likeCount: Number(v.likeCount), commentCount: Number(v.commentCount) };
}

/** Paginated, searchable, filterable video library scoped to the user. */
router.get(
  "/",
  requireAuth,
  asyncHandler(async (req, res) => {
    const page = Math.max(1, Number(req.query.page ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize ?? 20)));
    const q = String(req.query.q ?? "").trim();
    const channelId = req.query.channelId ? String(req.query.channelId) : undefined;
    const status = req.query.status ? String(req.query.status) : undefined;
    const sort = String(req.query.sort ?? "publishedAt");
    const order = String(req.query.order ?? "desc") === "asc" ? "asc" : "desc";

    // Enforce ownership: only channels owned by the user.
    const owned = await prisma.youTubeChannel.findMany({
      where: { userId: req.user!.id, ...(channelId ? { id: channelId } : {}) },
      select: { id: true },
    });
    const channelIds = owned.map((c) => c.id);
    if (!channelIds.length) return res.json({ videos: [], total: 0, page, pageSize });

    const where = {
      channelId: { in: channelIds },
      ...(q ? { title: { contains: q, mode: "insensitive" as const } } : {}),
      ...(status ? { optimizationStatus: status } : {}),
    };

    const sortField = ["publishedAt", "viewCount", "likeCount", "commentCount", "title"].includes(sort)
      ? (sort as "publishedAt" | "viewCount" | "likeCount" | "commentCount" | "title")
      : "publishedAt";

    const [total, videos] = await Promise.all([
      prisma.youTubeVideo.count({ where }),
      prisma.youTubeVideo.findMany({
        where,
        orderBy: { [sortField]: order },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          channel: { select: { id: true, title: true, avatarUrl: true } },
          analytics: { orderBy: { date: "desc" }, take: 28 },
        },
      }),
    ]);

    const shaped = videos.map((v) => {
      const impressions = v.analytics.reduce((s, a) => s + (a.impressions ?? 0), 0);
      const ctrVals = v.analytics.map((a) => a.impressionsCtr).filter((x): x is number => x != null);
      const ctr = ctrVals.length ? ctrVals.reduce((a, b) => a + b, 0) / ctrVals.length : null;
      const avgRetention = v.analytics.length
        ? v.analytics.reduce((s, a) => s + (a.averageViewPercentage ?? 0), 0) / v.analytics.length
        : null;
      return {
        ...serialiseVideo(v),
        analytics: undefined,
        impressions,
        ctr,
        avgRetention,
      };
    });

    res.json({ videos: shaped, total, page, pageSize });
  }),
);

router.get(
  "/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    const video = await prisma.youTubeVideo.findFirst({
      where: { id: req.params.id, channel: { userId: req.user!.id } },
      include: {
        channel: { select: { id: true, title: true, avatarUrl: true, userId: true } },
        analytics: { orderBy: { date: "desc" }, take: 90 },
        aiAnalyses: { where: { kind: "video" }, orderBy: { createdAt: "desc" }, take: 1 },
        recommendations: { where: { status: "pending" }, orderBy: { createdAt: "desc" } },
      },
    });
    if (!video) throw new HttpError(404, "Video not found");
    const { aiAnalyses, ...rest } = video;
    res.json({
      video: serialiseVideo(rest),
      analysis: aiAnalyses[0]?.output ?? null,
    });
  }),
);

/** AI analysis for a single video. */
router.post(
  "/:id/analyze",
  requireAuth,
  requireVerified,
  asyncHandler(async (req, res) => {
    const video = await prisma.youTubeVideo.findFirst({
      where: { id: req.params.id, channel: { userId: req.user!.id } },
      include: { channel: true },
    });
    if (!video) throw new HttpError(404, "Video not found");

    const analysis = await ai.analyzeVideo(
      req.user!.id,
      {
        title: video.title,
        description: video.description,
        tags: video.tags,
        views: Number(video.viewCount),
        likes: Number(video.likeCount),
        comments: Number(video.commentCount),
        durationSeconds: video.durationSeconds,
        publishedAt: video.publishedAt,
      },
      { title: video.channel.title },
    );

    const record = await prisma.aIAnalysis.create({
      data: {
        userId: req.user!.id,
        channelId: video.channelId,
        videoId: video.id,
        kind: "video",
        model: activeTextModelName(),
        output: analysis as any,
      },
    });

    for (const r of analysis.recommendations) {
      if (!["title", "description", "keywords", "thumbnail"].includes(r.type)) continue;
      await prisma.aIRecommendation.create({
        data: {
          userId: req.user!.id,
          channelId: video.channelId,
          videoId: video.id,
          type: r.type,
          priority: r.priority,
          currentValue: r.currentValue,
          suggestedValue: r.suggestedValue,
          reason: r.reason,
          expectedBenefit: r.expectedBenefit,
          sourceAnalysisId: record.id,
        },
      });
    }

    await prisma.youTubeVideo.update({
      where: { id: video.id },
      data: { optimizationStatus: "analyzed" },
    });

    await prisma.notification.create({
      data: {
        userId: req.user!.id,
        type: "analysis",
        title: "Video analysis ready",
        body: `${video.title}: new suggestions are ready in the Optimization Center.`,
      },
    });

    res.json({ analysis });
  }),
);

/** Apply an edited title/description/tags directly to YouTube (explicit approval). */
router.post(
  "/:id/apply",
  requireAuth,
  requireVerified,
  asyncHandler(async (req, res) => {
    const body = req.body as { title?: string; description?: string; tags?: string[]; approved?: boolean };
    if (body.approved !== true) {
      throw new HttpError(422, "Explicit approval is required");
    }
    const video = await prisma.youTubeVideo.findFirst({
      where: { id: req.params.id, channel: { userId: req.user!.id } },
      include: { channel: true },
    });
    if (!video) throw new HttpError(404, "Video not found");

    const before = { title: video.title, description: video.description, tags: video.tags };
    const history = await prisma.optimizationHistory.create({
      data: {
        userId: req.user!.id,
        videoId: video.id,
        operation:
          body.title != null
            ? "update_title"
            : body.description != null
              ? "update_description"
              : "update_keywords",
        beforeValue: before,
        afterValue: body as object,
        status: "pending",
      },
    });

    try {
      await updateVideoMetadata(video.channel.connectionId, video.youtubeId, {
        title: body.title,
        description: body.description,
        tags: body.tags,
      });
      await prisma.$transaction([
        prisma.optimizationHistory.update({
          where: { id: history.id },
          data: { status: "success", youtubeResponse: { ok: true } },
        }),
        prisma.youTubeVideo.update({
          where: { id: video.id },
          data: {
            ...(body.title != null ? { title: body.title } : {}),
            ...(body.description != null ? { description: body.description } : {}),
            ...(body.tags ? { tags: body.tags } : {}),
            optimizationStatus: "optimized",
          },
        }),
      ]);
      res.json({ ok: true, historyId: history.id });
    } catch (err) {
      const message = err instanceof Error ? err.message : "YouTube update failed";
      await prisma.optimizationHistory.update({
        where: { id: history.id },
        data: { status: "failed", error: message },
      });
      throw new HttpError(502, `YouTube rejected the change: ${message}`);
    }
  }),
);

export default router;
