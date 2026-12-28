import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { asyncHandler, HttpError } from "../middleware/error.js";
import { requireAuth, requireVerified } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { ai, activeTextModelName } from "../services/openai.js";
import {
  updateVideoMetadata,
  updateVideoStatus,
  deleteVideo,
  fetchVideoComments,
  replyToComment,
  describeYouTubeError,
} from "../services/youtube.js";
import { computeDescriptionScore } from "../services/contentAudit.js";
import { aiLimiter } from "../middleware/rateLimit.js";
import { audit } from "../services/audit.js";
import { logger } from "../lib/logger.js";
import { sanitizeTags } from "../lib/tags.js";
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
    const privacyStatus = req.query.privacyStatus ? String(req.query.privacyStatus) : undefined;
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
      ...(privacyStatus ? { privacyStatus } : {}),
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
      descriptionScore: computeDescriptionScore(video.description, {
        title: video.title,
        keywords: video.tags,
      }),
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

    let generatedDescription: string | null = null;
    if (analysis.recommendations.some((r) => r.type === "description")) {
      try {
        const generated = await ai.generateVideoDescription(req.user!.id, {
          title: video.title,
          currentDescription: video.description,
          keywords: video.tags,
        });
        generatedDescription = generated.description;
      } catch (err) {
        logger.warn({ err, videoId: video.id }, "Could not generate full video description for recommendation");
      }
    }

    for (const r of analysis.recommendations) {
      if (!["title", "description", "keywords", "thumbnail"].includes(r.type)) continue;
      const isDescription = r.type === "description";
      await prisma.aIRecommendation.create({
        data: {
          userId: req.user!.id,
          channelId: video.channelId,
          videoId: video.id,
          type: r.type,
          priority: r.priority,
          currentValue: isDescription ? (video.description ?? null) : r.currentValue,
          suggestedValue:
            isDescription && generatedDescription ? generatedDescription : r.suggestedValue,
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

    const cleanTags = body.tags !== undefined ? sanitizeTags(body.tags, 15) : undefined;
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
        tags: cleanTags,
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
            ...(cleanTags ? { tags: cleanTags } : {}),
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

/** Change visibility or schedule a video. Requires explicit approval. */
router.patch(
  "/:id/status",
  requireAuth,
  requireVerified,
  validate(
    z.object({
      privacyStatus: z.enum(["public", "unlisted", "private"]),
      publishAt: z.string().nullable().optional(),
      madeForKids: z.boolean().optional(),
      approved: z.literal(true),
    }),
  ),
  asyncHandler(async (req, res) => {
    const video = await prisma.youTubeVideo.findFirst({
      where: { id: req.params.id, channel: { userId: req.user!.id } },
      include: { channel: true },
    });
    if (!video) throw new HttpError(404, "Video not found");

    const body = req.body as {
      privacyStatus: "public" | "unlisted" | "private";
      publishAt?: string | null;
      madeForKids?: boolean;
    };

    let publishAt: Date | null = null;
    if (body.publishAt) {
      publishAt = new Date(body.publishAt);
      if (Number.isNaN(publishAt.getTime())) throw new HttpError(422, "Invalid schedule date");
      if (publishAt.getTime() <= Date.now() + 60_000) {
        throw new HttpError(422, "Schedule time must be at least one minute in the future");
      }
      if (body.privacyStatus !== "private") {
        throw new HttpError(422, "Scheduled videos must be set to private until YouTube publishes them");
      }
    }

    const before = {
      privacyStatus: video.privacyStatus,
      publishAt: video.publishAt,
      madeForKids: video.madeForKids,
    };
    const after = {
      privacyStatus: body.privacyStatus,
      publishAt,
      madeForKids: body.madeForKids ?? video.madeForKids,
    };

    const history = await prisma.optimizationHistory.create({
      data: {
        userId: req.user!.id,
        videoId: video.id,
        operation: "update_status",
        beforeValue: before as object,
        afterValue: after as object,
        status: "pending",
      },
    });

    try {
      const response = await updateVideoStatus(video.channel.connectionId, video.youtubeId, {
        privacyStatus: body.privacyStatus,
        publishAt,
        madeForKids: body.madeForKids,
      });
      await prisma.$transaction([
        prisma.optimizationHistory.update({
          where: { id: history.id },
          data: { status: "success", youtubeResponse: response as object },
        }),
        prisma.youTubeVideo.update({
          where: { id: video.id },
          data: {
            privacyStatus: body.privacyStatus,
            publishAt,
            ...(body.madeForKids !== undefined ? { madeForKids: body.madeForKids } : {}),
            statusSyncedAt: new Date(),
          },
        }),
      ]);
      await audit("video.status_updated", {
        userId: req.user!.id,
        metadata: { videoId: video.id, youtubeId: video.youtubeId, after },
        ipAddress: req.ip,
      });
      res.json({ ok: true, historyId: history.id, privacyStatus: body.privacyStatus, publishAt });
    } catch (err) {
      const message = err instanceof Error ? err.message : "YouTube update failed";
      await prisma.optimizationHistory.update({
        where: { id: history.id },
        data: { status: "failed", error: message },
      });
      throw new HttpError(502, `YouTube rejected the visibility change: ${message}`);
    }
  }),
);

/** Permanently delete a video from YouTube and TubeIQ. Requires explicit approval. */
router.delete(
  "/:id",
  requireAuth,
  requireVerified,
  validate(z.object({ approved: z.literal(true) })),
  asyncHandler(async (req, res) => {
    const video = await prisma.youTubeVideo.findFirst({
      where: { id: req.params.id, channel: { userId: req.user!.id } },
      include: { channel: true },
    });
    if (!video) throw new HttpError(404, "Video not found");

    const history = await prisma.optimizationHistory.create({
      data: {
        userId: req.user!.id,
        videoId: video.id,
        operation: "delete_video",
        beforeValue: { title: video.title, youtubeId: video.youtubeId } as object,
        status: "pending",
      },
    });

    try {
      await deleteVideo(video.channel.connectionId, video.youtubeId);
    } catch (err) {
      const message = err instanceof Error ? err.message : "YouTube delete failed";
      await prisma.optimizationHistory.update({
        where: { id: history.id },
        data: { status: "failed", error: message },
      });
      throw new HttpError(502, `YouTube rejected the delete: ${message}`);
    }

    await prisma.$transaction([
      prisma.optimizationHistory.update({
        where: { id: history.id },
        data: { status: "success", youtubeResponse: { ok: true } },
      }),
      prisma.youTubeVideo.delete({ where: { id: video.id } }),
      prisma.youTubeChannel.update({
        where: { id: video.channelId },
        data: { videoCount: Math.max(0, video.channel.videoCount - 1) },
      }),
    ]);

    await audit("video.deleted", {
      userId: req.user!.id,
      metadata: { videoId: video.id, youtubeId: video.youtubeId, title: video.title },
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  }),
);

/** List comments for a video (fetched live from YouTube). */
router.get(
  "/:id/comments",
  requireAuth,
  asyncHandler(async (req, res) => {
    const video = await prisma.youTubeVideo.findFirst({
      where: { id: req.params.id, channel: { userId: req.user!.id } },
      include: { channel: true },
    });
    if (!video) throw new HttpError(404, "Video not found");

    const maxResults = Math.min(100, Math.max(1, Number(req.query.maxResults ?? 50) || 50));
    const pageToken = typeof req.query.pageToken === "string" ? req.query.pageToken : undefined;
    const order = req.query.order === "relevance" ? "relevance" : "time";

    try {
      const result = await fetchVideoComments(video.channel.connectionId, video.youtubeId, {
        maxResults,
        pageToken,
        order,
      });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not load comments";
      throw new HttpError(502, `YouTube could not load comments: ${message}`);
    }
  }),
);

/** AI reply suggestions for a viewer comment. */
router.post(
  "/:id/comments/:commentId/reply-suggestions",
  requireAuth,
  requireVerified,
  aiLimiter,
  validate(
    z.object({
      commentText: z.string().trim().min(1).max(4000),
      commentAuthor: z.string().max(120).optional(),
      tone: z.enum(["friendly", "professional", "witty", "helpful", "concise"]).optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const video = await prisma.youTubeVideo.findFirst({
      where: { id: req.params.id, channel: { userId: req.user!.id } },
      include: { channel: true },
    });
    if (!video) throw new HttpError(404, "Video not found");

    const result = await ai.generateCommentReplies(req.user!.id, {
      comment: req.body.commentText,
      author: req.body.commentAuthor,
      videoTitle: video.title,
      channelTitle: video.channel.title,
      tone: req.body.tone,
    });
    res.json(result);
  }),
);

/** Post an approved reply to a YouTube comment. */
router.post(
  "/:id/comments/:commentId/reply",
  requireAuth,
  requireVerified,
  validate(
    z.object({
      text: z.string().trim().min(1).max(5000),
      approved: z.literal(true),
    }),
  ),
  asyncHandler(async (req, res) => {
    const video = await prisma.youTubeVideo.findFirst({
      where: { id: req.params.id, channel: { userId: req.user!.id } },
      include: { channel: true },
    });
    if (!video) throw new HttpError(404, "Video not found");

    const connection = await prisma.youTubeConnection.findUnique({
      where: { id: video.channel.connectionId },
      select: { scope: true, revoked: true },
    });
    if (!connection || connection.revoked) {
      throw new HttpError(422, "Your YouTube connection is missing or revoked. Reconnect your channel first.");
    }
    if (connection.scope && !connection.scope.includes("youtube.force-ssl")) {
      throw new HttpError(
        403,
        "YouTube needs refreshed permissions to reply to comments. Click Reconnect in Connected Channels, then try again.",
      );
    }

    try {
      const reply = await replyToComment(
        video.channel.connectionId,
        req.params.commentId,
        req.body.text,
      );
      await audit("youtube.comment_reply", {
        userId: req.user!.id,
        metadata: { videoId: video.id, commentId: req.params.commentId },
        ipAddress: req.ip,
      });
      res.json({ ok: true, reply });
    } catch (err) {
      const info = describeYouTubeError(err);
      const reason = info.reason ?? "";
      if (
        reason === "insufficientPermissions" ||
        reason === "unauthorized" ||
        info.status === 401 ||
        (info.status === 403 && reason !== "quotaExceeded" && reason !== "dailyLimitExceeded" && reason !== "rateLimitExceeded")
      ) {
        throw new HttpError(
          403,
          "YouTube needs refreshed permissions to reply to comments. Reconnect your channel in Connected Channels, then try again.",
        );
      }
      if (reason === "quotaExceeded" || reason === "dailyLimitExceeded" || reason === "rateLimitExceeded" || info.status === 429) {
        throw new HttpError(429, "YouTube API quota reached for now. Please try again later.");
      }
      throw new HttpError(502, `YouTube rejected the reply: ${info.message}`);
    }
  }),
);

export default router;
