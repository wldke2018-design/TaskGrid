import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { requireAuth, seededShuffle } from "../lib/security.js";
import { gradeSubmission } from "../lib/autoChecker.js";

const router = Router();

// Personalized per-user task feed
router.get("/", requireAuth, async (req, res, next) => {
  try {
    const { category, difficulty, search, seed = "default" } = req.query;
    const where = {
      isPaused: false,
      remainingSlots: { gt: 0 },
      ...(category && category !== "ALL" ? { category: String(category) } : {}),
      ...(difficulty && difficulty !== "ALL" ? { difficulty: String(difficulty) } : {}),
      ...(search ? { title: { contains: String(search), mode: "insensitive" } } : {})
    };

    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    const rawTasks = await prisma.task.findMany({
      where,
      select: {
        id: true, category: true, title: true, rubric: true, difficulty: true,
        payUsd: true, estMinutes: true, totalSlots: true, remainingSlots: true,
        surgeBonusPct: true, isGoldenCheck: true, isPaused: true,
        wordTargetMin: true, wordTargetMax: true, artifactJson: true,
        createdAt: true
      }
    });
    const shuffled = seededShuffle(rawTasks, `${req.user.id}:${seed}`);

    // Boost tasks matching user's focusTags or active surge bonuses
    shuffled.sort((a, b) => {
      const aScore = (user?.focusTags.includes(a.category) ? 2 : 0) + (a.surgeBonusPct > 0 ? 1 : 0);
      const bScore = (user?.focusTags.includes(b.category) ? 2 : 0) + (b.surgeBonusPct > 0 ? 1 : 0);
      return bScore - aScore;
    });

    res.json({ count: shuffled.length, tasks: shuffled });
  } catch (err) {
    next(err);
  }
});

// Submit a completed micro-batch atomically
router.post("/:id/submit", requireAuth, async (req, res, next) => {
  try {
    const body = z.object({
      responseText: z.string().min(1).max(5000),
      verdict: z.enum(["APPROVE", "CONDITIONAL", "REJECT"]).optional(),
      evidenceQuote: z.string().max(1000).optional(),
      rationale: z.string().max(2000).optional(),
      durationSeconds: z.number().int().min(1),
      wordCount: z.number().int().min(0).default(0)
    }).parse(req.body);

    const result = await prisma.$transaction(async (tx) => {
      const task = await tx.task.findUnique({ where: { id: req.params.id } });
      if (!task || task.isPaused || task.remainingSlots <= 0) {
        throw Object.assign(new Error("Task unavailable"), { status: 400 });
      }

      // Enforce accuracy tier gating on EXPERT tasks
      const submittingUser = await tx.user.findUnique({ where: { id: req.user.id } });
      if (task.difficulty === "EXPERT" && (submittingUser?.accuracyPct ?? 100) < 85) {
        throw Object.assign(
          new Error(`EXPERT tasks require ≥ 85% accuracy (yours is ${submittingUser.accuracyPct.toFixed(1)}%). Complete EASY/MEDIUM tasks to restore access.`),
          { status: 403 }
        );
      }

      // Prevent duplicate active/approved submissions for the same task
      const existingSub = await tx.submission.findFirst({
        where: {
          userId: req.user.id,
          taskId: task.id,
          status: { in: ["PENDING_QA", "APPROVED"] }
        }
      });
      if (existingSub) {
        throw Object.assign(new Error("You have already completed this task."), { status: 409 });
      }

      // Fetch recent submissions for cross-submission plagiarism detection
      const recentSubs = await tx.submission.findMany({
        where: { userId: req.user.id },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: { payloadJson: true }
      });
      const recentTexts = recentSubs
        .map((s) => s.payloadJson?.responseText)
        .filter((t) => typeof t === "string" && t.length > 0);

      const grade = gradeSubmission(task, body, { recentTexts });

      // Update dynamic accuracyPct on golden/canary checks
      let nextAccuracy = submittingUser?.accuracyPct ?? 97.5;
      if (task.isGoldenCheck) {
        const observation = grade.passed ? 100 : 0;
        nextAccuracy = Number((nextAccuracy * 0.85 + observation * 0.15).toFixed(1));
        await tx.user.update({
          where: { id: req.user.id },
          data: { accuracyPct: nextAccuracy }
        });
      }

      if (!grade.passed) {
        const submission = await tx.submission.create({
          data: {
            userId: req.user.id,
            taskId: task.id,
            payloadJson: { responseText: body.responseText, verdict: body.verdict, evidenceQuote: body.evidenceQuote, rationale: body.rationale, autoCheck: grade },
            durationSeconds: body.durationSeconds,
            wordCount: body.wordCount,
            payoutUsd: 0,
            scorePct: grade.scorePct,
            status: "REJECTED"
          }
        });

        const currentUser = await tx.user.findUnique({ where: { id: req.user.id } });
        return {
          returned: true,
          scorePct: grade.scorePct,
          passed: false,
          feedback: grade.feedback,
          breakdown: grade.breakdown,
          submission,
          pendingQaBalance: currentUser.pendingQaBalance,
          approvedBalance: currentUser.approvedBalance,
          xp: currentUser.xp,
          accuracyPct: currentUser.accuracyPct
        };
      }

      const surgeMult = 1 + task.surgeBonusPct / 100;
      const payoutUsd = Number((task.payUsd * surgeMult).toFixed(2));

      // Atomic slot decrement guard so remainingSlots never goes negative
      const slotUpdate = await tx.task.updateMany({
        where: { id: task.id, remainingSlots: { gt: 0 } },
        data: { remainingSlots: { decrement: 1 } }
      });
      if (slotUpdate.count === 0) {
        throw Object.assign(new Error("Task slots are full"), { status: 409 });
      }

      const submission = await tx.submission.create({
        data: {
          userId: req.user.id,
          taskId: task.id,
          payloadJson: { responseText: body.responseText, verdict: body.verdict, evidenceQuote: body.evidenceQuote, rationale: body.rationale, autoCheck: grade },
          durationSeconds: body.durationSeconds,
          wordCount: body.wordCount,
          payoutUsd,
          scorePct: grade.scorePct,
          status: "PENDING_QA"
        }
      });

      const user = await tx.user.update({
        where: { id: req.user.id },
        data: {
          pendingQaBalance: { increment: payoutUsd },
          xp: { increment: task.isGoldenCheck ? 35 : 15 }
        }
      });

      await tx.transaction.create({
        data: {
          userId: req.user.id,
          type: "TASK_EARNING",
          status: "PENDING",
          amountUsd: payoutUsd,
          feeUsd: 0,
          netUsd: payoutUsd,
          reference: `TSK-${submission.id.slice(-8).toUpperCase()}`,
          note: `Completed: ${task.title}`
        }
      });

      return {
        returned: false,
        scorePct: grade.scorePct,
        passed: true,
        feedback: grade.feedback,
        submission,
        pendingQaBalance: user.pendingQaBalance,
        approvedBalance: user.approvedBalance,
        xp: user.xp
      };
    });

    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

// Skip or flag a task
router.post("/:id/skip", requireAuth, async (req, res, next) => {
  try {
    const { reason } = z.object({
      reason: z.string().trim().min(1).max(200).default("Skipped by worker")
    }).parse(req.body || {});
    await prisma.auditLog.create({
      data: {
        userId: req.user.id,
        action: "TASK_SKIPPED",
        details: `Task ${req.params.id}: ${reason}`
      }
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
