import { prisma } from "../lib/prisma.js";
import { cache } from "../lib/redis.js";
import { logger } from "../lib/logger.js";
import { parseKeywordList } from "../lib/keywords.js";
import { fetchTrendingVideosForQuery } from "./youtube.js";

const STOPWORDS = new Set([
  "the", "and", "for", "with", "this", "that", "from", "your", "you", "are", "was", "were", "have",
  "has", "had", "how", "what", "why", "when", "where", "who", "will", "can", "could", "should",
  "would", "about", "into", "over", "under", "more", "most", "very", "just", "like", "get", "got",
  "make", "made", "new", "best", "top", "video", "videos", "youtube", "channel", "watch", "today",
  "full", "part", "episode", "ep", "official", "music", "song", "shorts", "short", "live", "use",
  "using", "used", "one", "two", "all", "not", "but", "out", "now", "its", "it's", "our", "their",
]);

export interface TrendingKeywordExample {
  youtubeId: string;
  title: string;
  views: number;
  channelTitle?: string;
  publishedAt?: string;
  thumbnailUrl?: string;
  url: string;
}

export interface TrendingKeyword {
  keyword: string;
  searchVolume: number;
  competition: number;
  trendScore: number;
  relevance: number;
  opportunityScore: number;
  videoCount: number;
  occurrences: number;
  inChannelTags: boolean;
  source: "youtube" | "channel" | "mixed";
  examples: TrendingKeywordExample[];
}

export interface TrendingKeywordResult {
  keywords: TrendingKeyword[];
  seeds: string[];
  generatedAt: string;
  note: string;
}

interface PoolVideo {
  youtubeId: string;
  title: string;
  tags: string[];
  views: number;
  channelTitle?: string;
  publishedAt?: string;
  thumbnailUrl?: string;
  source: "youtube" | "channel";
}

const memCache = new Map<string, { exp: number; value: TrendingKeywordResult }>();
const MEM_TTL_MS = 30 * 60 * 1000;
const CACHE_TTL_SECONDS = 3 * 60 * 60;

function clamp(n: number, min = 0, max = 100) {
  return Math.max(min, Math.min(max, Math.round(n)));
}

function normalizeKeyword(raw: string) {
  return raw
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^a-z0-9\s'-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTitlePhrases(title: string): string[] {
  const words = normalizeKeyword(title)
    .split(" ")
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  const phrases = new Set<string>();
  for (let i = 0; i < words.length; i++) {
    if (i + 1 < words.length) phrases.add(`${words[i]} ${words[i + 1]}`);
    if (i + 2 < words.length) phrases.add(`${words[i]} ${words[i + 1]} ${words[i + 2]}`);
  }
  return [...phrases];
}

function titleWords(title: string): string[] {
  return normalizeKeyword(title)
    .split(" ")
    .filter((w) => w.length >= 5 && !STOPWORDS.has(w));
}

function pickSeeds(
  channel: { title: string; keywords?: string | null },
  videos: Array<{ title: string; tags: string[] }>,
): string[] {
  const seeds: string[] = [];
  const seen = new Set<string>();
  const push = (value: string) => {
    const key = normalizeKeyword(value);
    if (!key || key.length < 3 || key.length > 50 || seen.has(key) || STOPWORDS.has(key)) return;
    seen.add(key);
    seeds.push(key);
  };
  for (const keyword of parseKeywordList(channel.keywords ?? "")) push(keyword);
  for (const v of videos.slice(0, 30)) {
    for (const tag of v.tags) push(tag);
  }
  for (const v of videos.slice(0, 12)) {
    for (const word of titleWords(v.title)) push(word);
  }
  if (!seeds.length) {
    for (const word of titleWords(channel.title)) push(word);
  }
  return seeds.slice(0, 2);
}

/**
 * Builds a trending keyword feed for a channel using:
 *  - recent YouTube search results in the channel's niche (when available)
 *  - tags, titles, views and recency from the channel's stored videos
 *
 * Search volume figures are estimates derived from recent video demand
 * signals, not Google Keyword Planner data.
 */
export async function loadTrendingKeywords(
  channelId: string,
  limit = 25,
): Promise<TrendingKeywordResult> {
  const mem = memCache.get(channelId);
  if (mem && mem.exp > Date.now()) {
    return { ...mem.value, keywords: mem.value.keywords.slice(0, Math.max(1, limit)) };
  }
  const cached = await cache.get<TrendingKeywordResult>(`feed:keywords:${channelId}`);
  if (cached && Array.isArray(cached.keywords)) {
    memCache.set(channelId, { exp: Date.now() + MEM_TTL_MS, value: cached });
    return { ...cached, keywords: cached.keywords.slice(0, Math.max(1, limit)) };
  }

  const channel = await prisma.youTubeChannel.findUnique({
    where: { id: channelId },
    include: {
      videos: {
        orderBy: { publishedAt: "desc" },
        take: 100,
        select: {
          youtubeId: true,
          title: true,
          tags: true,
          viewCount: true,
          publishedAt: true,
          thumbnailUrl: true,
        },
      },
    },
  });
  if (!channel) {
    return {
      keywords: [],
      seeds: [],
      generatedAt: new Date().toISOString(),
      note: "Channel not found.",
    };
  }

  const storedVideos: PoolVideo[] = channel.videos.map((v) => ({
    youtubeId: v.youtubeId,
    title: v.title,
    tags: v.tags,
    views: Number(v.viewCount),
    publishedAt: v.publishedAt?.toISOString(),
    thumbnailUrl: v.thumbnailUrl ?? undefined,
    source: "channel",
  }));

  const seeds = pickSeeds(channel, storedVideos);

  const poolMap = new Map<string, PoolVideo>();
  for (const v of storedVideos) poolMap.set(v.youtubeId, v);

  for (const seed of seeds) {
    try {
      const live = await fetchTrendingVideosForQuery(seed, {
        connectionId: channel.connectionId,
        regionCode: channel.country ?? undefined,
        publishedAfter: new Date(Date.now() - 45 * 86_400_000),
        maxResults: 15,
      });
      for (const v of live) {
        poolMap.set(v.youtubeId, {
          youtubeId: v.youtubeId,
          title: v.title,
          tags: v.tags,
          views: v.views,
          channelTitle: v.channelTitle,
          publishedAt: v.publishedAt,
          thumbnailUrl: v.thumbnailUrl,
          source: "youtube",
        });
      }
    } catch (err) {
      logger.warn({ err, channelId, seed }, "Trending keyword live search failed; using channel data");
    }
  }

  const pool = [...poolMap.values()];
  const poolSize = Math.max(1, pool.length);
  const totalViews = pool.reduce((sum, v) => sum + v.views, 0);
  const overallAvgViews = Math.max(1, totalViews / poolSize);

  interface Stat {
    keyword: string;
    occurrences: number;
    totalViews: number;
    maxViews: number;
    videos: Map<string, PoolVideo>;
    sources: Set<PoolVideo["source"]>;
  }
  const stats = new Map<string, Stat>();

  const addCandidate = (raw: string, video: PoolVideo, weight = 1) => {
    const keyword = normalizeKeyword(raw);
    if (keyword.length < 3 || keyword.length > 60) return;
    if (STOPWORDS.has(keyword)) return;
    const existing = stats.get(keyword) ?? {
      keyword,
      occurrences: 0,
      totalViews: 0,
      maxViews: 0,
      videos: new Map<string, PoolVideo>(),
      sources: new Set<PoolVideo["source"]>(),
    };
    existing.occurrences += weight;
    existing.totalViews += video.views * weight;
    existing.maxViews = Math.max(existing.maxViews, video.views);
    existing.videos.set(video.youtubeId, video);
    existing.sources.add(video.source);
    stats.set(keyword, existing);
  };

  for (const video of pool) {
    for (const tag of video.tags) addCandidate(tag, video, 1.4);
    for (const phrase of extractTitlePhrases(video.title)) addCandidate(phrase, video, 1);
    for (const word of titleWords(video.title)) addCandidate(word, video, 0.5);
  }

  const channelTagSet = new Set<string>();
  for (const v of storedVideos) for (const t of v.tags) channelTagSet.add(normalizeKeyword(t));
  for (const k of parseKeywordList(channel.keywords ?? "")) channelTagSet.add(normalizeKeyword(k));

  const seedTokens = seeds.flatMap((seed) => normalizeKeyword(seed).split(" ")).filter((w) => w.length >= 4);

  const keywords: TrendingKeyword[] = [];
  for (const stat of stats.values()) {
    const videoCount = stat.videos.size;
    const avgViews = stat.totalViews / Math.max(1, stat.occurrences);
    const seedHits = seedTokens.filter((token) => stat.keyword.includes(token)).length;
    const relevance = clamp(
      seedTokens.length
        ? 45 + (seedHits / Math.max(1, Math.min(seedTokens.length, 3))) * 55
        : 60,
    );
    const competition = clamp(
      (videoCount / poolSize) * 100 + (stat.occurrences / poolSize) * 30,
    );
    const trendScore = clamp(
      (avgViews / overallAvgViews) * 60 + (stat.sources.has("youtube") ? 15 : 0),
    );
    const searchVolume = Math.max(
      20,
      Math.round((stat.totalViews / 40) * (stat.sources.has("youtube") ? 1 : 0.5)),
    );
    const opportunityScore = clamp(
      trendScore * 0.45 + (100 - competition) * 0.25 + relevance * 0.3,
    );
    const examples = [...stat.videos.values()]
      .sort((a, b) => b.views - a.views)
      .slice(0, 3)
      .map((v) => ({
        youtubeId: v.youtubeId,
        title: v.title,
        views: v.views,
        channelTitle: v.channelTitle,
        publishedAt: v.publishedAt,
        thumbnailUrl: v.thumbnailUrl,
        url: `https://www.youtube.com/watch?v=${v.youtubeId}`,
      }));
    const source: TrendingKeyword["source"] =
      stat.sources.has("youtube") && stat.sources.has("channel")
        ? "mixed"
        : stat.sources.has("youtube")
          ? "youtube"
          : "channel";

    keywords.push({
      keyword: stat.keyword,
      searchVolume,
      competition,
      trendScore,
      relevance,
      opportunityScore,
      videoCount,
      occurrences: Math.round(stat.occurrences),
      inChannelTags: channelTagSet.has(stat.keyword),
      source,
      examples,
    });
  }

  keywords.sort(
    (a, b) => b.opportunityScore - a.opportunityScore || b.searchVolume - a.searchVolume,
  );
  const top = keywords.slice(0, 50);

  const result: TrendingKeywordResult = {
    keywords: top,
    seeds,
    generatedAt: new Date().toISOString(),
    note:
      "Search volume and competition are estimates derived from recent YouTube demand signals and your channel's own videos. Use them as guidance, not exact Keyword Planner numbers.",
  };

  memCache.set(channelId, { exp: Date.now() + MEM_TTL_MS, value: result });
  await cache.set(`feed:keywords:${channelId}`, result, CACHE_TTL_SECONDS);

  return { ...result, keywords: top.slice(0, Math.max(1, limit)) };
}
