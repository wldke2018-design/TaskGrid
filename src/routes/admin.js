import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireAdmin } from "../lib/security.js";

const router = Router();

router.use(requireAuth, requireAdmin);

router.get("/overview", async (_req, res, next) => {
  try {
    const [usersCount, tasksCount, pendingQaCount, disputedCount, payoutAgg, auditLogs] = await Promise.all([
      prisma.user.count(),
      prisma.task.count(),
      prisma.submission.count({ where: { status: "PENDING_QA" } }),
      prisma.transaction.count({ where: { status: "DISPUTED" } }),
      prisma.transaction.aggregate({
        where: { type: "WITHDRAWAL", status: "COMPLETED" },
        _sum: { netUsd: true }
      }),
      prisma.auditLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 25,
        include: { user: { select: { name: true, email: true } } }
      })
    ]);

    res.json({
      stats: {
        usersCount,
        tasksCount,
        pendingQaCount,
        disputedCount,
        totalPayoutsUsd: Number((payoutAgg._sum.netUsd || 0).toFixed(2))
      },
      auditLogs
    });
  } catch (err) {
    next(err);
  }
});

router.get("/submissions", async (_req, res, next) => {
  try {
    const submissions = await prisma.submission.findMany({
      where: { status: { in: ["PENDING_QA", "DISPUTED"] } },
      orderBy: { createdAt: "asc" },
      take: 50,
      include: {
        user: { select: { id: true, name: true, email: true } },
        task: { select: { id: true, title: true, category: true } }
      }
    });
    res.json({ submissions });
  } catch (err) {
    next(err);
  }
});

router.post("/submissions/:id/review", async (req, res, next) => {
  try {
    const { decision } = z.object({
      decision: z.enum(["APPROVED", "REJECTED"])
    }).parse(req.body);

    const updated = await prisma.$transaction(async (tx) => {
      const sub = await tx.submission.findUnique({ where: { id: req.params.id } });
      if (!sub || sub.status !== "PENDING_QA") {
        throw Object.assign(new Error("Submission not found or already reviewed"), { status: 400 });
      }

      const reviewed = await tx.submission.update({
        where: { id: sub.id },
        data: { status: decision, reviewedAt: new Date() }
      });

      if (decision === "APPROVED") {
        await tx.user.update({
          where: { id: sub.userId },
          data: {
            pendingQaBalance: { decrement: sub.payoutUsd },
            approvedBalance: { increment: sub.payoutUsd }
          }
        });
      } else {
        await tx.user.update({
          where: { id: sub.userId },
          data: { pendingQaBalance: { decrement: sub.payoutUsd } }
        });
      }

      const ref = `TSK-${sub.id.slice(-8).toUpperCase()}`;
      await tx.transaction.updateMany({
        where: { reference: ref },
        data: { status: decision === "APPROVED" ? "COMPLETED" : "FAILED" }
      });

      await tx.auditLog.create({
        data: {
          userId: req.user.id,
          action: `QA_${decision}`,
          details: `Submission ${sub.id} (${ref}) $${sub.payoutUsd}`
        }
      });

      return reviewed;
    });

    res.json({ submission: updated });
  } catch (err) {
    next(err);
  }
});

router.get("/users", async (_req, res, next) => {
  try {
    const users = await prisma.user.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true, name: true, email: true, role: true,
        rankTier: true, xp: true, accuracyPct: true,
        approvedBalance: true, pendingQaBalance: true, createdAt: true
      }
    });
    res.json({ users });
  } catch (err) {
    next(err);
  }
});

router.patch("/users/:id/role", async (req, res, next) => {
  try {
    if (req.params.id === req.user.id) {
      return res.status(400).json({ error: "Cannot change your own role" });
    }
    const { role } = z.object({ role: z.enum(["WORKER", "REQUESTER", "ADMIN"]) }).parse(req.body);
    const user = await prisma.user.update({
      where: { id: req.params.id },
      data: { role },
      select: { id: true, name: true, email: true, role: true }
    });
    await prisma.auditLog.create({
      data: {
        userId: req.user.id,
        action: "ROLE_UPDATED",
        details: `Set ${user.email} role to ${role}`
      }
    });
    res.json({ user });
  } catch (err) {
    next(err);
  }
});

router.get("/tasks", async (req, res, next) => {
  try {
    const search = String(req.query.search || "").trim();
    const tasks = await prisma.task.findMany({
      where: search ? { title: { contains: search, mode: "insensitive" } } : {},
      orderBy: { createdAt: "desc" },
      take: 40,
      select: {
        id: true, category: true, title: true, difficulty: true,
        payUsd: true, remainingSlots: true, totalSlots: true, isPaused: true
      }
    });
    res.json({ tasks });
  } catch (err) {
    next(err);
  }
});

router.patch("/tasks/:id/toggle", async (req, res, next) => {
  try {
    const existing = await prisma.task.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "Task not found" });
    const task = await prisma.task.update({
      where: { id: existing.id },
      data: { isPaused: !existing.isPaused }
    });
    res.json({ task });
  } catch (err) {
    next(err);
  }
});

router.delete("/tasks/:id", async (req, res, next) => {
  try {
    await prisma.task.delete({ where: { id: req.params.id } });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
