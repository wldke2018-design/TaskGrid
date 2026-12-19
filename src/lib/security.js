import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";

const ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || "dev-access-secret";
const REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || "dev-refresh-secret";

export const hashSecret = (plain) => bcrypt.hash(plain, 12);
export const verifySecret = (plain, hash) => bcrypt.compare(plain, hash);

export function signAccessToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, ACCESS_SECRET, { expiresIn: "15m" });
}

export function signRefreshToken(user) {
  return jwt.sign({ sub: user.id }, REFRESH_SECRET, { expiresIn: "7d" });
}

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: "Missing access token" });

  try {
    const payload = jwt.verify(token, ACCESS_SECRET);
    req.user = { id: payload.sub, role: payload.role };
    next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired access token" });
  }
}

export function seededShuffle(list, seedString) {
  let seed = 0;
  for (let i = 0; i < seedString.length; i++) {
    seed = (seed * 31 + seedString.charCodeAt(i)) >>> 0;
  }
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const j = seed % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function getCurrencyRates() {
  return {
    USD: 1,
    KES: Number(process.env.USD_TO_KES || 130.35),
    EUR: Number(process.env.USD_TO_EUR || 0.92),
    GBP: Number(process.env.USD_TO_GBP || 0.79),
    NGN: Number(process.env.USD_TO_NGN || 1580.0),
    ZAR: Number(process.env.USD_TO_ZAR || 18.2),
    INR: Number(process.env.USD_TO_INR || 84.5),
    UGX: Number(process.env.USD_TO_UGX || 3690.0),
    TZS: Number(process.env.USD_TO_TZS || 2650.0)
  };
}
