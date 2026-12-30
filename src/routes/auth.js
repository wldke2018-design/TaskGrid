import { Router } from "express";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { hashSecret, verifySecret, signAccessToken, signRefreshToken, requireAuth, REFRESH_SECRET } from "../lib/security.js";

const router = Router();

const registerSchema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email(),
  password: z.string().min(8),
  role: z.enum(["WORKER", "REQUESTER"]).default("WORKER"),
  focusTags: z.array(z.string()).optional(),
  profile: z.record(z.any()).optional()
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1)
});

function setRefreshCookie(res, token) {
  res.cookie("tg_refresh", token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
}

router.post("/register", async (req, res, next) => {
  try {
    const data = registerSchema.parse(req.body);
    const exists = await prisma.user.findUnique({ where: { email: data.email } });
    if (exists) return res.status(409).json({ error: "Email already registered" });

    const adminEmail = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
    const isAdminEmail = Boolean(adminEmail) && data.email.toLowerCase() === adminEmail;
    const user = await prisma.user.create({
      data: {
        name: data.name,
        email: data.email,
        passwordHash: await hashSecret(data.password),
        pinHash: null, // User sets their 4-digit PIN before withdrawing
        role: isAdminEmail ? "ADMIN" : data.role,
        focusTags: data.focusTags || [],
        profileJson: data.profile || undefined
      },
      select: {
        id: true, name: true, email: true, role: true, focusTags: true,
        rankTier: true, xp: true, streakDays: true, accuracyPct: true,
        dailyGoalUsd: true, approvedBalance: true, pendingQaBalance: true
      }
    });

    const accessToken = signAccessToken(user);
    setRefreshCookie(res, signRefreshToken(user));
    res.status(201).json({ accessToken, user });
  } catch (err) {
    next(err);
  }
});

router.post("/login", async (req, res, next) => {
  try {
    const data = loginSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { email: data.email } });
    if (!user || !(await verifySecret(data.password, user.passwordHash))) {
      return res.status(401).json({ error: "Invalid email or password" });
    }
    const accessToken = signAccessToken(user);
    setRefreshCookie(res, signRefreshToken(user));
    const { passwordHash, pinHash, ...safeUser } = user;
    res.json({ accessToken, user: safeUser });
  } catch (err) {
    next(err);
  }
});

router.post("/refresh", async (req, res) => {
  const token = req.cookies?.tg_refresh;
  if (!token) return res.status(401).json({ error: "No refresh cookie" });
  try {
    const payload = jwt.verify(token, REFRESH_SECRET);
    const user = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user) return res.status(401).json({ error: "User not found" });
    res.json({ accessToken: signAccessToken(user) });
  } catch {
    res.status(401).json({ error: "Invalid refresh token" });
  }
});

router.post("/logout", (_req, res) => {
  res.clearCookie("tg_refresh");
  res.json({ ok: true });
});

router.get("/me", requireAuth, async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: {
        id: true, name: true, email: true, role: true, focusTags: true,
        rankTier: true, xp: true, streakDays: true, accuracyPct: true,
        dailyGoalUsd: true, approvedBalance: true, pendingQaBalance: true
      }
    });
    res.json({ user });
  } catch (err) {
    next(err);
  }
});

router.post("/pin", requireAuth, async (req, res, next) => {
  try {
    const { pin } = z.object({ pin: z.string().regex(/^\d{4}$/) }).parse(req.body);
    await prisma.user.update({ where: { id: req.user.id }, data: { pinHash: await hashSecret(pin) } });
    await prisma.auditLog.create({ data: { userId: req.user.id, action: "PIN_UPDATED", details: "Updated 4-digit withdrawal PIN" } });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.patch("/focus-tags", requireAuth, async (req, res, next) => {
  try {
    const { focusTags } = z.object({ focusTags: z.array(z.string()).max(7) }).parse(req.body);
    const user = await prisma.user.update({
      where: { id: req.user.id },
      data: { focusTags },
      select: { id: true, focusTags: true }
    });
    res.json({ user });
  } catch (err) {
    next(err);
  }
});

export default router;
