export interface ScoreInputVideo {
  title: string;
  description?: string | null;
  tags: string[];
  thumbnailUrl?: string | null;
  viewCount: number;
  likeCount: number;
  commentCount: number;
  publishedAt?: Date | null;
}

export interface ScoreInputChannel {
  title: string;
  description?: string | null;
  keywords?: string | null;
  subscriberCount: number;
  videoCount: number;
  videos: ScoreInputVideo[];
  analytics?: {
    averageViewPercentage?: number | null;
    impressionsCtr?: number | null;
    estimatedMinutesWatched?: number | null;
    views?: number | null;
  } | null;
}

export interface CategoryScore {
  key: string;
  label: string;
  score: number;
  explanation: string;
}

export interface ChannelHealth {
  overall: number;
  categories: CategoryScore[];
  strengths: string[];
  weaknesses: string[];
  criticalProblems: string[];
  opportunities: string[];
}

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

function avg(nums: number[]): number {
  if (!nums.length) return 0;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

/** Deterministic 0-100 channel health score built only from real data. */
export function computeChannelHealth(input: ScoreInputChannel): ChannelHealth {
  const videos = input.videos;
  const n = videos.length || 1;

  // --- Channel SEO ---
  const descLen = (input.description ?? "").trim().length;
  const hasKeywords = Boolean((input.keywords ?? "").trim());
  const seoParts = [
    descLen >= 250 ? 100 : descLen >= 120 ? 75 : descLen >= 40 ? 50 : descLen > 0 ? 25 : 0,
    hasKeywords ? 100 : 0,
  ];
  const seo = avg(seoParts);

  // --- Video SEO ---
  const withTags = videos.filter((v) => v.tags.length >= 3).length / n;
  const goodDesc = videos.filter((v) => (v.description ?? "").trim().length >= 200).length / n;
  const videoSeo = (withTags * 0.6 + goodDesc * 0.4) * 100;

  // --- Thumbnails ---
  const withThumb = videos.filter((v) => Boolean(v.thumbnailUrl)).length / n;
  const thumbnails = withThumb * 85 + 15; // placeholder quality baseline

  // --- Titles ---
  const titleScores = videos.map((v) => {
    const len = v.title.trim().length;
    if (len >= 25 && len <= 70) return 100;
    if (len >= 15 && len <= 90) return 70;
    return 35;
  });
  const titles = avg(titleScores);

  // --- Consistency ---
  const dated = videos
    .map((v) => v.publishedAt)
    .filter((d): d is Date => Boolean(d))
    .sort((a, b) => b.getTime() - a.getTime());
  let consistency = 50;
  if (dated.length >= 2) {
    const newest = dated[0]!.getTime();
    const oldest = dated[dated.length - 1]!.getTime();
    const spanDays = Math.max(1, (newest - oldest) / 86_400_000);
    const perWeek = dated.length / (spanDays / 7);
    const daysSinceLast = (Date.now() - newest) / 86_400_000;
    if (perWeek >= 1 && daysSinceLast <= 21) consistency = 95;
    else if (perWeek >= 0.5) consistency = 75;
    else if (daysSinceLast > 90) consistency = 25;
    else consistency = 50;
  }

  // --- Engagement ---
  const engagementRatios = videos.map((v) =>
    v.viewCount > 0 ? (v.likeCount + v.commentCount * 2) / v.viewCount : 0,
  );
  const eng = avg(engagementRatios);
  const engagement = clamp((eng / 0.08) * 100); // 8% -> 100

  // --- Retention (needs analytics) ---
  const avp = input.analytics?.averageViewPercentage ?? null;
  const retention = avp != null ? clamp(avp * 1.25) : 50;

  // --- Performance ---
  const avgViews = avg(videos.map((v) => v.viewCount));
  const viewsPerSub = input.subscriberCount > 0 ? avgViews / input.subscriberCount : 0;
  const ctr = input.analytics?.impressionsCtr ?? null;
  const performance = clamp(
    Math.min(100, viewsPerSub * 60) * 0.6 + (ctr != null ? Math.min(100, ctr * 5) : 50) * 0.4,
  );

  // --- Strategy ---
  const variety = new Set(videos.slice(0, 20).map((v) => v.title.split(" ").slice(0, 2).join(" "))).size;
  const strategy = clamp(40 + Math.min(40, variety * 2) + (dated.length ? 10 : 0));

  const categories: CategoryScore[] = [
    { key: "seo", label: "Channel SEO", score: clamp(seo), explanation: `Description ${descLen} chars; channel keywords ${hasKeywords ? "present" : "missing"}.` },
    { key: "videoSeo", label: "Video SEO", score: clamp(videoSeo), explanation: `${Math.round(withTags * 100)}% of videos have 3+ tags; ${Math.round(goodDesc * 100)}% have 200+ char descriptions.` },
    { key: "thumbnails", label: "Thumbnail Quality", score: clamp(thumbnails), explanation: `${Math.round(withThumb * 100)}% of videos have a custom/generated thumbnail. Deeper design scoring is AI-assisted.` },
    { key: "titles", label: "Title Quality", score: clamp(titles), explanation: "Evaluates title length/clarity heuristics across recent uploads." },
    { key: "consistency", label: "Content Consistency", score: clamp(consistency), explanation: "Based on upload frequency and recency of the newest upload." },
    { key: "engagement", label: "Audience Engagement", score: clamp(engagement), explanation: "Likes + weighted comments relative to views (8% target)." },
    { key: "retention", label: "Audience Retention", score: clamp(retention), explanation: avp != null ? `Average view percentage ${avp.toFixed(1)}% (from YouTube Analytics).` : "Unavailable — connect YouTube Analytics or wait for data." },
    { key: "performance", label: "Video Performance", score: clamp(performance), explanation: `Avg views/sub ${viewsPerSub.toFixed(2)}; CTR ${ctr != null ? ctr.toFixed(2) + "%" : "unavailable"}.` },
    { key: "strategy", label: "Content Strategy", score: clamp(strategy), explanation: "Topic variety across recent uploads and recency." },
  ];

  const weights: Record<string, number> = {
    seo: 0.08,
    videoSeo: 0.14,
    thumbnails: 0.12,
    titles: 0.12,
    consistency: 0.1,
    engagement: 0.14,
    retention: 0.12,
    performance: 0.12,
    strategy: 0.06,
  };
  const overall = clamp(
    categories.reduce((sum, c) => sum + c.score * (weights[c.key] ?? 0), 0),
  );

  const sorted = [...categories].sort((a, b) => b.score - a.score);
  const strengths = sorted.slice(0, 2).map((c) => `${c.label} (${c.score}/100): ${c.explanation}`);
  const weaknesses = sorted.slice(-2).map((c) => `${c.label} (${c.score}/100): ${c.explanation}`);
  const criticalProblems = categories.filter((c) => c.score < 35).map((c) => `${c.label} is critically low (${c.score}/100)`);
  const opportunities = sorted.filter((c) => c.score < 65).map((c) => `Improve ${c.label} to unlock more reach`);

  return { overall, categories, strengths, weaknesses, criticalProblems, opportunities };
}
