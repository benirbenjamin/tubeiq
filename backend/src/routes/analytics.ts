import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { asyncHandler, HttpError } from "../middleware/error.js";
import { requireAuth } from "../middleware/auth.js";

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

    const [rows, videos] = await Promise.all([
      prisma.channelAnalytics.findMany({
        where: { channelId: channel.id, date: { gte: start, lte: end } },
        orderBy: { date: "asc" },
      }),
      prisma.youTubeVideo.findMany({
        where: { channelId: channel.id },
        orderBy: { viewCount: "desc" },
        take: 10,
        include: { analytics: { where: { date: { gte: start, lte: end } } } },
      }),
    ]);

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

    const videoPerformance = videos.map((v) => ({
      id: v.id,
      title: v.title,
      views: Number(v.viewCount),
      likes: Number(v.likeCount),
      comments: Number(v.commentCount),
      periodViews: v.analytics.reduce((s, a) => s + a.views, 0),
      ctr: (() => {
        const vals = v.analytics.map((a) => a.impressionsCtr).filter((x): x is number => x != null);
        return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
      })(),
      retention: (() => {
        if (!v.analytics.length) return null;
        return v.analytics.reduce((s, a) => s + (a.averageViewPercentage ?? 0), 0) / v.analytics.length;
      })(),
    }));

    res.json({ series, totals, videoPerformance, hasAnalytics: rows.length > 0 });
  }),
);

export default router;
