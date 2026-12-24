/**
 * Worker process. Run with: npm run worker
 * Processes channel sync, AI analysis and thumbnail generation jobs.
 */
import { Worker } from "bullmq";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { prisma } from "../lib/prisma.js";
import { QUEUE_NAMES, scheduleRepeatableJobs } from "./queues.js";
import { syncChannel, buildChannelContext } from "../services/sync.js";
import { ai, generateThumbnailImage, activeTextModelName } from "../services/openai.js";
import { emailService } from "../services/email.js";
import { computeChannelHealth } from "../services/scoring.js";

const connection = { url: env.REDIS_URL, maxRetriesPerRequest: null as null };

async function registerRecommendations(
  userId: string,
  channelId: string | null,
  videoId: string | null,
  recs: Array<{
    type: string;
    priority: string;
    currentValue: string | null;
    suggestedValue: string | null;
    reason: string;
    expectedBenefit: string | null;
  }>,
) {
  for (const r of recs) {
    await prisma.aIRecommendation.create({
      data: {
        userId,
        channelId,
        videoId,
        type: r.type,
        priority: r.priority,
        currentValue: r.currentValue,
        suggestedValue: r.suggestedValue,
        reason: r.reason,
        expectedBenefit: r.expectedBenefit,
      },
    });
  }
}

const channelSyncWorker = new Worker(
  QUEUE_NAMES.channelSync,
  async (job) => {
    if (job.name === "sync-channel") {
      const { channelId } = job.data as { channelId: string };
      return syncChannel(channelId);
    }
    if (job.name === "nightly-sync") {
      const channels = await prisma.youTubeChannel.findMany({
        where: { syncStatus: { not: "syncing" } },
        select: { id: true },
      });
      for (const c of channels) {
        await syncChannel(c.id).catch((err) => logger.warn({ err }, "Nightly sync failed"));
      }
      return { synced: channels.length };
    }
    return null;
  },
  { connection, concurrency: 2 },
);

const aiWorker = new Worker(
  QUEUE_NAMES.ai,
  async (job) => {
    if (job.name === "analyze-channel") {
      const { channelId, userId } = job.data as { channelId: string; userId: string };
      const ctx = await buildChannelContext(channelId);
      const analysis = await ai.analyzeChannel(userId, ctx, `channel:${channelId}`);

      const dbChannel = await prisma.youTubeChannel.findUnique({ where: { id: channelId } });
      if (!dbChannel) return null;

      const health = computeChannelHealth({
        title: dbChannel.title,
        description: dbChannel.description,
        keywords: dbChannel.keywords,
        subscriberCount: Number(dbChannel.subscriberCount),
        videoCount: dbChannel.videoCount,
        videos: (await prisma.youTubeVideo.findMany({ where: { channelId }, take: 60 })).map((v) => ({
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

      await prisma.aIAnalysis.create({
        data: {
          userId,
          channelId,
          kind: "channel",
          model: activeTextModelName(),
          output: { analysis, health } as any,
        },
      });

      await registerRecommendations(userId, channelId, null, analysis.priorityRecommendations.filter((r) =>
        ["title", "description", "keywords", "channel_description"].includes(r.type),
      ));
      await prisma.notification.create({
        data: {
          userId,
          type: "analysis",
          title: "Channel analysis ready",
          body: `${dbChannel?.title ?? "Your channel"}: recommendations are ready in the Optimization Center.`,
        },
      });
      const owner = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
      if (owner?.email && dbChannel) {
        await emailService.sendAnalysisReady(owner.email, dbChannel.title, analysis.priorityRecommendations.length);
      }
      return { ok: true, overall: health.overall };
    }

    if (job.name === "analyze-video") {
      const { videoId, userId } = job.data as { videoId: string; userId: string };
      const video = await prisma.youTubeVideo.findUnique({
        where: { id: videoId },
        include: { channel: true },
      });
      if (!video) return null;
      const analysis = await ai.analyzeVideo(
        userId,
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
      await prisma.aIAnalysis.create({
        data: {
          userId,
          channelId: video.channelId,
          videoId,
          kind: "video",
          model: activeTextModelName(),
          output: analysis as any,
        },
      });
      await prisma.youTubeVideo.update({
        where: { id: videoId },
        data: { optimizationStatus: "analyzed" },
      });
      await registerRecommendations(userId, video.channelId, videoId, analysis.recommendations.filter((r) =>
        ["title", "description", "keywords", "thumbnail"].includes(r.type),
      ));
      await prisma.notification.create({
        data: {
          userId,
          type: "analysis",
          title: "Video analysis ready",
          body: `${video.title}: suggestions are ready in the Optimization Center.`,
        },
      });
      return { ok: true };
    }

    return null;
  },
  { connection, concurrency: 2 },
);

const thumbnailWorker = new Worker(
  QUEUE_NAMES.thumbnail,
  async (job) => {
    if (job.name !== "generate-thumbnail") return null;
    const { generationId, userId, prompt } = job.data as {
      generationId: string;
      userId: string;
      prompt: string;
    };
    try {
      const image = await generateThumbnailImage(userId, prompt);
      // Persist as a data URL (swap for object storage in production).
      const dataUrl = `data:${image.mimeType};base64,${image.base64}`;
      await prisma.thumbnailGeneration.update({
        where: { id: generationId },
        data: { status: "completed", imageUrl: dataUrl },
      });
      return { ok: true };
    } catch (err) {
      await prisma.thumbnailGeneration.update({
        where: { id: generationId },
        data: { status: "failed", error: err instanceof Error ? err.message : "failed" },
      });
      throw err;
    }
  },
  { connection, concurrency: 1 },
);

for (const w of [channelSyncWorker, aiWorker, thumbnailWorker]) {
  w.on("failed", (job, err) => logger.error({ job: job?.name, err }, "Job failed"));
  w.on("completed", (job) => logger.info({ job: job.name }, "Job completed"));
}

logger.info("TubeIQ workers started");
void scheduleRepeatableJobs();
