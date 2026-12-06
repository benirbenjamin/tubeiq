import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { asyncHandler, HttpError } from "../middleware/error.js";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";

const router = Router();

router.get(
  "/ideas",
  requireAuth,
  asyncHandler(async (req, res) => {
    const ideas = await prisma.contentIdea.findMany({
      where: { userId: req.user!.id, ...(req.query.status ? { status: String(req.query.status) } : {}) },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    res.json({ ideas });
  }),
);

router.patch(
  "/ideas/:id",
  requireAuth,
  validate(z.object({ status: z.enum(["idea", "planned", "used", "dismissed"]) })),
  asyncHandler(async (req, res) => {
    const idea = await prisma.contentIdea.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (!idea) throw new HttpError(404, "Idea not found");
    const updated = await prisma.contentIdea.update({
      where: { id: idea.id },
      data: { status: req.body.status },
    });
    res.json({ idea: updated });
  }),
);

router.delete(
  "/ideas/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    const idea = await prisma.contentIdea.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (!idea) throw new HttpError(404, "Idea not found");
    await prisma.contentIdea.delete({ where: { id: idea.id } });
    res.json({ ok: true });
  }),
);

router.get(
  "/calendars",
  requireAuth,
  asyncHandler(async (req, res) => {
    const calendars = await prisma.contentCalendar.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: "desc" },
      take: 24,
    });
    res.json({ calendars });
  }),
);

export default router;
