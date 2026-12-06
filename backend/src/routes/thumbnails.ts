import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { ai, generateThumbnailImage } from "../services/openai.js";
import { setVideoThumbnail } from "../services/youtube.js";
import { enqueue } from "../workers/queues.js";
import { asyncHandler, HttpError } from "../middleware/error.js";
import { requireAuth, requireVerified } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { aiLimiter } from "../middleware/rateLimit.js";

const router = Router();

async function ownedVideo(userId: string, videoId: string) {
  const video = await prisma.youTubeVideo.findFirst({
    where: { id: videoId, channel: { userId } },
    include: { channel: true },
  });
  if (!video) throw new HttpError(404, "Video not found");
  return video;
}

/**
 * Never ship multi-megabyte base64 data URLs inside JSON. When an image is
 * stored as a data URL, expose a lightweight streaming URL instead.
 */
function publicGeneration<T extends { id: string; imageUrl?: string | null }>(gen: T) {
  if (gen && typeof gen.imageUrl === "string" && gen.imageUrl.startsWith("data:")) {
    return { ...gen, imageUrl: `/api/thumbnails/${gen.id}/image` };
  }
  return gen;
}

router.get(
  "/",
  requireAuth,
  asyncHandler(async (req, res) => {
    const generations = await prisma.thumbnailGeneration.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: "desc" },
      take: 60,
    });
    res.json({ generations: generations.map(publicGeneration) });
  }),
);

/** Streams the stored thumbnail bytes. Auth required (cookie sent same-origin). */
router.get(
  "/:id/image",
  requireAuth,
  asyncHandler(async (req, res) => {
    const gen = await prisma.thumbnailGeneration.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (!gen || !gen.imageUrl) throw new HttpError(404, "Image not found");

    const match = /^data:(image\/[a-z+.-]+);base64,([\s\S]+)$/i.exec(gen.imageUrl);
    if (!match) {
      // External URL — redirect to it.
      return res.redirect(gen.imageUrl);
    }
    const [, mimeType, b64] = match;
    res.setHeader("Content-Type", mimeType);
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.send(Buffer.from(b64, "base64"));
  }),
);

router.get(
  "/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    const gen = await prisma.thumbnailGeneration.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (!gen) throw new HttpError(404, "Generation not found");
    res.json({ generation: publicGeneration(gen) });
  }),
);

/**
 * Generates a concept (if no prompt given) and then a real image via OpenAI.
 * Returns immediately; poll GET /:id for the finished image. Falls back to
 * inline generation when the queue is unavailable (e.g. on Vercel).
 */
router.post(
  "/generate",
  requireAuth,
  requireVerified,
  aiLimiter,
  validate(
    z.object({
      videoId: z.string().optional(),
      prompt: z.string().min(3).optional(),
      style: z.string().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const { videoId, style } = req.body;
    let prompt = req.body.prompt as string | undefined;
    let concept: object | null = null;
    let channelId: string | null = null;

    if (videoId) {
      const video = await ownedVideo(req.user!.id, videoId);
      channelId = video.channelId;
      if (!prompt) {
        const generated = await ai.generateThumbnailConcept(req.user!.id, {
          title: video.title,
          description: video.description,
          niche: video.channel.title,
          style,
        });
        prompt = generated.imagePrompt;
        concept = generated;
      }
    }
    if (!prompt) throw new HttpError(422, "Provide a prompt or a videoId");

    const generation = await prisma.thumbnailGeneration.create({
      data: {
        userId: req.user!.id,
        channelId,
        videoId: videoId ?? null,
        prompt,
        concept: concept ?? undefined,
        model: process.env.OPENAI_IMAGE_MODEL ?? "unconfigured",
        status: "pending",
      },
    });

    const { enqueued } = await enqueue({
      queue: "thumbnail-gen",
      name: "generate-thumbnail",
      data: { generationId: generation.id, userId: req.user!.id, prompt },
    });

    if (!enqueued) {
      try {
        const image = await generateThumbnailImage(req.user!.id, prompt);
        const dataUrl = `data:${image.mimeType};base64,${image.base64}`;
        const updated = await prisma.thumbnailGeneration.update({
          where: { id: generation.id },
          data: { status: "completed", imageUrl: dataUrl },
        });
        return res.status(201).json({
          generation: publicGeneration(updated),
          concept,
        });
      } catch (err) {
        await prisma.thumbnailGeneration.update({
          where: { id: generation.id },
          data: { status: "failed", error: err instanceof Error ? err.message : "failed" },
        });
        throw err;
      }
    }

    res.status(201).json({ generation: publicGeneration(generation), concept, background: true });
  }),
);

/** Save an uploaded/edited image (base64 data URL) as a generation. */
router.post(
  "/upload",
  requireAuth,
  requireVerified,
  validate(
    z.object({
      imageDataUrl: z.string().startsWith("data:image/"),
      videoId: z.string().optional(),
      prompt: z.string().default("uploaded"),
    }),
  ),
  asyncHandler(async (req, res) => {
    const generation = await prisma.thumbnailGeneration.create({
      data: {
        userId: req.user!.id,
        videoId: req.body.videoId ?? null,
        prompt: req.body.prompt,
        imageUrl: req.body.imageDataUrl,
        model: "upload",
        status: "completed",
        createdByAI: false,
      },
    });
    res.status(201).json({ generation: publicGeneration(generation) });
  }),
);

/** Apply an approved thumbnail to YouTube. Requires explicit `approved: true`. */
router.post(
  "/:id/apply",
  requireAuth,
  requireVerified,
  validate(z.object({ videoId: z.string().min(1), approved: z.literal(true) })),
  asyncHandler(async (req, res) => {
    const gen = await prisma.thumbnailGeneration.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (!gen || !gen.imageUrl) throw new HttpError(404, "Thumbnail not ready");

    const video = await ownedVideo(req.user!.id, req.body.videoId);

    const base64 = gen.imageUrl.split(",")[1];
    if (!base64) throw new HttpError(422, "Invalid thumbnail data");
    const mimeMatch = /^data:(image\/[a-z+.-]+);base64,/.exec(gen.imageUrl);
    const mimeType = mimeMatch?.[1] ?? "image/png";
    const buffer = Buffer.from(base64, "base64");

    const history = await prisma.optimizationHistory.create({
      data: {
        userId: req.user!.id,
        videoId: video.id,
        operation: "update_thumbnail",
        beforeValue: { thumbnailUrl: video.thumbnailUrl },
        afterValue: { thumbnailGenerationId: gen.id },
        status: "pending",
      },
    });

    try {
      await setVideoThumbnail(video.channel.connectionId, video.youtubeId, buffer, mimeType);
      await prisma.optimizationHistory.update({
        where: { id: history.id },
        data: { status: "success", youtubeResponse: { ok: true } },
      });
      await prisma.youTubeVideo.update({
        where: { id: video.id },
        data: { thumbnailUrl: gen.imageUrl, optimizationStatus: "optimized" },
      });
      res.json({ ok: true, historyId: history.id });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Upload failed";
      await prisma.optimizationHistory.update({
        where: { id: history.id },
        data: { status: "failed", error: message },
      });
      throw new HttpError(502, `YouTube rejected the thumbnail: ${message}`);
    }
  }),
);

export default router;
