import { google } from "googleapis";
import type { OAuth2Client } from "google-auth-library";
import { env } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { encrypt, decrypt } from "../lib/crypto.js";
import { logger } from "../lib/logger.js";

export const YOUTUBE_SCOPES = [
  "https://www.googleapis.com/auth/youtube",
  // Required by the Data API for reading/replying to comments.
  "https://www.googleapis.com/auth/youtube.force-ssl",
  "https://www.googleapis.com/auth/yt-analytics.readonly",
  "openid",
  "email",
  "profile",
];

function resolveRedirectUri(redirectUri?: string) {
  return (
    redirectUri ||
    env.GOOGLE_REDIRECT_URI ||
    `${env.BACKEND_URL}/api/youtube/oauth/callback`
  );
}

export function createOAuthClient(redirectUri?: string): OAuth2Client {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    throw new Error("Google OAuth is not configured");
  }
  return new google.auth.OAuth2(
    env.GOOGLE_CLIENT_ID,
    env.GOOGLE_CLIENT_SECRET,
    resolveRedirectUri(redirectUri),
  );
}

export function getAuthUrl(state: string, redirectUri?: string) {
  const client = createOAuthClient(redirectUri);
  return client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: true,
    scope: YOUTUBE_SCOPES,
    state,
  });
}

export interface GoogleIdentity {
  sub: string;
  email?: string;
  name?: string;
  picture?: string;
}

export async function exchangeCodeForTokens(code: string, redirectUri?: string) {
  const client = createOAuthClient(redirectUri);
  const { tokens } = await client.getToken(code);
  client.setCredentials(tokens);

  let identity: GoogleIdentity = { sub: "" };
  try {
    const oauth2 = google.oauth2({ version: "v2", auth: client });
    const { data } = await oauth2.userinfo.get();
    identity = {
      sub: data.id ?? "",
      email: data.email ?? undefined,
      name: data.name ?? undefined,
      picture: data.picture ?? undefined,
    };
  } catch (err) {
    logger.warn({ err }, "Could not fetch Google identity");
  }

  return {
    tokens,
    identity,
    accessToken: tokens.access_token ?? "",
    refreshToken: tokens.refresh_token ?? "",
    expiryDate: tokens.expiry_date ?? null,
    scope: tokens.scope ?? "",
  };
}

/** Returns an OAuth2 client with (refreshed) credentials for a connection. */
export async function getAuthedClient(connectionId: string): Promise<OAuth2Client> {
  const conn = await prisma.youTubeConnection.findUnique({ where: { id: connectionId } });
  if (!conn || conn.revoked) throw new Error("YouTube connection not found or revoked");

  const client = createOAuthClient();
  client.setCredentials({
    access_token: decrypt(conn.accessToken),
    refresh_token: conn.refreshToken ? decrypt(conn.refreshToken) : undefined,
    expiry_date: conn.tokenExpiry ? conn.tokenExpiry.getTime() : undefined,
  });

  const needsRefresh =
    !conn.tokenExpiry || conn.tokenExpiry.getTime() - Date.now() < 60 * 1000;

  if (needsRefresh && conn.refreshToken) {
    try {
      const { credentials } = await client.refreshAccessToken();
      client.setCredentials(credentials);
      await prisma.youTubeConnection.update({
        where: { id: conn.id },
        data: {
          accessToken: encrypt(credentials.access_token ?? decrypt(conn.accessToken)),
          tokenExpiry: credentials.expiry_date
            ? new Date(credentials.expiry_date)
            : conn.tokenExpiry,
        },
      });
    } catch (err) {
      logger.error({ err, connectionId }, "Failed to refresh Google access token");
      throw new Error("Google authorization expired. Please reconnect your channel.");
    }
  }

  return client;
}

export async function revokeConnection(connectionId: string) {
  const conn = await prisma.youTubeConnection.findUnique({ where: { id: connectionId } });
  if (!conn) return;
  try {
    const client = await getAuthedClient(connectionId);
    const token = decrypt(conn.accessToken);
    await client.revokeToken(token);
  } catch (err) {
    logger.warn({ err }, "Token revoke failed (continuing)");
  }
  await prisma.youTubeConnection.update({
    where: { id: connectionId },
    data: { revoked: true },
  });
}

// ===========================================================================
// DATA API
// ===========================================================================

export interface ChannelSnapshot {
  youtubeId: string;
  title: string;
  handle?: string;
  description?: string;
  avatarUrl?: string;
  bannerUrl?: string;
  subscriberCount: number;
  viewCount: number;
  videoCount: number;
  keywords?: string;
  country?: string;
  uploadsPlaylistId?: string;
}

export async function fetchMyChannels(connectionId: string): Promise<ChannelSnapshot[]> {
  const auth = await getAuthedClient(connectionId);
  const youtube = google.youtube({ version: "v3", auth });
  const { data } = await youtube.channels.list({
    part: ["snippet", "statistics", "contentDetails", "brandingSettings"],
    mine: true,
    maxResults: 50,
  });

  return (data.items ?? []).map((c) => ({
    youtubeId: c.id!,
    title: c.snippet?.title ?? "Untitled channel",
    handle: c.snippet?.customUrl ?? undefined,
    description: c.snippet?.description ?? undefined,
    avatarUrl: c.snippet?.thumbnails?.high?.url ?? c.snippet?.thumbnails?.default?.url ?? undefined,
    bannerUrl: (c.brandingSettings as any)?.image?.bannerExternalUrl ?? undefined,
    subscriberCount: Number(c.statistics?.subscriberCount ?? 0),
    viewCount: Number(c.statistics?.viewCount ?? 0),
    videoCount: Number(c.statistics?.videoCount ?? 0),
    keywords: (c.brandingSettings as any)?.channel?.keywords ?? undefined,
    country: c.snippet?.country ?? undefined,
    uploadsPlaylistId: c.contentDetails?.relatedPlaylists?.uploads ?? undefined,
  }));
}

export async function listUploadVideoIds(
  connectionId: string,
  uploadsPlaylistId: string,
): Promise<string[]> {
  const auth = await getAuthedClient(connectionId);
  const youtube = google.youtube({ version: "v3", auth });
  const ids: string[] = [];
  let pageToken: string | undefined;

  do {
    const { data } = await youtube.playlistItems.list({
      part: ["contentDetails"],
      playlistId: uploadsPlaylistId,
      maxResults: 50,
      pageToken,
    });
    for (const item of data.items ?? []) {
      const vid = item.contentDetails?.videoId;
      if (vid) ids.push(vid);
    }
    pageToken = data.nextPageToken ?? undefined;
  } while (pageToken);

  return ids;
}

export interface VideoSnapshot {
  youtubeId: string;
  title: string;
  description?: string;
  thumbnailUrl?: string;
  publishedAt?: Date;
  durationSeconds: number;
  tags: string[];
  categoryId?: string;
  viewCount: number;
  likeCount: number;
  commentCount: number;
  privacyStatus?: string;
  uploadStatus?: string;
  publishAt?: Date;
  madeForKids?: boolean;
}

function parseDuration(iso?: string | null): number {
  if (!iso) return 0;
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso);
  if (!m) return 0;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

export async function fetchVideoDetails(
  connectionId: string,
  videoIds: string[],
): Promise<VideoSnapshot[]> {
  if (!videoIds.length) return [];
  const auth = await getAuthedClient(connectionId);
  const youtube = google.youtube({ version: "v3", auth });
  const out: VideoSnapshot[] = [];

  for (let i = 0; i < videoIds.length; i += 50) {
    const batch = videoIds.slice(i, i + 50);
    const { data } = await youtube.videos.list({
      part: ["snippet", "statistics", "contentDetails", "status"],
      id: batch,
    });
    for (const v of data.items ?? []) {
      out.push({
        youtubeId: v.id!,
        title: v.snippet?.title ?? "Untitled",
        description: v.snippet?.description ?? undefined,
        thumbnailUrl:
          v.snippet?.thumbnails?.maxres?.url ??
          v.snippet?.thumbnails?.high?.url ??
          v.snippet?.thumbnails?.medium?.url ??
          undefined,
        publishedAt: v.snippet?.publishedAt ? new Date(v.snippet.publishedAt) : undefined,
        durationSeconds: parseDuration(v.contentDetails?.duration),
        tags: v.snippet?.tags ?? [],
        categoryId: v.snippet?.categoryId ?? undefined,
        viewCount: Number(v.statistics?.viewCount ?? 0),
        likeCount: Number(v.statistics?.likeCount ?? 0),
        commentCount: Number(v.statistics?.commentCount ?? 0),
        privacyStatus: v.status?.privacyStatus ?? undefined,
        uploadStatus: v.status?.uploadStatus ?? undefined,
        publishAt: v.status?.publishAt ? new Date(v.status.publishAt) : undefined,
        madeForKids: v.status?.madeForKids ?? undefined,
      });
    }
  }
  return out;
}

// ===========================================================================
// ANALYTICS API
// ===========================================================================

const ymd = (d: Date) => d.toISOString().slice(0, 10);

export interface AnalyticsRow {
  date: string;
  views?: number;
  estimatedMinutesWatched?: number;
  averageViewDuration?: number;
  averageViewPercentage?: number;
  subscribersGained?: number;
  subscribersLost?: number;
  likes?: number;
  comments?: number;
  impressions?: number;
  impressionsCtr?: number;
}

function mapAnalyticsRows(data: {
  columnHeaders?: Array<{ name?: string | null }> | null;
  rows?: unknown[][] | null;
}): AnalyticsRow[] {
  const headers = (data.columnHeaders ?? []).map((h) => h.name ?? "");
  return (data.rows ?? []).map((row) => {
    const rec: Record<string, unknown> = {};
    headers.forEach((h, i) => {
      if (h) rec[h] = row[i];
    });
    // YouTube Analytics returns the date dimension as "day".
    if (typeof rec.day === "string" && !rec.date) rec.date = rec.day;
    return rec as unknown as AnalyticsRow;
  });
}

export async function fetchChannelAnalytics(
  connectionId: string,
  channelYoutubeId: string,
  start: Date,
  end: Date,
): Promise<AnalyticsRow[] | null> {
  try {
    const auth = await getAuthedClient(connectionId);
    const analytics = google.youtubeAnalytics({ version: "v2", auth });
    const metricSets = [
      [
        "views",
        "estimatedMinutesWatched",
        "averageViewDuration",
        "averageViewPercentage",
        "subscribersGained",
        "subscribersLost",
        "likes",
        "comments",
      ],
      ["views", "estimatedMinutesWatched", "subscribersGained", "subscribersLost"],
      ["views"],
    ];
    let lastErr: unknown;
    const dayMs = 86_400_000;

    for (const metrics of metricSets) {
      try {
        const all: AnalyticsRow[] = [];
        let cursor = start.getTime();
        const endMs = end.getTime();
        // Keep each request <= 150 days so maxResults (200) never truncates rows.
        while (cursor <= endMs) {
          const chunkEndMs = Math.min(endMs, cursor + 149 * dayMs);
          const { data } = await analytics.reports.query({
            ids: `channel==${channelYoutubeId}`,
            startDate: ymd(new Date(cursor)),
            endDate: ymd(new Date(chunkEndMs)),
            metrics: metrics.join(","),
            dimensions: "day",
            sort: "day",
            maxResults: 200,
          });
          all.push(...mapAnalyticsRows(data));
          if (chunkEndMs >= endMs) break;
          cursor = chunkEndMs + dayMs;
        }
        return all;
      } catch (err) {
        lastErr = err;
        logger.warn({ err, metrics }, "Channel analytics query failed; trying fallback metrics");
      }
    }
    logger.warn({ err: lastErr }, "Channel analytics unavailable");
    return null;
  } catch (err) {
    logger.warn({ err }, "Channel analytics unavailable");
    return null;
  }
}

export async function fetchVideoAnalytics(
  connectionId: string,
  channelYoutubeId: string,
  videoIds: string[],
  start: Date,
  end: Date,
): Promise<AnalyticsRow[]> {
  if (!videoIds.length) return [];
  try {
    const auth = await getAuthedClient(connectionId);
    const analytics = google.youtubeAnalytics({ version: "v2", auth });
    const metricSets = [
      [
        "views",
        "estimatedMinutesWatched",
        "averageViewDuration",
        "averageViewPercentage",
        "subscribersGained",
        "subscribersLost",
        "likes",
        "comments",
        "impressions",
        "impressionsCtr",
      ],
      [
        "views",
        "estimatedMinutesWatched",
        "averageViewDuration",
        "averageViewPercentage",
        "subscribersGained",
        "subscribersLost",
        "likes",
        "comments",
      ],
      ["views"],
    ];
    let lastErr: unknown;
    for (const metrics of metricSets) {
      try {
        const { data } = await analytics.reports.query({
          ids: `channel==${channelYoutubeId}`,
          startDate: ymd(start),
          endDate: ymd(end),
          metrics: metrics.join(","),
          dimensions: "video,day",
          filters: `video==${videoIds.join(",")}`,
          maxResults: 200,
        });
        return mapAnalyticsRows(data);
      } catch (err) {
        lastErr = err;
        logger.warn({ err, metrics }, "Video analytics query failed; trying fallback metrics");
      }
    }
    logger.warn({ err: lastErr }, "Video analytics unavailable");
    return [];
  } catch (err) {
    logger.warn({ err }, "Video analytics unavailable");
    return [];
  }
}

/**
 * Per-video totals for the selected date range (dimensions=video, no day).
 * Used by the Analytics page so period views/CTR/retention always populate
 * even when daily video rows are large.
 */
export async function fetchVideoAggregateAnalytics(
  connectionId: string,
  channelYoutubeId: string,
  videoIds: string[],
  start: Date,
  end: Date,
): Promise<AnalyticsRow[]> {
  if (!videoIds.length) return [];
  try {
    const auth = await getAuthedClient(connectionId);
    const analytics = google.youtubeAnalytics({ version: "v2", auth });
    const metricSets = [
      [
        "views",
        "estimatedMinutesWatched",
        "averageViewDuration",
        "averageViewPercentage",
        "subscribersGained",
        "subscribersLost",
        "likes",
        "comments",
        "impressions",
        "impressionsCtr",
      ],
      [
        "views",
        "estimatedMinutesWatched",
        "averageViewDuration",
        "averageViewPercentage",
        "subscribersGained",
        "subscribersLost",
        "likes",
        "comments",
      ],
      ["views"],
    ];
    let lastErr: unknown;
    for (const metrics of metricSets) {
      try {
        const { data } = await analytics.reports.query({
          ids: `channel==${channelYoutubeId}`,
          startDate: ymd(start),
          endDate: ymd(end),
          metrics: metrics.join(","),
          dimensions: "video",
          filters: `video==${videoIds.join(",")}`,
          maxResults: 200,
        });
        return mapAnalyticsRows(data);
      } catch (err) {
        lastErr = err;
        logger.warn({ err, metrics }, "Video aggregate analytics query failed; trying fallback metrics");
      }
    }
    logger.warn({ err: lastErr }, "Video aggregate analytics unavailable");
    return [];
  } catch (err) {
    logger.warn({ err }, "Video aggregate analytics unavailable");
    return [];
  }
}

// ===========================================================================
// WRITE OPERATIONS (require user-approved optimization)
// ===========================================================================

export async function updateVideoMetadata(
  connectionId: string,
  videoYoutubeId: string,
  patch: {
    title?: string;
    description?: string;
    tags?: string[];
    categoryId?: string;
    defaultLanguage?: string;
  },
) {
  const auth = await getAuthedClient(connectionId);
  const youtube = google.youtube({ version: "v3", auth });

  // Update requires the full snippet, so fetch current values first.
  const { data } = await youtube.videos.list({ part: ["snippet"], id: [videoYoutubeId] });
  const current = data.items?.[0]?.snippet;
  if (!current) throw new Error("Video not found on YouTube");

  const snippet = {
    title: patch.title ?? current.title ?? "",
    description: patch.description ?? current.description ?? "",
    tags: patch.tags ?? current.tags ?? [],
    categoryId: patch.categoryId ?? current.categoryId ?? "22",
    defaultLanguage: patch.defaultLanguage ?? current.defaultLanguage ?? undefined,
  };

  const res = await youtube.videos.update({
    part: ["snippet"],
    requestBody: { id: videoYoutubeId, snippet },
  });
  return res.data;
}

export async function updateChannelMetadata(
  connectionId: string,
  channelYoutubeId: string,
  patch: { title?: string; description?: string; keywords?: string[]; country?: string },
) {
  const auth = await getAuthedClient(connectionId);
  const youtube = google.youtube({ version: "v3", auth });

  const { data } = await youtube.channels.list({
    part: ["brandingSettings"],
    id: [channelYoutubeId],
  });
  const branding = data.items?.[0]?.brandingSettings ?? {};

  const res = await youtube.channels.update({
    part: ["brandingSettings"],
    requestBody: {
      id: channelYoutubeId,
      brandingSettings: {
        channel: {
          ...(branding.channel ?? {}),
          title: patch.title ?? branding.channel?.title,
          description: patch.description ?? branding.channel?.description,
          keywords: patch.keywords
            ? patch.keywords.map((k) => (k.includes(" ") ? `"${k}"` : k)).join(" ")
            : branding.channel?.keywords,
          country: patch.country ?? branding.channel?.country,
        },
      },
    },
  });
  return res.data;
}

export async function updateVideoStatus(
  connectionId: string,
  videoYoutubeId: string,
  patch: {
    privacyStatus: "public" | "unlisted" | "private";
    publishAt?: Date | null;
    madeForKids?: boolean;
  },
) {
  const auth = await getAuthedClient(connectionId);
  const youtube = google.youtube({ version: "v3", auth });

  const { data } = await youtube.videos.list({ part: ["status"], id: [videoYoutubeId] });
  const current = data.items?.[0]?.status;
  if (!current) throw new Error("Video not found on YouTube");

  // Send only writable status fields (read-only fields such as uploadStatus and
  // madeForKids are rejected by videos.update on some API versions).
  const status: Record<string, unknown> = {
    privacyStatus: patch.privacyStatus,
    ...(current.license ? { license: current.license } : {}),
    ...(typeof current.embeddable === "boolean" ? { embeddable: current.embeddable } : {}),
    ...(typeof current.publicStatsViewable === "boolean"
      ? { publicStatsViewable: current.publicStatsViewable }
      : {}),
    ...(typeof current.selfDeclaredMadeForKids === "boolean"
      ? { selfDeclaredMadeForKids: current.selfDeclaredMadeForKids }
      : {}),
  };
  if (patch.madeForKids !== undefined) {
    status.selfDeclaredMadeForKids = patch.madeForKids;
  }
  if (patch.publishAt) {
    status.publishAt = patch.publishAt.toISOString();
  } else if (current.publishAt) {
    status.publishAt = null;
  }

  const res = await youtube.videos.update({
    part: ["status"],
    requestBody: { id: videoYoutubeId, status: status as never },
  });
  return res.data;
}

export async function deleteVideo(connectionId: string, videoYoutubeId: string) {
  const auth = await getAuthedClient(connectionId);
  const youtube = google.youtube({ version: "v3", auth });
  await youtube.videos.delete({ id: videoYoutubeId });
  return { ok: true };
}

export interface YouTubeComment {
  id: string;
  authorName: string;
  authorAvatarUrl?: string;
  text: string;
  likeCount: number;
  publishedAt?: string;
  canReply: boolean;
  replies: Array<{
    id: string;
    authorName: string;
    authorAvatarUrl?: string;
    text: string;
    likeCount: number;
    publishedAt?: string;
  }>;
}

export function describeYouTubeError(err: unknown) {
  const e = err as {
    errors?: Array<{ reason?: string; message?: string }>;
    response?: {
      status?: number;
      data?: {
        error?: {
          message?: string;
          status?: string;
          errors?: Array<{ reason?: string; message?: string }>;
        };
      };
    };
    code?: number;
    message?: string;
  };
  const apiErr = e.response?.data?.error;
  const reason = e.errors?.[0]?.reason ?? apiErr?.errors?.[0]?.reason ?? apiErr?.status;
  const message =
    apiErr?.message ?? e.errors?.[0]?.message ?? e.message ?? "YouTube request failed";
  const status = e.response?.status ?? e.code;
  return { reason, message, status };
}

export async function fetchVideoComments(
  connectionId: string,
  videoYoutubeId: string,
  options: { maxResults?: number; pageToken?: string; order?: "time" | "relevance" } = {},
): Promise<{
  comments: YouTubeComment[];
  nextPageToken?: string;
  disabled?: boolean;
  requiresReconnect?: boolean;
  error?: string;
}> {
  const connection = await prisma.youTubeConnection.findUnique({
    where: { id: connectionId },
    select: { scope: true, revoked: true },
  });
  if (!connection || connection.revoked) {
    return {
      comments: [],
      requiresReconnect: true,
      error: "Your YouTube connection is missing or revoked. Reconnect your channel in Connected Channels.",
    };
  }
  if (connection.scope && !connection.scope.includes("youtube.force-ssl")) {
    return {
      comments: [],
      requiresReconnect: true,
      error:
        "YouTube needs refreshed permissions to read comments. Click Reconnect in Connected Channels, then try again.",
    };
  }

  const auth = await getAuthedClient(connectionId);
  const youtube = google.youtube({ version: "v3", auth });
  try {
    const { data } = await youtube.commentThreads.list({
      part: ["snippet", "replies"],
      videoId: videoYoutubeId,
      maxResults: Math.min(100, Math.max(1, options.maxResults ?? 50)),
      pageToken: options.pageToken,
      order: options.order ?? "time",
      textFormat: "plainText",
    });

    const comments: YouTubeComment[] = (data.items ?? []).map((thread) => {
      const top = thread.snippet?.topLevelComment;
      const s = top?.snippet;
      return {
        id: top?.id ?? thread.id ?? "",
        authorName: s?.authorDisplayName ?? "Viewer",
        authorAvatarUrl: s?.authorProfileImageUrl ?? undefined,
        text: s?.textDisplay ?? s?.textOriginal ?? "",
        likeCount: Number(s?.likeCount ?? 0),
        publishedAt: s?.publishedAt ?? undefined,
        canReply: Boolean(thread.snippet?.canReply),
        replies: (thread.replies?.comments ?? []).map((reply) => ({
          id: reply.id ?? "",
          authorName: reply.snippet?.authorDisplayName ?? "Creator",
          authorAvatarUrl: reply.snippet?.authorProfileImageUrl ?? undefined,
          text: reply.snippet?.textDisplay ?? reply.snippet?.textOriginal ?? "",
          likeCount: Number(reply.snippet?.likeCount ?? 0),
          publishedAt: reply.snippet?.publishedAt ?? undefined,
        })),
      };
    });

    return { comments, nextPageToken: data.nextPageToken ?? undefined };
  } catch (err) {
    const info = describeYouTubeError(err);
    const reason = info.reason ?? "";
    if (reason === "commentsDisabled" || reason === "forbidden") {
      return { comments: [], disabled: true };
    }
    if (
      reason === "insufficientPermissions" ||
      reason === "unauthorized" ||
      reason === "authError" ||
      info.status === 401 ||
      (info.status === 403 && reason !== "quotaExceeded" && reason !== "dailyLimitExceeded" && reason !== "rateLimitExceeded")
    ) {
      return {
        comments: [],
        requiresReconnect: true,
        error:
          "YouTube needs refreshed permissions to read comments. Reconnect your channel in Connected Channels, then try again.",
      };
    }
    if (reason === "quotaExceeded" || reason === "dailyLimitExceeded" || reason === "rateLimitExceeded" || info.status === 429) {
      return {
        comments: [],
        error: "YouTube API quota reached for now. Please try again later.",
      };
    }
    throw new Error(info.message);
  }
}

export async function replyToComment(
  connectionId: string,
  parentCommentId: string,
  text: string,
) {
  const auth = await getAuthedClient(connectionId);
  const youtube = google.youtube({ version: "v3", auth });
  const res = await youtube.comments.insert({
    part: ["snippet"],
    requestBody: {
      snippet: {
        parentId: parentCommentId,
        textOriginal: text,
      },
    },
  });
  return res.data;
}

export async function setVideoThumbnail(
  connectionId: string,
  videoYoutubeId: string,
  image: Buffer,
  mimeType: string,
) {
  const auth = await getAuthedClient(connectionId);
  const youtube = google.youtube({ version: "v3", auth });
  const { Readable } = await import("node:stream");
  const res = await youtube.thumbnails.set({
    videoId: videoYoutubeId,
    media: { mimeType, body: Readable.from(image) },
  });
  return res.data;
}

/** Public Data API lookup (no user auth) for competitors. */
export async function fetchPublicChannel(
  input: { handle?: string; id?: string; username?: string },
): Promise<ChannelSnapshot | null> {
  if (!env.YOUTUBE_API_KEY) throw new Error("YOUTUBE_API_KEY is not configured");
  const youtube = google.youtube({ version: "v3", auth: env.YOUTUBE_API_KEY as any });

  const params: Record<string, unknown> = {
    part: ["snippet", "statistics", "contentDetails", "brandingSettings"],
    maxResults: 1,
  };
  if (input.id) params.id = [input.id];
  else if (input.handle) params.forHandle = input.handle;
  else if (input.username) params.forUsername = input.username;
  else return null;

  const { data } = await youtube.channels.list(params as any);
  const c = data.items?.[0];
  if (!c) return null;

  return {
    youtubeId: c.id!,
    title: c.snippet?.title ?? "Untitled",
    handle: c.snippet?.customUrl ?? undefined,
    description: c.snippet?.description ?? undefined,
    avatarUrl: c.snippet?.thumbnails?.high?.url ?? undefined,
    subscriberCount: Number(c.statistics?.subscriberCount ?? 0),
    viewCount: Number(c.statistics?.viewCount ?? 0),
    videoCount: Number(c.statistics?.videoCount ?? 0),
    keywords: (c.brandingSettings as any)?.channel?.keywords ?? undefined,
    country: c.snippet?.country ?? undefined,
    uploadsPlaylistId: c.contentDetails?.relatedPlaylists?.uploads ?? undefined,
  };
}

export interface TrendingVideo {
  youtubeId: string;
  title: string;
  tags: string[];
  views: number;
  channelTitle?: string;
  publishedAt?: string;
  thumbnailUrl?: string;
}

/**
 * Finds recent popular YouTube videos for a topic query. Uses the OAuth
 * connection when available (no API key required), falling back to
 * YOUTUBE_API_KEY.
 */
export async function fetchTrendingVideosForQuery(
  query: string,
  opts: {
    connectionId?: string;
    regionCode?: string;
    publishedAfter?: Date;
    maxResults?: number;
  } = {},
): Promise<TrendingVideo[]> {
  const authClient: OAuth2Client | string | null = opts.connectionId
    ? await getAuthedClient(opts.connectionId)
    : env.YOUTUBE_API_KEY
      ? env.YOUTUBE_API_KEY
      : null;
  if (!authClient) return [];

  const youtube = google.youtube({ version: "v3", auth: authClient as never });
  const publishedAfter = opts.publishedAfter ?? new Date(Date.now() - 45 * 86_400_000);
  const { data } = await youtube.search.list({
    part: ["snippet"],
    q: query,
    type: ["video"],
    maxResults: Math.min(25, Math.max(1, opts.maxResults ?? 15)),
    order: "viewCount",
    publishedAfter: publishedAfter.toISOString(),
    ...(opts.regionCode ? { regionCode: opts.regionCode } : {}),
  } as never);

  const ids = (data.items ?? [])
    .map((item) => item.id?.videoId)
    .filter((id): id is string => Boolean(id));
  if (!ids.length) return [];

  const { data: videoData } = await youtube.videos.list({
    part: ["snippet", "statistics"],
    id: ids.slice(0, 50),
  });

  return (videoData.items ?? []).map((v) => ({
    youtubeId: v.id ?? "",
    title: v.snippet?.title ?? "",
    tags: v.snippet?.tags ?? [],
    views: Number(v.statistics?.viewCount ?? 0),
    channelTitle: v.snippet?.channelTitle ?? undefined,
    publishedAt: v.snippet?.publishedAt ?? undefined,
    thumbnailUrl:
      v.snippet?.thumbnails?.medium?.url ?? v.snippet?.thumbnails?.default?.url ?? undefined,
  }));
}

export async function fetchPublicRecentVideos(
  uploadsPlaylistId: string,
  limit = 20,
): Promise<Array<{ youtubeId: string; title: string; publishedAt?: string; thumbnailUrl?: string }>> {
  if (!env.YOUTUBE_API_KEY) throw new Error("YOUTUBE_API_KEY is not configured");
  const youtube = google.youtube({ version: "v3", auth: env.YOUTUBE_API_KEY as any });
  const { data } = await youtube.playlistItems.list({
    part: ["snippet"],
    playlistId: uploadsPlaylistId,
    maxResults: limit,
  });
  return (data.items ?? []).map((i) => ({
    youtubeId: i.snippet?.resourceId?.videoId ?? "",
    title: i.snippet?.title ?? "",
    publishedAt: i.snippet?.publishedAt ?? undefined,
    thumbnailUrl: i.snippet?.thumbnails?.high?.url ?? undefined,
  }));
}
