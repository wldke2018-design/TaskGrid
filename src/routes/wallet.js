import crypto from "node:crypto";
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

// Fast-track QA approval. ADMIN always; workers only when ALLOW_SELF_QA_APPROVE=true (dev/demo).
router.post("/approve-pending", requireAuth, async (req, res, next) => {
  try {
    const allowSelfApprove = process.env.ALLOW_SELF_QA_APPROVE === "true";
    if (req.user.role !== "ADMIN" && !allowSelfApprove) {
      return res.status(403).json({ error: "Self-approval is disabled. Admin QA review is required." });
    }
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

// PIN-protected withdrawal — EXCLUSIVELY via Global LinkBank
router.post("/withdraw", requireAuth, async (req, res, next) => {
  try {
    const body = z.object({
      amountUsd: z.number().positive().min(1),
      method: z.literal("GLOBAL_LINKBANK").default("GLOBAL_LINKBANK"),
      beneficiaryName: z.string().trim().min(2, "Beneficiary name is required").max(80),
      accountEmail: z.string().trim().email("Valid Global LinkBank registered email is required"),
      accountCode: z.string().trim().regex(/^GLB-[A-Z0-9]{6}$/i, "Unique account code must match GLB-XXXXXX"),
      note: z.string().trim().max(120).optional(),
      pin: z.string().regex(/^\d{4}$/, "4-digit security PIN is required")
    }).parse(req.body);

    const normalizedCode = body.accountCode.toUpperCase();
    const destination = `${body.beneficiaryName} | ${body.accountEmail} | ${normalizedCode}`;
    const feeUsd = 0; // Zero-fee instant Global LinkBank transfer
    const netUsd = Number(body.amountUsd.toFixed(2));

    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: req.user.id } });
      if (!user?.pinHash) {
        throw Object.assign(new Error("Please set your 4-digit withdrawal security PIN in Settings first"), { status: 400 });
      }
      if (!(await verifySecret(body.pin, user.pinHash))) {
        throw Object.assign(new Error("Invalid 4-digit security PIN"), { status: 403 });
      }

      // Atomic balance guard to prevent double-spending on concurrent requests
      const debited = await tx.user.updateMany({
        where: { id: req.user.id, approvedBalance: { gte: body.amountUsd } },
        data: { approvedBalance: { decrement: body.amountUsd } }
      });
      if (debited.count === 0) {
        throw Object.assign(new Error("Insufficient approved balance"), { status: 400 });
      }

      const updated = await tx.user.findUnique({
        where: { id: req.user.id },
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
          method: "GLOBAL_LINKBANK",
          destination,
          reference: `GLB-${crypto.randomBytes(4).toString("hex").toUpperCase()}`,
          note: body.note ? `Global LinkBank (${normalizedCode}): ${body.note}` : `Global LinkBank transfer to ${normalizedCode}`
        }
      });

      await tx.auditLog.create({
        data: {
          userId: req.user.id,
          action: "WITHDRAWAL_REQUESTED",
          details: `$${netUsd} via GLOBAL_LINKBANK to ${body.accountEmail} (${normalizedCode})`
        }
      });

      return { balances: updated, transaction: txn };
    });

    // Dispatch live transfer to Global LinkBank if configured
    const lbUrl = (process.env.LINKBANK_API_URL || "").replace(/\/+$/, "");
    const lbKey = process.env.LINKBANK_API_KEY || "";
    if (lbUrl && lbKey) {
      try {
        const lbRes = await fetch(`${lbUrl}/api/integrations/taskgrid/payout`, {
          method: "POST",
          signal: AbortSignal.timeout(15000),
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${lbKey}`,
            "x-api-key": lbKey
          },
          body: JSON.stringify({
            reference: result.transaction.reference,
            beneficiaryName: body.beneficiaryName,
            accountEmail: body.accountEmail,
            accountCode: normalizedCode,
            amountUsd: netUsd,
            note: body.note || `TaskGrid payout (${result.transaction.reference})`
          })
        });

        if (!lbRes.ok) {
          const lbErr = await lbRes.json().catch(() => ({}));
          const reason = lbErr.error || lbErr.message || `Global LinkBank returned HTTP ${lbRes.status}`;
          throw new Error(reason);
        }
      } catch (err) {
        // Refund user balance atomically so no funds are lost on failed transfer
        const refunded = await prisma.$transaction(async (tx) => {
          const u = await tx.user.update({
            where: { id: req.user.id },
            data: { approvedBalance: { increment: body.amountUsd } },
            select: { approvedBalance: true, pendingQaBalance: true }
          });
          await tx.transaction.update({
            where: { id: result.transaction.id },
            data: {
              status: "FAILED",
              note: `Global LinkBank transfer failed: ${err.message}`
            }
          });
          return u;
        });
        return res.status(502).json({
          error: `Global LinkBank transfer failed (funds refunded): ${err.message}`,
          balances: refunded
        });
      }
    }

    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

// Signed webhook for Global LinkBank transfer confirmations
router.post("/linkbank-webhook", async (req, res, next) => {
  try {
    const secret = process.env.LINKBANK_WEBHOOK_SECRET;
    if (!secret) {
      return res.status(503).json({ error: "LINKBANK_WEBHOOK_SECRET not configured" });
    }
    const sig = String(req.headers["x-linkbank-signature"] || "");
    const payloadBuf = req.rawBody || Buffer.from(JSON.stringify(req.body));
    const expected = crypto.createHmac("sha256", secret).update(payloadBuf).digest("hex");
    if (!sig || sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
      return res.status(401).json({ error: "Invalid webhook signature" });
    }

    const { reference, status } = z.object({
      reference: z.string().min(3),
      status: z.enum(["COMPLETED", "FAILED"])
    }).parse(req.body);

    const txn = await prisma.transaction.findUnique({ where: { reference } });
    if (!txn) return res.status(404).json({ error: "Transaction not found" });

    if (txn.status === status) {
      return res.json({ ok: true, idempotent: true });
    }

    await prisma.$transaction(async (tx) => {
      await tx.transaction.update({
        where: { id: txn.id },
        data: { status }
      });
      if (status === "FAILED" && txn.type === "WITHDRAWAL" && txn.status !== "FAILED") {
        await tx.user.update({
          where: { id: txn.userId },
          data: { approvedBalance: { increment: txn.amountUsd } }
        });
      }
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
