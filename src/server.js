import "dotenv/config";
import path from "path";
import express from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import authRoutes from "./routes/auth.js";
import taskRoutes from "./routes/tasks.js";
import walletRoutes from "./routes/wallet.js";
import requesterRoutes from "./routes/requester.js";
import adminRoutes from "./routes/admin.js";

const app = express();
app.set("trust proxy", 1);
const PORT = Number(process.env.PORT || 4000);

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({ origin: process.env.CLIENT_ORIGIN || true, credentials: true }));
app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());

const authLimiter = rateLimit({ windowMs: 60_000, max: 30 });
const submitLimiter = rateLimit({ windowMs: 60_000, max: 20 });
const withdrawLimiter = rateLimit({ windowMs: 60_000, max: 10 });

app.use("/api/auth", authLimiter, authRoutes);
app.use("/api/tasks/:id/submit", submitLimiter);
app.use("/api/tasks", taskRoutes);
app.use("/api/wallet/withdraw", withdrawLimiter);
app.use("/api/wallet", walletRoutes);
app.use("/api/requester", requesterRoutes);
app.use("/api/admin", adminRoutes);

app.get("/api/health", (_req, res) => res.json({ status: "ok", time: new Date().toISOString() }));

// Serve TaskGrid v3 frontend from /public/index.html
app.use(express.static(path.resolve("public")));
app.get("*", (_req, res) => res.sendFile(path.resolve("public/index.html")));

// Centralized error handler
app.use((err, _req, res, _next) => {
  const status = err.status || (err.name === "ZodError" ? 400 : 500);
  const message = err.name === "ZodError"
    ? err.issues?.map((i) => `${i.path.join(".")}: ${i.message}`).join(", ")
    : (err.message || "Internal server error");
  res.status(status).json({ error: message });
});

if (!process.env.VERCEL) {
  app.listen(PORT, () => console.log(`TaskGrid running on http://localhost:${PORT}`));
}

export default app;
