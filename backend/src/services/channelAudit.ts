import { prisma } from "../lib/prisma.js";
import { computeChannelAudit, type AuditVideoInput } from "./contentAudit.js";

/**
 * Loads a channel's stored data and computes the deterministic content,
 * monetization and reused-content audit used by the API and AI audit.
 */
export async function loadChannelAudit(channelId: string) {
  const channel = await prisma.youTubeChannel.findUnique({
    where: { id: channelId },
    include: {
      videos: {
        orderBy: { publishedAt: "desc" },
        take: 100,
        include: { analytics: { orderBy: { date: "desc" }, take: 28 } },
      },
      channelAnalytics: { orderBy: { date: "desc" }, take: 28 },
    },
  });
  if (!channel) throw new Error("Channel not found");

  const videos: AuditVideoInput[] = channel.videos.map((v) => {
    const ctrVals = v.analytics.map((a) => a.impressionsCtr).filter((x): x is number => x != null);
    const retentionVals = v.analytics
      .map((a) => a.averageViewPercentage)
      .filter((x): x is number => x != null);
    return {
      id: v.id,
      youtubeId: v.youtubeId,
      title: v.title,
      description: v.description,
      tags: v.tags,
      thumbnailUrl: v.thumbnailUrl,
      publishedAt: v.publishedAt,
      durationSeconds: v.durationSeconds,
      viewCount: Number(v.viewCount),
      likeCount: Number(v.likeCount),
      commentCount: Number(v.commentCount),
      privacyStatus: v.privacyStatus,
      publishAt: v.publishAt,
      ctr: ctrVals.length ? ctrVals.reduce((a, b) => a + b, 0) / ctrVals.length : null,
      avgRetention: retentionVals.length
        ? retentionVals.reduce((a, b) => a + b, 0) / retentionVals.length
        : null,
    };
  });

  const since12m = new Date(Date.now() - 365 * 86_400_000);
  const since90d = new Date(Date.now() - 90 * 86_400_000);
  const [analyticsAgg, uploadsLast90d, shortVideos] = await Promise.all([
    prisma.channelAnalytics.aggregate({
      where: { channelId, date: { gte: since12m } },
      _sum: { watchTimeMinutes: true },
      _count: { _all: true },
    }),
    prisma.youTubeVideo.count({
      where: {
        channelId,
        publishedAt: { gte: since90d },
        OR: [{ privacyStatus: "public" }, { privacyStatus: null }],
      },
    }),
    prisma.youTubeVideo.findMany({
      where: { channelId, durationSeconds: { lte: 180 } },
      select: { id: true },
    }),
  ]);

  let shortsViewsLast90d: number | null = null;
  if (shortVideos.length) {
    const shortsAgg = await prisma.videoAnalytics
      .aggregate({
        where: {
          videoId: { in: shortVideos.map((v) => v.id) },
          date: { gte: since90d },
        },
        _sum: { views: true },
        _count: { _all: true },
      })
      .catch(() => null);
    if (shortsAgg && shortsAgg._count._all > 0) {
      shortsViewsLast90d = shortsAgg._sum.views ?? 0;
    }
  }
  const watchHoursLast12m =
    analyticsAgg._count._all > 0 ? (analyticsAgg._sum.watchTimeMinutes ?? 0) / 60 : null;

  const avpVals = channel.channelAnalytics
    .map((r) => r.averageViewPercentage)
    .filter((x): x is number => x != null);
  const ctrVals = channel.channelAnalytics
    .map((r) => r.impressionsCtr)
    .filter((x): x is number => x != null);

  const audit = computeChannelAudit({
    id: channel.id,
    title: channel.title,
    description: channel.description,
    keywords: channel.keywords,
    avatarUrl: channel.avatarUrl,
    bannerUrl: channel.bannerUrl,
    subscriberCount: Number(channel.subscriberCount),
    videoCount: channel.videoCount,
    watchHoursLast12m,
    shortsViewsLast90d,
    validPublicUploadsLast90d: uploadsLast90d,
    videos,
    analytics: {
      averageViewPercentage: avpVals.length ? avpVals.reduce((a, b) => a + b, 0) / avpVals.length : null,
      impressionsCtr: ctrVals.length ? ctrVals.reduce((a, b) => a + b, 0) / ctrVals.length : null,
      recentViews: channel.channelAnalytics.reduce((s, r) => s + r.views, 0),
    },
  });

  return { channel, audit };
}
