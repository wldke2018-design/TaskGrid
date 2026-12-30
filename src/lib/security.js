import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";

const IS_PROD = process.env.NODE_ENV === "production";
const ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || (IS_PROD ? null : "dev-access-secret");
const REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || (IS_PROD ? null : "dev-refresh-secret");

if (IS_PROD && (!ACCESS_SECRET || !REFRESH_SECRET)) {
  throw new Error("JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be set in production");
}

export { ACCESS_SECRET, REFRESH_SECRET };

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

export function requireAdmin(req, res, next) {
  if (req.user?.role !== "ADMIN") {
    return res.status(403).json({ error: "Admin access required" });
  }
  next();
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

const FALLBACK_RATES = {
  USD: 1,
  KES: 130.35,
  EUR: 0.92,
  GBP: 0.79,
  NGN: 1580.0,
  ZAR: 18.2,
  INR: 84.5,
  UGX: 3690.0,
  TZS: 2650.0
};

let cachedRates = null;
let cacheExpiresAt = 0;

export async function getCurrencyRates() {
  if (cachedRates && Date.now() < cacheExpiresAt) {
    return cachedRates;
  }
  try {
    const res = await fetch("https://open.er-api.com/v6/latest/USD", {
      signal: AbortSignal.timeout(5000)
    });
    if (!res.ok) throw new Error("Rate fetch failed");
    const data = await res.json();
    if (data?.rates) {
      cachedRates = {
        USD: 1,
        KES: data.rates.KES ?? FALLBACK_RATES.KES,
        EUR: data.rates.EUR ?? FALLBACK_RATES.EUR,
        GBP: data.rates.GBP ?? FALLBACK_RATES.GBP,
        NGN: data.rates.NGN ?? FALLBACK_RATES.NGN,
        ZAR: data.rates.ZAR ?? FALLBACK_RATES.ZAR,
        INR: data.rates.INR ?? FALLBACK_RATES.INR,
        UGX: data.rates.UGX ?? FALLBACK_RATES.UGX,
        TZS: data.rates.TZS ?? FALLBACK_RATES.TZS
      };
      cacheExpiresAt = Date.now() + 60 * 60 * 1000; // 1 hour cache
      return cachedRates;
    }
  } catch {
    // Fall back to defaults if offline or rate API unavailable
  }
  return cachedRates || FALLBACK_RATES;
}
