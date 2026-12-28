// Upload-timing, audience-activity and video-pattern analysis built from
// stored YouTube Analytics data. Hourly viewer activity is not exposed by the
// YouTube Analytics API, so upload windows are estimated from publish times
// correlated with each video's performance.

export const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

interface TimeSlot {
  key: string;
  label: string;
  startHour: number;
  endHour: number;
}

const TIME_SLOTS: TimeSlot[] = [
  { key: "night", label: "00:00–05:59 (night)", startHour: 0, endHour: 5 },
  { key: "morning", label: "06:00–08:59 (morning)", startHour: 6, endHour: 8 },
  { key: "late_morning", label: "09:00–11:59 (late morning)", startHour: 9, endHour: 11 },
  { key: "midday", label: "12:00–14:59 (midday)", startHour: 12, endHour: 14 },
  { key: "afternoon", label: "15:00–17:59 (afternoon)", startHour: 15, endHour: 17 },
  { key: "evening", label: "18:00–20:59 (evening)", startHour: 18, endHour: 20 },
  { key: "late_evening", label: "21:00–23:59 (late evening)", startHour: 21, endHour: 23 },
];

function slotForHour(hour: number): TimeSlot {
  return TIME_SLOTS.find((s) => hour >= s.startHour && hour <= s.endHour) ?? TIME_SLOTS[0];
}

export interface TimingVideoInput {
  id: string;
  title: string;
  publishedAt?: Date | null;
  viewCount: number;
  likeCount: number;
  commentCount: number;
  durationSeconds: number;
  tags: string[];
  description?: string | null;
  ctr?: number | null;
  retention?: number | null;
  periodViews?: number;
}

export interface TimingChannelRow {
  date: Date;
  views: number;
}

export interface DayStat {
  dayIndex: number;
  day: string;
  videoCount: number;
  avgViews: number;
  avgViewsPerDay: number;
  avgEngagementRate: number;
}

export interface HourStat {
  hour: number;
  label: string;
  videoCount: number;
  avgViews: number;
  avgViewsPerDay: number;
}

export interface UploadSlot {
  dayIndex: number;
  day: string;
  slot: string;
  hourStart: number;
  hourEnd: number;
  label: string;
  videoCount: number;
  avgViews: number;
  avgViewsPerDay: number;
  relativeLiftPercent: number;
  confidence: "high" | "medium" | "low";
  examples: Array<{ id: string; title: string; views: number }>;
}

export interface AudienceDay {
  dayIndex: number;
  day: string;
  views: number;
  share: number;
}

export interface VideoPattern {
  title: string;
  detail: string;
  evidence: string;
}

export interface VideoHighlight {
  id: string;
  title: string;
  views: number;
  viewsPerDay: number;
  ctr: number | null;
  retention: number | null;
  publishedAt?: string;
}

export interface AnalyticsInsights {
  timezoneOffsetMinutes: number;
  generatedAt: string;
  sampleSize: number;
  totalVideos: number;
  methodology: string[];
  caveats: string[];
  bestDays: DayStat[];
  bestHours: HourStat[];
  recommendedSlots: UploadSlot[];
  audienceActiveDays: AudienceDay[];
  audienceNote: string;
  facts: string[];
  uploadCadence: {
    uploadsPerWeek: number;
    averageGapDays: number | null;
    mostActiveDays: string[];
    lastUploadDaysAgo: number | null;
  };
  videoPatterns: VideoPattern[];
  topVideos: VideoHighlight[];
  underperformers: VideoHighlight[];
}

interface VideoMetric {
  video: TimingVideoInput;
  views: number;
  viewsPerDay: number;
  engagementRate: number;
  daysSincePublish: number;
  ctr: number | null;
  retention: number | null;
  localDayIndex?: number;
  localHour?: number;
  slot?: TimeSlot;
}

function clamp(n: number, min = 0, max = 100) {
  return Math.max(min, Math.min(max, Math.round(n)));
}

function avg(nums: number[]): number | null {
  if (!nums.length) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function round1(n: number) {
  return Math.round(n * 10) / 10;
}

function formatNumber(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.round(n));
}

export function computeAnalyticsInsights(input: {
  videos: TimingVideoInput[];
  channelRows: TimingChannelRow[];
  tzOffsetMinutes: number;
  rangeDays: number;
}): AnalyticsInsights {
  const offset = Math.max(-840, Math.min(840, Math.round(input.tzOffsetMinutes || 0)));
  const now = Date.now();

  const metrics: VideoMetric[] = input.videos
    .filter((v) => v.publishedAt && !Number.isNaN(v.publishedAt.getTime()))
    .map((video) => {
      const publishedAt = video.publishedAt as Date;
      const daysSincePublish = Math.max(1, (now - publishedAt.getTime()) / 86_400_000);
      const views = Math.max(0, video.viewCount);
      const viewsPerDay = views / Math.max(7, daysSincePublish);
      const engagementRate =
        views > 0 ? (video.likeCount + video.commentCount * 2) / views : 0;
      const localDate = new Date(publishedAt.getTime() + offset * 60_000);
      const localDayIndex = localDate.getUTCDay();
      const localHour = localDate.getUTCHours();
      return {
        video,
        views,
        viewsPerDay,
        engagementRate,
        daysSincePublish,
        ctr: video.ctr ?? null,
        retention: video.retention ?? null,
        localDayIndex,
        localHour,
        slot: slotForHour(localHour),
      };
    });

  const sampleSize = metrics.length;
  const overallAvgVpd = avg(metrics.map((m) => m.viewsPerDay)) ?? 0;
  const overallAvgViews = avg(metrics.map((m) => m.views)) ?? 0;

  // --- Best upload days -----------------------------------------------------
  const dayGroups = new Map<number, VideoMetric[]>();
  for (const m of metrics) {
    const d = m.localDayIndex as number;
    const list = dayGroups.get(d) ?? [];
    list.push(m);
    dayGroups.set(d, list);
  }
  const bestDays: DayStat[] = [...dayGroups.entries()]
    .map(([dayIndex, list]) => ({
      dayIndex,
      day: DAY_NAMES[dayIndex],
      videoCount: list.length,
      avgViews: Math.round(avg(list.map((m) => m.views)) ?? 0),
      avgViewsPerDay: Math.round(avg(list.map((m) => m.viewsPerDay)) ?? 0),
      avgEngagementRate: round1((avg(list.map((m) => m.engagementRate)) ?? 0) * 100),
    }))
    .sort((a, b) => b.avgViewsPerDay - a.avgViewsPerDay || b.avgViews - a.avgViews);

  // --- Best upload hours ----------------------------------------------------
  const hourGroups = new Map<number, VideoMetric[]>();
  for (const m of metrics) {
    const h = m.localHour as number;
    const list = hourGroups.get(h) ?? [];
    list.push(m);
    hourGroups.set(h, list);
  }
  const bestHours: HourStat[] = [...hourGroups.entries()]
    .map(([hour, list]) => ({
      hour,
      label: `${String(hour).padStart(2, "0")}:00`,
      videoCount: list.length,
      avgViews: Math.round(avg(list.map((m) => m.views)) ?? 0),
      avgViewsPerDay: Math.round(avg(list.map((m) => m.viewsPerDay)) ?? 0),
    }))
    .sort((a, b) => b.avgViewsPerDay - a.avgViewsPerDay);

  // --- Day + time-slot combinations ----------------------------------------
  const slotGroups = new Map<string, VideoMetric[]>();
  for (const m of metrics) {
    const key = `${m.localDayIndex}:${m.slot?.key}`;
    const list = slotGroups.get(key) ?? [];
    list.push(m);
    slotGroups.set(key, list);
  }
  const recommendedSlots: UploadSlot[] = [...slotGroups.entries()]
    .map(([key, list]) => {
      const first = list[0];
      const dayIndex = first.localDayIndex as number;
      const slot = first.slot as TimeSlot;
      const avgVpd = avg(list.map((m) => m.viewsPerDay)) ?? 0;
      const avgViews = avg(list.map((m) => m.views)) ?? 0;
      const lift = overallAvgVpd > 0 ? ((avgVpd - overallAvgVpd) / overallAvgVpd) * 100 : 0;
      return {
        dayIndex,
        day: DAY_NAMES[dayIndex],
        slot: slot.key,
        hourStart: slot.startHour,
        hourEnd: slot.endHour,
        label: `${DAY_NAMES[dayIndex]} ${slot.label}`,
        videoCount: list.length,
        avgViews: Math.round(avgViews),
        avgViewsPerDay: Math.round(avgVpd),
        relativeLiftPercent: Math.round(lift),
        confidence: (list.length >= 3 ? "high" : list.length === 2 ? "medium" : "low") as
          | "high"
          | "medium"
          | "low",
        examples: [...list]
          .sort((a, b) => b.views - a.views)
          .slice(0, 3)
          .map((m) => ({ id: m.video.id, title: m.video.title, views: m.views })),
      };
    })
    .sort((a, b) => b.avgViewsPerDay - a.avgViewsPerDay || b.videoCount - a.videoCount)
    .slice(0, 5);

  // --- Audience active days (from daily channel analytics) -----------------
  const audienceMap = new Map<number, number>();
  for (const row of input.channelRows) {
    if (Number.isNaN(row.date.getTime())) continue;
    const dayIndex = row.date.getUTCDay();
    audienceMap.set(dayIndex, (audienceMap.get(dayIndex) ?? 0) + row.views);
  }
  const audienceTotal = [...audienceMap.values()].reduce((a, b) => a + b, 0);
  const audienceActiveDays: AudienceDay[] = DAY_ORDER.map((dayIndex) => {
    const views = audienceMap.get(dayIndex) ?? 0;
    return {
      dayIndex,
      day: DAY_NAMES[dayIndex],
      views,
      share: audienceTotal > 0 ? round1((views / audienceTotal) * 100) : 0,
    };
  }).sort((a, b) => b.views - a.views);

  // Fallback heuristic if upload history is too short.
  const topAudienceDay = audienceActiveDays.find((d) => d.views > 0) ?? null;
  if (!recommendedSlots.length) {
    if (topAudienceDay) {
      recommendedSlots.push({
        dayIndex: topAudienceDay.dayIndex,
        day: topAudienceDay.day,
        slot: "evening",
        hourStart: 18,
        hourEnd: 20,
        label: `${topAudienceDay.day} 18:00–20:59 (evening)`,
        videoCount: 0,
        avgViews: 0,
        avgViewsPerDay: 0,
        relativeLiftPercent: 0,
        confidence: "low",
        examples: [],
      });
    } else {
      recommendedSlots.push({
        dayIndex: 4,
        day: "Thursday",
        slot: "afternoon",
        hourStart: 15,
        hourEnd: 17,
        label: "Thursday 15:00–17:59 (afternoon)",
        videoCount: 0,
        avgViews: 0,
        avgViewsPerDay: 0,
        relativeLiftPercent: 0,
        confidence: "low",
        examples: [],
      });
    }
  }

  // --- Upload cadence -------------------------------------------------------
  const sortedByDate = [...metrics].sort(
    (a, b) => (b.video.publishedAt as Date).getTime() - (a.video.publishedAt as Date).getTime(),
  );
  let uploadsPerWeek = 0;
  let averageGapDays: number | null = null;
  let lastUploadDaysAgo: number | null = null;
  if (sortedByDate.length >= 2) {
    const newest = (sortedByDate[0].video.publishedAt as Date).getTime();
    const oldest = (sortedByDate[sortedByDate.length - 1].video.publishedAt as Date).getTime();
    const spanDays = Math.max(1, (newest - oldest) / 86_400_000);
    uploadsPerWeek = round1(sortedByDate.length / (spanDays / 7));
    const gaps: number[] = [];
    for (let i = 1; i < sortedByDate.length; i++) {
      gaps.push(
        ((sortedByDate[i - 1].video.publishedAt as Date).getTime() -
          (sortedByDate[i].video.publishedAt as Date).getTime()) /
          86_400_000,
      );
    }
    averageGapDays = round1(avg(gaps) ?? 0);
    lastUploadDaysAgo = Math.round((now - newest) / 86_400_000);
  } else if (sortedByDate.length === 1) {
    lastUploadDaysAgo = Math.round(
      (now - (sortedByDate[0].video.publishedAt as Date).getTime()) / 86_400_000,
    );
  }

  // --- Video performance patterns (top vs lower performers) ----------------
  const sortedByVpd = [...metrics].sort((a, b) => b.viewsPerDay - a.viewsPerDay);
  const quartile = Math.max(1, Math.floor(sortedByVpd.length / 4));
  const topGroup = sortedByVpd.slice(0, quartile);
  const bottomGroup =
    sortedByVpd.length >= 4 ? sortedByVpd.slice(-quartile) : sortedByVpd.slice(quartile);
  const videoPatterns: VideoPattern[] = [];
  if (topGroup.length && bottomGroup.length) {
    const addPattern = (
      title: string,
      topVal: number | null,
      bottomVal: number | null,
      format: (v: number) => string,
      minimumDiff: number,
      advice: string,
    ) => {
      if (topVal == null || bottomVal == null) return;
      if (Math.abs(topVal - bottomVal) < minimumDiff) return;
      videoPatterns.push({
        title,
        detail: `Top-performing videos average ${format(topVal)} vs ${format(bottomVal)} for lower performers. ${advice}`,
        evidence: `Top group: ${topGroup.length} videos · lower group: ${bottomGroup.length} videos`,
      });
    };
    addPattern(
      "Click-through rate",
      avg(topGroup.map((m) => m.ctr).filter((x): x is number => x != null)),
      avg(bottomGroup.map((m) => m.ctr).filter((x): x is number => x != null)),
      (v) => `${v.toFixed(1)}%`,
      1,
      "Thumbnails and titles are likely your biggest lever — test simpler thumbnails and clearer titles.",
    );
    addPattern(
      "Average view percentage",
      avg(topGroup.map((m) => m.retention).filter((x): x is number => x != null)),
      avg(bottomGroup.map((m) => m.retention).filter((x): x is number => x != null)),
      (v) => `${v.toFixed(0)}%`,
      5,
      "Improve hooks in the first 15–30 seconds and cut slow intros or filler.",
    );
    addPattern(
      "Video length",
      avg(topGroup.map((m) => m.video.durationSeconds / 60)),
      avg(bottomGroup.map((m) => m.video.durationSeconds / 60)),
      (v) => `${v.toFixed(1)} min`,
      2,
      "Match your successful video length or tighten longer uploads to keep retention high.",
    );
    addPattern(
      "Title length",
      avg(topGroup.map((m) => m.video.title.length)),
      avg(bottomGroup.map((m) => m.video.title.length)),
      (v) => `${Math.round(v)} chars`,
      8,
      "Use titles in the length range that performs best on your channel.",
    );
    addPattern(
      "Tag count",
      avg(topGroup.map((m) => m.video.tags.length)),
      avg(bottomGroup.map((m) => m.video.tags.length)),
      (v) => `${Math.round(v)} tags`,
      3,
      "Keep 5–15 relevant tags and lead with your main topic keyword.",
    );
    addPattern(
      "Description length",
      avg(topGroup.map((m) => (m.video.description ?? "").length)),
      avg(bottomGroup.map((m) => (m.video.description ?? "").length)),
      (v) => `${Math.round(v)} chars`,
      100,
      "Write fuller descriptions with context, chapters and a call to action.",
    );
    addPattern(
      "Engagement rate",
      avg(topGroup.map((m) => m.engagementRate)),
      avg(bottomGroup.map((m) => m.engagementRate)),
      (v) => `${(v * 100).toFixed(1)}%`,
      0.01,
      "Ask one specific question in videos and reply to comments to lift engagement.",
    );
  }

  // --- Facts ----------------------------------------------------------------
  const facts: string[] = [];
  facts.push(
    `Upload timing is estimated from ${sampleSize} video${sampleSize === 1 ? "" : "s"} with publish dates (times shown in your local timezone, UTC${offset >= 0 ? "+" : ""}${offset / 60}).`,
  );
  if (bestDays.length) {
    const best = bestDays[0];
    facts.push(
      `${best.day} is your strongest upload day: ${best.videoCount} video${best.videoCount === 1 ? "" : "s"} average ${formatNumber(best.avgViews)} views and ${formatNumber(best.avgViewsPerDay)} views/day (channel average ${formatNumber(overallAvgVpd)} views/day).`,
    );
  }
  if (estimatedHour(bestHours)) {
    const best = estimatedHour(bestHours)!;
    facts.push(
      `Your best-performing upload hour so far is around ${best.label} (${best.videoCount} video${best.videoCount === 1 ? "" : "s"}, ${formatNumber(best.avgViewsPerDay)} views/day average).`,
    );
  }
  if (recommendedSlots.length) {
    const slot = recommendedSlots[0];
    facts.push(
      slot.videoCount > 0
        ? `Recommended window: ${slot.label} — averages ${formatNumber(slot.avgViewsPerDay)} views/day (${slot.relativeLiftPercent >= 0 ? "+" : ""}${slot.relativeLiftPercent}% vs channel average) across ${slot.videoCount} video${slot.videoCount === 1 ? "" : "s"} (${slot.confidence} confidence).`
        : `Not enough upload history yet — suggested starting window: ${slot.label} (low-confidence heuristic).`,
    );
  }
  if (topAudienceDay && topAudienceDay.views > 0) {
    facts.push(
      `${topAudienceDay.day} is your most active audience day: ${topAudienceDay.share}% of views in the selected period.`,
    );
  }
  if (sortedByDate.length >= 2) {
    facts.push(
      `Upload cadence: about ${uploadsPerWeek} video${uploadsPerWeek === 1 ? "" : "s"} per week, average gap ${averageGapDays ?? 0} days${lastUploadDaysAgo != null ? `, last upload ${lastUploadDaysAgo} day${lastUploadDaysAgo === 1 ? "" : "s"} ago` : ""}.`,
    );
  }
  if (videoPatterns.length) {
    facts.push(`Video analysis found ${videoPatterns.length} performance pattern${videoPatterns.length === 1 ? "" : "s"} (see patterns below).`);
  }

  const topVideos: VideoHighlight[] = sortedByVpd.slice(0, 5).map((m) => ({
    id: m.video.id,
    title: m.video.title,
    views: m.views,
    viewsPerDay: Math.round(m.viewsPerDay),
    ctr: m.ctr,
    retention: m.retention,
    publishedAt: m.video.publishedAt?.toISOString(),
  }));
  const underperformers: VideoHighlight[] = [...sortedByVpd]
    .filter((m) => m.views > 0)
    .slice(-5)
    .reverse()
    .map((m) => ({
      id: m.video.id,
      title: m.video.title,
      views: m.views,
      viewsPerDay: Math.round(m.viewsPerDay),
      ctr: m.ctr,
      retention: m.retention,
      publishedAt: m.video.publishedAt?.toISOString(),
    }));

  return {
    timezoneOffsetMinutes: offset,
    generatedAt: new Date().toISOString(),
    sampleSize,
    totalVideos: input.videos.length,
    methodology: [
      "Upload day/hour buckets use each video's publish timestamp converted to your local timezone.",
      "Performance uses lifetime views normalized per day (views ÷ max(7, days since publish)) so old videos don't dominate.",
      "Audience active days come from your daily YouTube Analytics views in the selected range.",
      "Video patterns compare the top quartile of videos by views/day against the lower-performing group.",
    ],
    caveats: [
      "YouTube Analytics API does not expose hourly viewer-active times. Best upload windows are estimates from your upload history and performance, not realtime audience activity.",
      "Small samples give low-confidence estimates; more synced videos and analytics improve accuracy.",
      "Correlation is not causation — topic, thumbnail, competition and seasonality also affect views.",
    ],
    bestDays,
    bestHours,
    recommendedSlots,
    audienceActiveDays,
    audienceNote:
      "Audience activity by day is calculated from your daily analytics. Hourly active-viewer data is only available in YouTube Studio's Audience tab; upload windows here are estimated from when your videos were published and how they performed.",
    facts,
    uploadCadence: {
      uploadsPerWeek,
      averageGapDays,
      mostActiveDays: bestDays.slice(0, 3).map((d) => d.day),
      lastUploadDaysAgo,
    },
    videoPatterns,
    topVideos,
    underperformers,
  };
}

function estimatedHour(hours: HourStat[]): HourStat | null {
  if (!hours.length) return null;
  // Prefer hours with at least 2 videos when available.
  const strong = hours.filter((h) => h.videoCount >= 2);
  return strong[0] ?? hours[0];
}
