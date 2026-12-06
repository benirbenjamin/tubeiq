import { prisma } from "../lib/prisma.js";
import { logger } from "../lib/logger.js";
import {
  fetchMyChannels,
  listUploadVideoIds,
  fetchVideoDetails,
  fetchChannelAnalytics,
  fetchVideoAnalytics,
} from "./youtube.js";

function startOfYear() {
  const d = new Date();
  d.setMonth(d.getMonth() - 11);
  d.setDate(1);
  return d;
}

/** Full channel sync: metadata, all uploads, and analytics where available. */
export async function syncChannel(channelId: string) {
  const channel = await prisma.youTubeChannel.findUnique({ where: { id: channelId } });
  if (!channel) throw new Error("Channel not found");

  await prisma.youTubeChannel.update({
    where: { id: channelId },
    data: { syncStatus: "syncing", syncProgress: 5, syncError: null },
  });

  try {
    // 1. Refresh channel snapshot
    const snapshots = await fetchMyChannels(channel.connectionId);
    const snapshot = snapshots.find((c) => c.youtubeId === channel.youtubeId) ?? snapshots[0];

    let uploadsPlaylistId: string | undefined;
    if (snapshot) {
      uploadsPlaylistId = snapshot.uploadsPlaylistId;
      await prisma.youTubeChannel.update({
        where: { id: channelId },
        data: {
          title: snapshot.title,
          handle: snapshot.handle,
          description: snapshot.description,
          avatarUrl: snapshot.avatarUrl,
          bannerUrl: snapshot.bannerUrl,
          subscriberCount: BigInt(snapshot.subscriberCount),
          viewCount: BigInt(snapshot.viewCount),
          videoCount: snapshot.videoCount,
          keywords: snapshot.keywords,
          country: snapshot.country,
          syncProgress: 20,
        },
      });
    }

    // 2. List all uploads
    const videoIds = uploadsPlaylistId
      ? await listUploadVideoIds(channel.connectionId, uploadsPlaylistId)
      : [];
    await prisma.youTubeChannel.update({ where: { id: channelId }, data: { syncProgress: 35 } });

    // 3. Fetch details in batches and upsert
    const details = await fetchVideoDetails(channel.connectionId, videoIds);
    let count = 0;
    for (const v of details) {
      await prisma.youTubeVideo.upsert({
        where: { youtubeId: v.youtubeId },
        update: {
          title: v.title,
          description: v.description,
          thumbnailUrl: v.thumbnailUrl,
          publishedAt: v.publishedAt,
          durationSeconds: v.durationSeconds,
          tags: v.tags,
          categoryId: v.categoryId,
          viewCount: BigInt(v.viewCount),
          likeCount: BigInt(v.likeCount),
          commentCount: BigInt(v.commentCount),
        },
        create: {
          channelId,
          youtubeId: v.youtubeId,
          title: v.title,
          description: v.description,
          thumbnailUrl: v.thumbnailUrl,
          publishedAt: v.publishedAt,
          durationSeconds: v.durationSeconds,
          tags: v.tags,
          categoryId: v.categoryId,
          viewCount: BigInt(v.viewCount),
          likeCount: BigInt(v.likeCount),
          commentCount: BigInt(v.commentCount),
        },
      });
      count++;
      if (count % 25 === 0) {
        await prisma.youTubeChannel.update({
          where: { id: channelId },
          data: { syncProgress: 35 + Math.floor((count / Math.max(1, details.length)) * 40) },
        });
      }
    }

    // 4. Analytics (last 12 months)
    const end = new Date();
    const start = startOfYear();
    const channelRows = await fetchChannelAnalytics(channel.connectionId, channel.youtubeId, start, end);
    if (channelRows) {
      for (const row of channelRows) {
        const date = new Date(row.date);
        if (Number.isNaN(date.getTime())) continue;
        await prisma.channelAnalytics.upsert({
          where: { channelId_date: { channelId, date } },
          update: {
            views: Math.round(Number(row.views ?? 0)),
            watchTimeMinutes: Number(row.estimatedMinutesWatched ?? 0),
            averageViewPercentage: Number(row.averageViewPercentage ?? 0),
            subscribersGained: Math.round(Number(row.subscribersGained ?? 0)),
            subscribersLost: Math.round(Number(row.subscribersLost ?? 0)),
          },
          create: {
            channelId,
            date,
            views: Math.round(Number(row.views ?? 0)),
            watchTimeMinutes: Number(row.estimatedMinutesWatched ?? 0),
            averageViewPercentage: Number(row.averageViewPercentage ?? 0),
            subscribersGained: Math.round(Number(row.subscribersGained ?? 0)),
            subscribersLost: Math.round(Number(row.subscribersLost ?? 0)),
          },
        });
      }
    }

    // 5. Per-video analytics for the 50 most recent videos
    const recent = details.slice(0, 50).map((v) => v.youtubeId);
    if (recent.length) {
      const videoRows = await fetchVideoAnalytics(channel.connectionId, channel.youtubeId, recent, start, end);
      const dbVideos = await prisma.youTubeVideo.findMany({
        where: { channelId },
        select: { id: true, youtubeId: true },
      });
      const map = new Map(dbVideos.map((v) => [v.youtubeId, v.id]));
      const seen = new Set<string>();
      for (const row of videoRows) {
        const ytId = (row as unknown as { video?: string }).video;
        const dbId = ytId ? map.get(ytId) : undefined;
        if (!dbId) continue;
        const date = new Date(row.date);
        if (Number.isNaN(date.getTime())) continue;
        const key = `${dbId}:${row.date}`;
        if (seen.has(key)) continue;
        seen.add(key);
        await prisma.videoAnalytics.upsert({
          where: { videoId_date: { videoId: dbId, date } },
          update: {
            views: Math.round(Number(row.views ?? 0)),
            impressions: row.impressions != null ? Math.round(Number(row.impressions)) : null,
            impressionsCtr: row.impressionsCtr != null ? Number(row.impressionsCtr) : null,
            watchTimeMinutes: Number(row.estimatedMinutesWatched ?? 0),
            averageViewDuration: Number(row.averageViewDuration ?? 0),
            averageViewPercentage: Number(row.averageViewPercentage ?? 0),
            subscribersGained: row.subscribersGained != null ? Math.round(Number(row.subscribersGained)) : null,
            subscribersLost: row.subscribersLost != null ? Math.round(Number(row.subscribersLost)) : null,
            likes: Math.round(Number(row.likes ?? 0)),
            comments: Math.round(Number(row.comments ?? 0)),
          },
          create: {
            videoId: dbId,
            date,
            views: Math.round(Number(row.views ?? 0)),
            impressions: row.impressions != null ? Math.round(Number(row.impressions)) : null,
            impressionsCtr: row.impressionsCtr != null ? Number(row.impressionsCtr) : null,
            watchTimeMinutes: Number(row.estimatedMinutesWatched ?? 0),
            averageViewDuration: Number(row.averageViewDuration ?? 0),
            averageViewPercentage: Number(row.averageViewPercentage ?? 0),
            subscribersGained: row.subscribersGained != null ? Math.round(Number(row.subscribersGained)) : null,
            subscribersLost: row.subscribersLost != null ? Math.round(Number(row.subscribersLost)) : null,
            likes: Math.round(Number(row.likes ?? 0)),
            comments: Math.round(Number(row.comments ?? 0)),
          },
        });
      }
    }

    await prisma.youTubeChannel.update({
      where: { id: channelId },
      data: {
        syncStatus: "idle",
        syncProgress: 100,
        lastSyncedAt: new Date(),
        syncError: null,
        videoCount: details.length || channel.videoCount,
      },
    });

    logger.info({ channelId, videos: details.length }, "Channel sync complete");
    return { videos: details.length };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Sync failed";
    await prisma.youTubeChannel.update({
      where: { id: channelId },
      data: { syncStatus: "error", syncError: message },
    });
    logger.error({ err, channelId }, "Channel sync failed");
    throw err;
  }
}

/** Builds the compact AI context from stored data. */
export async function buildChannelContext(channelId: string) {
  const channel = await prisma.youTubeChannel.findUnique({
    where: { id: channelId },
    include: {
      videos: { orderBy: { viewCount: "desc" }, take: 60 },
      channelAnalytics: { orderBy: { date: "desc" }, take: 28 },
    },
  });
  if (!channel) throw new Error("Channel not found");

  const avp = channel.channelAnalytics.length
    ? channel.channelAnalytics.reduce((s, r) => s + (r.averageViewPercentage ?? 0), 0) /
      channel.channelAnalytics.length
    : null;

  return {
    title: channel.title,
    description: channel.description ?? undefined,
    keywords: channel.keywords ?? undefined,
    subscriberCount: Number(channel.subscriberCount),
    videoCount: channel.videoCount,
    totalViews: Number(channel.viewCount),
    recentVideos: channel.videos.map((v) => ({
      title: v.title,
      views: Number(v.viewCount),
      likes: Number(v.likeCount),
      comments: Number(v.commentCount),
      publishedAt: v.publishedAt?.toISOString(),
      tags: v.tags,
      durationSeconds: v.durationSeconds,
    })),
    analyticsSummary: {
      averageViewPercentage: avp,
      recentViews: channel.channelAnalytics.reduce((s, r) => s + r.views, 0),
    },
  };
}
