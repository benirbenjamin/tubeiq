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
import { updateChannelMetadata, updateVideoMetadata } from "../services/youtube.js";
import { parseKeywordList } from "../lib/keywords.js";
import { sanitizeTags } from "../lib/tags.js";
import { cleanTitle, cleanDescription, auditVideo } from "../services/contentAudit.js";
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

/** Apply the audited channel + video fixes to YouTube after explicit approval. */
router.post(
  "/:id/audit/apply-all",
  requireAuth,
  requireVerified,
  validate(z.object({ approved: z.literal(true) })),
  asyncHandler(async (req, res) => {
    const channel = await prisma.youTubeChannel.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
      include: { connection: true },
    });
    if (!channel) throw new HttpError(404, "Channel not found");
    if (channel.connection.revoked) {
      throw new HttpError(422, "YouTube connection is revoked. Reconnect the channel before applying changes.");
    }

    const { audit: channelAudit } = await loadChannelAudit(channel.id);
    const dbVideos = await prisma.youTubeVideo.findMany({ where: { channelId: channel.id } });
    const videoMap = new Map(dbVideos.map((v) => [v.id, v]));

    const flagged = channelAudit.videoAudits
      .filter((a) => a.issues.length > 0 || a.score < 70)
      .sort((a, b) => a.score - b.score)
      .slice(0, 6);

    const videosInput: Array<{
      videoId: string;
      title: string;
      description: string;
      tags: string[];
      score: number;
      issues: string[];
    }> = [];
    for (const a of flagged) {
      const v = videoMap.get(a.videoId);
      if (!v) continue;
      videosInput.push({
        videoId: v.id,
        title: v.title,
        description: (v.description ?? "").slice(0, 1000),
        tags: v.tags,
        score: a.score,
        issues: a.issues.slice(0, 6).map((i) => `${i.code}: ${i.message}`),
      });
    }

    type AuditFixes = {
      channel: { title: string; description: string; keywords: string[] };
      videos: Array<{
        videoId: string;
        title: string;
        description: string;
        tags: string[];
        changesSummary: string[];
      }>;
    };
    let fixes: AuditFixes | null = null;
    let usedAi = false;
    let aiError: string | null = null;
    try {
      fixes = await ai.generateAuditFixes(req.user!.id, await buildChannelContext(channel.id), {
        channelAudit: {
          overallContentScore: channelAudit.overallContentScore,
          monetization: channelAudit.monetization,
          reusedContent: channelAudit.reusedContent,
          contentStrategy: channelAudit.contentStrategy,
          coreIssues: channelAudit.coreIssues.slice(0, 8),
        },
        videos: videosInput,
      });
      usedAi = true;
    } catch (err) {
      aiError = err instanceof Error ? err.message : "AI fixes unavailable";
      logger.warn({ err, channelId: channel.id }, "Audit apply-all AI failed; using deterministic cleanup");
    }

    type ApplyResult = {
      scope: "channel" | "video";
      id: string;
      title: string;
      status: "applied" | "failed" | "unchanged";
      error?: string;
    };
    const results: ApplyResult[] = [];

    // 1. Channel branding
    let newChannelTitle = channel.title;
    let newChannelDescription = channel.description ?? "";
    let newKeywordsString = channel.keywords ?? "";
    let keywordsList: string[] | undefined;

    if (fixes) {
      newChannelTitle = cleanTitle(fixes.channel.title) || channel.title;
      newChannelDescription = cleanDescription(fixes.channel.description) || (channel.description ?? "");
      keywordsList = parseKeywordList(fixes.channel.keywords.join(", "));
      if (keywordsList.length) newKeywordsString = keywordsList.join(", ");
    } else {
      newChannelTitle = cleanTitle(channel.title) || channel.title;
      newChannelDescription = cleanDescription(channel.description ?? "");
    }

    const channelChanged =
      newChannelTitle !== channel.title ||
      newChannelDescription !== (channel.description ?? "") ||
      newKeywordsString !== (channel.keywords ?? "");

    if (channelChanged) {
      try {
        await updateChannelMetadata(channel.connectionId, channel.youtubeId, {
          ...(newChannelTitle !== channel.title ? { title: newChannelTitle } : {}),
          ...(newChannelDescription !== (channel.description ?? "") ? { description: newChannelDescription } : {}),
          ...(keywordsList && keywordsList.length ? { keywords: keywordsList } : {}),
        });
        await prisma.youTubeChannel.update({
          where: { id: channel.id },
          data: {
            title: newChannelTitle,
            description: newChannelDescription,
            keywords: newKeywordsString,
          },
        });
        results.push({ scope: "channel", id: channel.id, title: newChannelTitle, status: "applied" });
      } catch (err) {
        results.push({
          scope: "channel",
          id: channel.id,
          title: newChannelTitle,
          status: "failed",
          error: err instanceof Error ? err.message : "YouTube update failed",
        });
      }
    }

    // 2. Flagged videos
    const aiFixMap = new Map((fixes?.videos ?? []).map((v) => [v.videoId, v]));
    for (const a of flagged) {
      const db = videoMap.get(a.videoId);
      if (!db) continue;
      const aiFix = aiFixMap.get(db.id);

      let title = aiFix ? cleanTitle(aiFix.title) : cleanTitle(db.title);
      if (!title) title = db.title;
      const description = aiFix ? cleanDescription(aiFix.description) : cleanDescription(db.description ?? "");
      const rawTags = aiFix ? aiFix.tags : db.tags;
      const tags = sanitizeTags(rawTags ?? [], 15);

      const titleChanged = title !== db.title;
      const descChanged = description !== (db.description ?? "");
      const tagsChanged = JSON.stringify(tags) !== JSON.stringify(db.tags);

      if (!titleChanged && !descChanged && !tagsChanged) {
        results.push({ scope: "video", id: db.id, title: db.title, status: "unchanged" });
        continue;
      }

      const before = { title: db.title, description: db.description, tags: db.tags };
      const after = { title, description, tags };
      const history = await prisma.optimizationHistory.create({
        data: {
          userId: req.user!.id,
          videoId: db.id,
          operation: "audit_apply_all",
          beforeValue: before as object,
          afterValue: after as object,
          status: "pending",
        },
      });

      try {
        await updateVideoMetadata(channel.connectionId, db.youtubeId, {
          ...(titleChanged ? { title } : {}),
          ...(descChanged ? { description } : {}),
          ...(tagsChanged ? { tags } : {}),
        });
        await prisma.$transaction([
          prisma.optimizationHistory.update({
            where: { id: history.id },
            data: { status: "success", youtubeResponse: { ok: true } },
          }),
          prisma.youTubeVideo.update({
            where: { id: db.id },
            data: {
              ...(titleChanged ? { title } : {}),
              ...(descChanged ? { description } : {}),
              ...(tagsChanged ? { tags } : {}),
              optimizationStatus: "optimized",
            },
          }),
        ]);
        results.push({ scope: "video", id: db.id, title, status: "applied" });
      } catch (err) {
        const message = err instanceof Error ? err.message : "YouTube update failed";
        await prisma.optimizationHistory.update({
          where: { id: history.id },
          data: { status: "failed", error: message },
        });
        results.push({ scope: "video", id: db.id, title: db.title, status: "failed", error: message });
      }
    }

    const applied = results.filter((r) => r.status === "applied");
    const failed = results.filter((r) => r.status === "failed");
    const unchanged = results.filter((r) => r.status === "unchanged");

    await audit("channel.audit_apply_all", {
      userId: req.user!.id,
      metadata: {
        channelId: channel.id,
        usedAi,
        applied: applied.length,
        failed: failed.length,
        unchanged: unchanged.length,
      },
      ipAddress: req.ip,
    });

    res.json({
      ok: true,
      usedAi,
      aiError,
      applied,
      failed,
      unchanged,
      summary: {
        appliedCount: applied.length,
        failedCount: failed.length,
        unchangedCount: unchanged.length,
        channelUpdated: applied.some((r) => r.scope === "channel"),
        videosUpdated: applied.filter((r) => r.scope === "video").length,
      },
    });
  }),
);

/** Quick-fix a single channel branding or video metadata issue with approval. */
router.post(
  "/:id/audit/quick-fix",
  requireAuth,
  requireVerified,
  validate(
    z.object({
      fixType: z.enum(["channel_branding", "video_metadata"]),
      videoId: z.string().min(1).optional(),
      approved: z.literal(true),
    }),
  ),
  asyncHandler(async (req, res) => {
    const channel = await prisma.youTubeChannel.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
      include: { connection: true },
    });
    if (!channel) throw new HttpError(404, "Channel not found");
    if (channel.connection.revoked) {
      throw new HttpError(422, "YouTube connection is revoked. Reconnect the channel first.");
    }

    const ctx = await buildChannelContext(channel.id);

    if (req.body.fixType === "channel_branding") {
      let description = "";
      let keywordsList: string[] | undefined;
      try {
        const generated = await ai.generateChannelDescription(req.user!.id, ctx);
        description = cleanDescription(generated.description);
        keywordsList = parseKeywordList(generated.keywords.join(", "));
      } catch (err) {
        logger.warn({ err, channelId: channel.id }, "Channel quick fix AI failed; using deterministic cleanup");
      }
      if (!description) description = cleanDescription(channel.description ?? "");
      if (description.length < 50) {
        const topics = parseKeywordList(channel.keywords ?? "").slice(0, 5).join(", ");
        description = cleanDescription(
          `${channel.title} shares videos about ${topics || "our latest topics"}. Subscribe for new uploads and turn on notifications so you never miss a video.`,
        );
      }
      const title = cleanTitle(channel.title) || channel.title;
      const keywordsString =
        keywordsList && keywordsList.length ? keywordsList.join(", ") : (channel.keywords ?? "");
      const changed =
        title !== channel.title ||
        description !== (channel.description ?? "") ||
        keywordsString !== (channel.keywords ?? "");
      if (!changed) {
        return res.json({ ok: true, unchanged: true, message: "Channel profile already looks clean." });
      }
      try {
        await updateChannelMetadata(channel.connectionId, channel.youtubeId, {
          ...(title !== channel.title ? { title } : {}),
          ...(description !== (channel.description ?? "") ? { description } : {}),
          ...(keywordsList && keywordsList.length ? { keywords: keywordsList } : {}),
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "YouTube update failed";
        throw new HttpError(502, `YouTube rejected the channel update: ${message}`);
      }
      await prisma.youTubeChannel.update({
        where: { id: channel.id },
        data: { title, description, keywords: keywordsString },
      });
      await audit("channel.quick_fix_applied", {
        userId: req.user!.id,
        metadata: { channelId: channel.id, fixType: "channel_branding" },
        ipAddress: req.ip,
      });
      return res.json({
        ok: true,
        message: "Channel description and keywords updated on YouTube.",
        channel: { id: channel.id, title },
      });
    }

    if (!req.body.videoId) throw new HttpError(422, "videoId is required for video quick fix");
    const video = await prisma.youTubeVideo.findFirst({
      where: { id: req.body.videoId, channelId: channel.id },
    });
    if (!video) throw new HttpError(404, "Video not found");

    const videoAudit = auditVideo({
      id: video.id,
      youtubeId: video.youtubeId,
      title: video.title,
      description: video.description,
      tags: video.tags,
      thumbnailUrl: video.thumbnailUrl,
      publishedAt: video.publishedAt,
      durationSeconds: video.durationSeconds,
      viewCount: Number(video.viewCount),
      likeCount: Number(video.likeCount),
      commentCount: Number(video.commentCount),
      privacyStatus: video.privacyStatus,
      publishAt: video.publishAt,
    });

    let aiFix: { title: string; description: string; tags: string[] } | null = null;
    try {
      const fixes = await ai.generateAuditFixes(req.user!.id, ctx, {
        channelAudit: {
          videoScore: videoAudit.score,
          issues: videoAudit.issues.slice(0, 10).map((i) => `${i.code}: ${i.message}`),
        },
        videos: [
          {
            videoId: video.id,
            title: video.title,
            description: (video.description ?? "").slice(0, 1000),
            tags: video.tags,
            score: videoAudit.score,
            issues: videoAudit.issues.slice(0, 8).map((i) => `${i.code}: ${i.message}`),
          },
        ],
      });
      const found = fixes.videos.find((v) => v.videoId === video.id) ?? fixes.videos[0];
      if (found) aiFix = { title: found.title, description: found.description, tags: found.tags };
    } catch (err) {
      logger.warn({ err, videoId: video.id }, "Video quick fix AI failed; using deterministic cleanup");
    }

    const title = cleanTitle(aiFix?.title ?? video.title) || video.title;
    const tags = sanitizeTags(aiFix?.tags ?? video.tags, 15);
    let description = cleanDescription(aiFix?.description ?? video.description ?? "");
    if (!description) {
      const topic = tags.slice(0, 5).join(", ");
      description = cleanDescription(
        `${video.title}${topic ? ` — covering ${topic}` : ""}.\n\nSubscribe for more videos from ${channel.title} and leave a comment below.`,
      );
    }

    const titleChanged = title !== video.title;
    const descChanged = description !== (video.description ?? "");
    const tagsChanged = JSON.stringify(tags) !== JSON.stringify(video.tags);
    if (!titleChanged && !descChanged && !tagsChanged) {
      return res.json({ ok: true, unchanged: true, message: "Video metadata already looks clean." });
    }

    const before = { title: video.title, description: video.description, tags: video.tags };
    const after = { title, description, tags };
    const history = await prisma.optimizationHistory.create({
      data: {
        userId: req.user!.id,
        videoId: video.id,
        operation: "audit_quick_fix",
        beforeValue: before as object,
        afterValue: after as object,
        status: "pending",
      },
    });

    try {
      await updateVideoMetadata(channel.connectionId, video.youtubeId, {
        ...(titleChanged ? { title } : {}),
        ...(descChanged ? { description } : {}),
        ...(tagsChanged ? { tags } : {}),
      });
      await prisma.$transaction([
        prisma.optimizationHistory.update({
          where: { id: history.id },
          data: { status: "success", youtubeResponse: { ok: true } },
        }),
        prisma.youTubeVideo.update({
          where: { id: video.id },
          data: {
            ...(titleChanged ? { title } : {}),
            ...(descChanged ? { description } : {}),
            ...(tagsChanged ? { tags } : {}),
            optimizationStatus: "optimized",
          },
        }),
      ]);
    } catch (err) {
      const message = err instanceof Error ? err.message : "YouTube update failed";
      await prisma.optimizationHistory.update({
        where: { id: history.id },
        data: { status: "failed", error: message },
      });
      throw new HttpError(502, `YouTube rejected the quick fix: ${message}`);
    }

    await audit("channel.quick_fix_applied", {
      userId: req.user!.id,
      metadata: { channelId: channel.id, videoId: video.id, fixType: "video_metadata" },
      ipAddress: req.ip,
    });
    res.json({
      ok: true,
      message: "Video title, description and tags updated on YouTube.",
      video: { id: video.id, title },
      changed: { title: titleChanged, description: descChanged, tags: tagsChanged },
    });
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
    let generatedChannelDescription: string | null = null;
    if (analysis.priorityRecommendations.some((r) => r.type === "description" || r.type === "channel_description")) {
      try {
        const generated = await ai.generateChannelDescription(req.user!.id, ctx);
        generatedChannelDescription = generated.description;
      } catch (err) {
        logger.warn({ err, channelId: channel.id }, "Could not generate full channel description for recommendation");
      }
    }

    let createdRecommendations = 0;
    for (const r of analysis.priorityRecommendations) {
      if (!supportedChannelTypes.has(r.type)) continue;
      const isDescription = r.type === "description" || r.type === "channel_description";
      await prisma.aIRecommendation.create({
        data: {
          userId: req.user!.id,
          channelId: channel.id,
          type: r.type,
          priority: r.priority,
          currentValue: isDescription ? (channel.description ?? null) : r.currentValue,
          suggestedValue:
            isDescription && generatedChannelDescription ? generatedChannelDescription : r.suggestedValue,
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
