import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { requireAuth, verifySecret, getCurrencyRates } from "../lib/security.js";

const router = Router();

router.get("/", requireAuth, async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: { approvedBalance: true, pendingQaBalance: true, dailyGoalUsd: true }
    });
    const transactions = await prisma.transaction.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: "desc" },
      take: 50
    });
    const rates = await getCurrencyRates();
    res.json({ balances: user, transactions, rates });
  } catch (err) {
    next(err);
  }
});

// Fast-track QA approval for testing/demo
router.post("/approve-pending", requireAuth, async (req, res, next) => {
  try {
    const out = await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: req.user.id } });
      if (!user || user.pendingQaBalance <= 0) {
        return { approvedBalance: user?.approvedBalance || 0, pendingQaBalance: 0 };
      }

      await tx.transaction.updateMany({
        where: { userId: req.user.id, type: "TASK_EARNING", status: "PENDING" },
        data: { status: "COMPLETED" }
      });

      await tx.submission.updateMany({
        where: { userId: req.user.id, status: "PENDING_QA" },
        data: { status: "APPROVED", reviewedAt: new Date() }
      });

      return tx.user.update({
        where: { id: req.user.id },
        data: {
          approvedBalance: { increment: user.pendingQaBalance },
          pendingQaBalance: 0
        },
        select: { approvedBalance: true, pendingQaBalance: true }
      });
    });
    res.json({ balances: out });
  } catch (err) {
    next(err);
  }
});

// Dispute a submission/transaction
router.post("/dispute", requireAuth, async (req, res, next) => {
  try {
    const { reference, note } = z.object({
      reference: z.string().min(3),
      note: z.string().min(5).max(500)
    }).parse(req.body);

    const txn = await prisma.transaction.findFirst({
      where: { userId: req.user.id, reference }
    });
    if (!txn) return res.status(404).json({ error: "Transaction not found" });

    await prisma.transaction.update({
      where: { id: txn.id },
      data: { status: "DISPUTED", note: `${txn.note || ""} [Dispute: ${note}]` }
    });
    await prisma.auditLog.create({
      data: { userId: req.user.id, action: "DISPUTE_OPENED", details: `${reference}: ${note}` }
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// PIN-protected withdrawal (M-Pesa, Payoneer, PayPal, USDT)
router.post("/withdraw", requireAuth, async (req, res, next) => {
  try {
    const body = z.object({
      amountUsd: z.number().positive().min(1),
      method: z.enum(["MPESA", "PAYONEER", "PAYPAL", "USDT"]),
      destination: z.string().min(4),
      pin: z.string().regex(/^\d{4}$/)
    }).parse(req.body);

    const feeRate = body.method === "MPESA" ? 0.015 : body.method === "USDT" ? 0.01 : 0.025;
    const feeUsd = Number((body.amountUsd * feeRate).toFixed(2));
    const netUsd = Number((body.amountUsd - feeUsd).toFixed(2));

    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: req.user.id } });
      if (!user?.pinHash || !(await verifySecret(body.pin, user.pinHash))) {
        throw Object.assign(new Error("Invalid 4-digit security PIN"), { status: 403 });
      }
      if (user.approvedBalance < body.amountUsd) {
        throw Object.assign(new Error("Insufficient approved balance"), { status: 400 });
      }

      const updated = await tx.user.update({
        where: { id: req.user.id },
        data: { approvedBalance: { decrement: body.amountUsd } },
        select: { approvedBalance: true, pendingQaBalance: true }
      });

      const txn = await tx.transaction.create({
        data: {
          userId: req.user.id,
          type: "WITHDRAWAL",
          status: "COMPLETED",
          amountUsd: body.amountUsd,
          feeUsd,
          netUsd,
          method: body.method,
          destination: body.destination,
          reference: `WD-${Date.now().toString().slice(-8)}`,
          note: `Withdrawal via ${body.method}`
        }
      });

      await tx.auditLog.create({
        data: { userId: req.user.id, action: "WITHDRAWAL_REQUESTED", details: `$${netUsd} net via ${body.method}` }
      });

      return { balances: updated, transaction: txn };
    });

    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
