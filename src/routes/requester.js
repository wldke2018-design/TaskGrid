import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { requireAuth } from "../lib/security.js";

const router = Router();

router.get("/batches", requireAuth, async (req, res, next) => {
  try {
    const batches = await prisma.task.findMany({
      where: { requesterId: req.user.id },
      orderBy: { createdAt: "desc" }
    });
    res.json({ batches });
  } catch (err) {
    next(err);
  }
});

router.get("/telemetry", requireAuth, async (req, res, next) => {
  try {
    const [totalTasks, totalSubmissions, batches] = await Promise.all([
      prisma.task.count({ where: { requesterId: req.user.id } }),
      prisma.submission.count({ where: { task: { requesterId: req.user.id } } }),
      prisma.task.findMany({ where: { requesterId: req.user.id } })
    ]);
    const mySlotsTotal = batches.reduce((acc, b) => acc + b.totalSlots, 0);
    const mySlotsRemaining = batches.reduce((acc, b) => acc + b.remainingSlots, 0);
    res.json({
      totalTasks,
      totalSubmissions,
      myBatchesCount: batches.length,
      mySlotsCompleted: mySlotsTotal - mySlotsRemaining,
      mySlotsTotal
    });
  } catch (err) {
    next(err);
  }
});

router.post("/batches", requireAuth, async (req, res, next) => {
  try {
    if (!["REQUESTER", "ADMIN"].includes(req.user.role)) {
      return res.status(403).json({ error: "Requester or Admin role required" });
    }
    const data = z.object({
      category: z.string().min(2),
      title: z.string().min(4).max(120),
      rubric: z.string().min(10),
      difficulty: z.enum(["EASY", "MEDIUM", "EXPERT"]),
      payUsd: z.number().positive(),
      estMinutes: z.number().int().min(1).max(60),
      totalSlots: z.number().int().min(1).max(5000),
      artifactJson: z.record(z.any()).refine((obj) => Object.keys(obj).length > 0, {
        message: "A concrete artifactJson payload is required (no artifact = no task)."
      })
    }).parse(req.body);

    const task = await prisma.task.create({
      data: {
        ...data,
        remainingSlots: data.totalSlots,
        requesterId: req.user.id
      }
    });

    const platformFeeUsd = Number((data.payUsd * data.totalSlots * 0.12).toFixed(2));
    res.status(201).json({ task, platformFeeUsd });
  } catch (err) {
    next(err);
  }
});

router.patch("/batches/:id/toggle", requireAuth, async (req, res, next) => {
  try {
    const existing = await prisma.task.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "Batch not found" });
    if (req.user.role !== "ADMIN" && existing.requesterId !== req.user.id) {
      return res.status(403).json({ error: "You can only modify your own batches" });
    }
    const updated = await prisma.task.update({
      where: { id: existing.id },
      data: { isPaused: !existing.isPaused }
    });
    res.json({ task: updated });
  } catch (err) {
    next(err);
  }
});

export default router;
