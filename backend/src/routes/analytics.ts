import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { asyncHandler, HttpError } from "../middleware/error.js";
import { requireAuth } from "../middleware/auth.js";
import { computeAnalyticsInsights } from "../services/analyticsInsights.js";
import { fetchVideoAggregateAnalytics } from "../services/youtube.js";

const router = Router();

function rangeToDates(range: string, from?: string, to?: string) {
  const end = to ? new Date(to) : new Date();
  let start: Date;
  if (from) {
    start = new Date(from);
  } else {
    const days = Number(range) || 28;
    start = new Date(end.getTime() - days * 86_400_000);
  }
  return { start, end };
}

router.get(
  "/channel/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    const channel = await prisma.youTubeChannel.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (!channel) throw new HttpError(404, "Channel not found");

    const { start, end } = rangeToDates(
      String(req.query.range ?? "28"),
      req.query.from ? String(req.query.from) : undefined,
      req.query.to ? String(req.query.to) : undefined,
    );

    const tzOffsetMinutes = Number(req.query.tzOffset ?? 0) || 0;
    const rangeDays = Math.max(1, Math.round((end.getTime() - start.getTime()) / 86_400_000));

    const videos = await prisma.youTubeVideo.findMany({
      where: { channelId: channel.id },
      orderBy: { publishedAt: "desc" },
      take: 200,
    });
    const videoIds = videos.map((v) => v.id);

    // Per-video aggregates straight from YouTube Analytics (dimensions=video),
    // falling back to stored daily rows if the API is unavailable.
    const topVideoYoutubeIds = [...videos]
      .sort((a, b) => Number(b.viewCount) - Number(a.viewCount))
      .slice(0, 100)
      .map((v) => v.youtubeId);
    const [rows, liveAgg] = await Promise.all([
      prisma.channelAnalytics.findMany({
        where: { channelId: channel.id, date: { gte: start, lte: end } },
        orderBy: { date: "asc" },
      }),
      fetchVideoAggregateAnalytics(
        channel.connectionId,
        channel.youtubeId,
        topVideoYoutubeIds,
        start,
        end,
      ).catch(() => []),
    ]);

    const youtubeToDbId = new Map(videos.map((v) => [v.youtubeId, v.id]));
    const aggMap = new Map<
      string,
      { ctr: number | null; retention: number | null; periodViews: number }
    >();
    for (const row of liveAgg) {
      const ytId = (row as unknown as { video?: string }).video;
      const dbId = ytId ? youtubeToDbId.get(ytId) : undefined;
      if (!dbId) continue;
      aggMap.set(dbId, {
        ctr: row.impressionsCtr != null ? Number(row.impressionsCtr) : null,
        retention: row.averageViewPercentage != null ? Number(row.averageViewPercentage) : null,
        periodViews: Math.round(Number(row.views ?? 0)),
      });
    }

    if (aggMap.size === 0 && videoIds.length) {
      const analyticsAgg = await prisma.videoAnalytics.groupBy({
        by: ["videoId"],
        where: { videoId: { in: videoIds }, date: { gte: start, lte: end } },
        _avg: { impressionsCtr: true, averageViewPercentage: true },
        _sum: { views: true },
      });
      for (const a of analyticsAgg) {
        aggMap.set(a.videoId, {
          ctr: a._avg.impressionsCtr ?? null,
          retention: a._avg.averageViewPercentage ?? null,
          periodViews: a._sum.views ?? 0,
        });
      }
    }

    const series = rows.map((r) => ({
      date: r.date.toISOString().slice(0, 10),
      views: r.views,
      watchTimeMinutes: Math.round(r.watchTimeMinutes ?? 0),
      subscribersGained: r.subscribersGained ?? 0,
      subscribersLost: r.subscribersLost ?? 0,
      netSubscribers: (r.subscribersGained ?? 0) - (r.subscribersLost ?? 0),
      averageViewPercentage: r.averageViewPercentage ?? 0,
    }));

    const totals = series.reduce(
      (acc, r) => ({
        views: acc.views + r.views,
        watchTimeMinutes: acc.watchTimeMinutes + r.watchTimeMinutes,
        netSubscribers: acc.netSubscribers + r.netSubscribers,
      }),
      { views: 0, watchTimeMinutes: 0, netSubscribers: 0 },
    );

    const allVideos = videos.map((v) => {
      const agg = aggMap.get(v.id);
      return {
        id: v.id,
        title: v.title,
        views: Number(v.viewCount),
        likes: Number(v.likeCount),
        comments: Number(v.commentCount),
        periodViews: agg?.periodViews ?? 0,
        ctr: agg?.ctr ?? null,
        retention: agg?.retention ?? null,
      };
    });
    const videoPerformance = [...allVideos].sort((a, b) => b.views - a.views).slice(0, 10);

    const insights = computeAnalyticsInsights({
      videos: videos.map((v) => {
        const agg = aggMap.get(v.id);
        return {
          id: v.id,
          title: v.title,
          publishedAt: v.publishedAt,
          viewCount: Number(v.viewCount),
          likeCount: Number(v.likeCount),
          commentCount: Number(v.commentCount),
          durationSeconds: v.durationSeconds,
          tags: v.tags,
          description: v.description,
          ctr: agg?.ctr ?? null,
          retention: agg?.retention ?? null,
          periodViews: agg?.periodViews ?? 0,
        };
      }),
      channelRows: rows.map((r) => ({ date: r.date, views: r.views })),
      tzOffsetMinutes,
      rangeDays,
    });

    res.json({
      series,
      totals,
      videoPerformance,
      hasAnalytics: rows.length > 0,
      channelStats: {
        views: Number(channel.viewCount),
        subscribers: Number(channel.subscriberCount),
        videos: channel.videoCount,
      },
      insights,
    });
  }),
);

export default router;
