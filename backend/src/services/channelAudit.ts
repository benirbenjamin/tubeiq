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
    videos,
    analytics: {
      averageViewPercentage: avpVals.length ? avpVals.reduce((a, b) => a + b, 0) / avpVals.length : null,
      impressionsCtr: ctrVals.length ? ctrVals.reduce((a, b) => a + b, 0) / ctrVals.length : null,
      recentViews: channel.channelAnalytics.reduce((s, r) => s + r.views, 0),
    },
  });

  return { channel, audit };
}
