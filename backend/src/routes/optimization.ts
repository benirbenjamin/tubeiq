import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { updateVideoMetadata, updateChannelMetadata } from "../services/youtube.js";
import { asyncHandler, HttpError } from "../middleware/error.js";
import { requireAuth, requireVerified } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { audit } from "../services/audit.js";

const router = Router();

/** Parses either comma/newline-separated keywords or YouTube's quoted format. */
function parseKeywordList(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const quoted = [...trimmed.matchAll(/"([^"]+)"/g)].map((m) => m[1].trim()).filter(Boolean);
  const base =
    quoted.length >= 2
      ? quoted
      : trimmed
          .split(/[,\n;]+/)
          .map((s) => s.replace(/^["']|["']$/g, "").trim());
  const unique = Array.from(new Set(base.filter(Boolean)));
  const out: string[] = [];
  let length = 0;
  for (const keyword of unique) {
    const token = keyword.includes(" ") ? `"${keyword}"` : keyword;
    // YouTube channel keywords are limited to 500 characters total.
    if (length + token.length + 1 > 480) break;
    out.push(keyword);
    length += token.length + 1;
  }
  return out;
}

async function channelConnection(userId: string, channelId: string) {
  const conn = await prisma.youTubeConnection.findFirst({
    where: { userId, channels: { some: { id: channelId } }, revoked: false },
  });
  if (!conn) throw new HttpError(422, "No active YouTube connection for this channel");
  return conn;
}

router.get(
  "/",
  requireAuth,
  asyncHandler(async (req, res) => {
    const status = req.query.status ? String(req.query.status) : "pending";
    const recommendations = await prisma.aIRecommendation.findMany({
      where: { userId: req.user!.id, ...(status !== "all" ? { status } : {}) },
      orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
      take: 200,
      include: {
        video: { select: { id: true, title: true, youtubeId: true, thumbnailUrl: true } },
        channel: { select: { id: true, title: true } },
      },
    });
    res.json({ recommendations });
  }),
);

router.post(
  "/:id/dismiss",
  requireAuth,
  asyncHandler(async (req, res) => {
    const rec = await prisma.aIRecommendation.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (!rec) throw new HttpError(404, "Recommendation not found");
    await prisma.aIRecommendation.update({ where: { id: rec.id }, data: { status: "dismissed" } });
    res.json({ ok: true });
  }),
);

/**
 * One-click optimization. Requires explicit approval and the user to be verified.
 * Executes the YouTube API call, verifies, and records history for rollback.
 */
router.post(
  "/:id/apply",
  requireAuth,
  requireVerified,
  validate(
    z.object({
      approved: z.literal(true),
      overrideValue: z.string().optional(),
      tags: z.array(z.string()).optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const rec = await prisma.aIRecommendation.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
      include: { video: { include: { channel: true } }, channel: true },
    });
    if (!rec) throw new HttpError(404, "Recommendation not found");
    if (rec.status === "applied") throw new HttpError(409, "Already applied");

    const value = req.body.overrideValue ?? rec.suggestedValue;
    if (!value) throw new HttpError(422, "No suggested value to apply");

    const video = rec.video;
    const channel = rec.channel ?? video?.channel;

    let operation: string;
    let before: unknown;
    let after: unknown;
    let execute: (() => Promise<unknown>) | null = null;
    let channelTitleValue: string | null = null;
    let channelDescriptionValue: string | null = null;
    let channelKeywordList: string[] | null = null;

    switch (rec.type) {
      case "title": {
        if (video) {
          operation = "update_title";
          before = { title: video.title };
          after = { title: value };
          execute = () =>
            updateVideoMetadata(video.channel.connectionId, video.youtubeId, { title: value });
        } else if (channel) {
          const conn = await channelConnection(req.user!.id, channel.id);
          const title = value.slice(0, 100);
          channelTitleValue = title;
          operation = "update_channel_title";
          before = { title: channel.title };
          after = { title };
          execute = () => updateChannelMetadata(conn.id, channel.youtubeId, { title });
        } else {
          throw new HttpError(422, "This recommendation is not tied to a video or channel");
        }
        break;
      }
      case "description": {
        if (video) {
          operation = "update_description";
          before = { description: video.description };
          after = { description: value };
          execute = () =>
            updateVideoMetadata(video.channel.connectionId, video.youtubeId, { description: value });
        } else if (channel) {
          const conn = await channelConnection(req.user!.id, channel.id);
          const description = value.slice(0, 1000);
          channelDescriptionValue = description;
          operation = "update_channel_description";
          before = { description: channel.description };
          after = { description };
          execute = () => updateChannelMetadata(conn.id, channel.youtubeId, { description });
        } else {
          throw new HttpError(422, "This recommendation is not tied to a video or channel");
        }
        break;
      }
      case "keywords": {
        if (video) {
          const tags =
            req.body.tags ??
            value
              .split(",")
              .map((t: string) => t.trim())
              .filter(Boolean)
              .slice(0, 15);
          operation = "update_keywords";
          before = { tags: video.tags };
          after = { tags };
          execute = () => updateVideoMetadata(video.channel.connectionId, video.youtubeId, { tags });
        } else if (channel) {
          const conn = await channelConnection(req.user!.id, channel.id);
          const keywords = parseKeywordList(value);
          if (!keywords.length) throw new HttpError(422, "No valid keywords found in the suggestion");
          channelKeywordList = keywords;
          operation = "update_channel_keywords";
          before = { keywords: channel.keywords ? parseKeywordList(channel.keywords) : [] };
          after = { keywords };
          execute = () => updateChannelMetadata(conn.id, channel.youtubeId, { keywords });
        } else {
          throw new HttpError(422, "This recommendation is not tied to a video or channel");
        }
        break;
      }
      case "channel_description": {
        if (!channel) throw new HttpError(422, "This recommendation is not tied to a channel");
        const conn = await channelConnection(req.user!.id, channel.id);
        const description = value.slice(0, 1000);
        channelDescriptionValue = description;
        operation = "update_channel_description";
        before = { description: channel.description };
        after = { description };
        execute = () => updateChannelMetadata(conn.id, channel.youtubeId, { description });
        break;
      }
      case "thumbnail":
        throw new HttpError(
          422,
          "Use the Thumbnail Studio to generate and apply a thumbnail image with approval.",
        );
      default:
        throw new HttpError(
          422,
          `Automated apply is not supported for type "${rec.type}". You can dismiss it or apply it manually in YouTube Studio.`,
        );
    }

    if (!execute) throw new HttpError(422, "This operation cannot be applied automatically.");

    const history = await prisma.optimizationHistory.create({
      data: {
        userId: req.user!.id,
        videoId: video?.id ?? null,
        recommendationId: rec.id,
        operation,
        beforeValue: before as object,
        afterValue: after as object,
        status: "pending",
      },
    });

    try {
      const response = await execute();

      await prisma.optimizationHistory.update({
        where: { id: history.id },
        data: { status: "success", youtubeResponse: response as object },
      });
      await prisma.aIRecommendation.update({ where: { id: rec.id }, data: { status: "applied" } });
      if (video) {
        await prisma.youTubeVideo.update({
          where: { id: video.id },
          data: {
            optimizationStatus: "optimized",
            ...(rec.type === "title" ? { title: value } : {}),
            ...(rec.type === "description" ? { description: value } : {}),
            ...(rec.type === "keywords" && req.body.tags ? { tags: req.body.tags } : {}),
          },
        });
      } else if (channel) {
        const data: { title?: string; description?: string; keywords?: string } = {};
        if (channelTitleValue) data.title = channelTitleValue;
        if (channelDescriptionValue) data.description = channelDescriptionValue;
        if (channelKeywordList) data.keywords = channelKeywordList.join(", ");
        if (Object.keys(data).length) {
          await prisma.youTubeChannel.update({ where: { id: channel.id }, data });
        }
      }

      await audit("optimization.applied", {
        userId: req.user!.id,
        metadata: { recommendationId: rec.id, operation },
        ipAddress: req.ip,
      });

      res.json({ ok: true, historyId: history.id });
    } catch (err) {
      const message = err instanceof Error ? err.message : "YouTube update failed";
      await prisma.optimizationHistory.update({
        where: { id: history.id },
        data: { status: "failed", error: message },
      });
      await prisma.aIRecommendation.update({ where: { id: rec.id }, data: { status: "failed" } });
      throw new HttpError(502, `YouTube rejected the change: ${message}`);
    }
  }),
);

router.get(
  "/history",
  requireAuth,
  asyncHandler(async (req, res) => {
    const history = await prisma.optimizationHistory.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: "desc" },
      take: 200,
      include: {
        video: { select: { id: true, title: true, youtubeId: true } },
      },
    });
    res.json({ history });
  }),
);

/** Roll back title/description changes where YouTube supports it. */
router.post(
  "/history/:id/rollback",
  requireAuth,
  requireVerified,
  validate(z.object({ approved: z.literal(true) })),
  asyncHandler(async (req, res) => {
    const entry = await prisma.optimizationHistory.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
      include: {
        video: { include: { channel: true } },
        recommendation: { select: { channelId: true } },
      },
    });
    if (!entry) throw new HttpError(404, "History entry not found");
    if (entry.status !== "success") throw new HttpError(422, "Only successful operations can be rolled back");

    const before = entry.beforeValue as {
      title?: string;
      description?: string;
      tags?: string[];
      keywords?: string[];
    };

    if (entry.video) {
      const conn = entry.video.channel.connectionId;
      if (entry.operation === "update_title" && before.title) {
        await updateVideoMetadata(conn, entry.video.youtubeId, { title: before.title });
        await prisma.youTubeVideo.update({ where: { id: entry.video.id }, data: { title: before.title } });
      } else if (entry.operation === "update_description") {
        await updateVideoMetadata(conn, entry.video.youtubeId, { description: before.description ?? "" });
        await prisma.youTubeVideo.update({
          where: { id: entry.video.id },
          data: { description: before.description ?? "" },
        });
      } else if (entry.operation === "update_keywords" && before.tags) {
        await updateVideoMetadata(conn, entry.video.youtubeId, { tags: before.tags });
        await prisma.youTubeVideo.update({ where: { id: entry.video.id }, data: { tags: before.tags } });
      } else {
        throw new HttpError(422, "This operation cannot be rolled back automatically.");
      }
    } else if (entry.recommendation?.channelId) {
      const channel = await prisma.youTubeChannel.findFirst({
        where: { id: entry.recommendation.channelId, userId: req.user!.id },
      });
      if (!channel) throw new HttpError(404, "Channel not found");
      const conn = await channelConnection(req.user!.id, channel.id);
      if (entry.operation === "update_channel_title" && before.title) {
        await updateChannelMetadata(conn.id, channel.youtubeId, { title: before.title });
        await prisma.youTubeChannel.update({ where: { id: channel.id }, data: { title: before.title } });
      } else if (entry.operation === "update_channel_description") {
        await updateChannelMetadata(conn.id, channel.youtubeId, { description: before.description ?? "" });
        await prisma.youTubeChannel.update({
          where: { id: channel.id },
          data: { description: before.description ?? "" },
        });
      } else if (entry.operation === "update_channel_keywords" && before.keywords) {
        await updateChannelMetadata(conn.id, channel.youtubeId, { keywords: before.keywords });
        await prisma.youTubeChannel.update({
          where: { id: channel.id },
          data: { keywords: before.keywords.join(", ") },
        });
      } else {
        throw new HttpError(422, "This operation cannot be rolled back automatically.");
      }
    } else {
      throw new HttpError(422, "Rollback requires a linked video or channel");
    }

    await prisma.optimizationHistory.update({
      where: { id: entry.id },
      data: { status: "rolled_back", rolledBackAt: new Date() },
    });
    await audit("optimization.rolled_back", { userId: req.user!.id, metadata: { historyId: entry.id } });
    res.json({ ok: true });
  }),
);

export default router;
