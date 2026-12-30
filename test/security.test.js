import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import {
  ACCESS_SECRET,
  REFRESH_SECRET,
  hashSecret,
  verifySecret,
  signAccessToken,
  signRefreshToken,
  seededShuffle,
  getCurrencyRates
} from "../src/lib/security.js";

test("hashSecret and verifySecret round-trip", async () => {
  const hash = await hashSecret("s3cur3-p@ss");
  assert.equal(await verifySecret("s3cur3-p@ss", hash), true);
  assert.equal(await verifySecret("wrong-pass", hash), false);
});

test("signAccessToken and signRefreshToken produce verifiable JWTs", () => {
  const user = { id: "user_123", role: "WORKER" };
  const access = signAccessToken(user);
  const refresh = signRefreshToken(user);

  const decodedAccess = jwt.verify(access, ACCESS_SECRET);
  assert.equal(decodedAccess.sub, "user_123");
  assert.equal(decodedAccess.role, "WORKER");

  const decodedRefresh = jwt.verify(refresh, REFRESH_SECRET);
  assert.equal(decodedRefresh.sub, "user_123");
});

test("seededShuffle is deterministic for the same seed", () => {
  const items = [1, 2, 3, 4, 5, 6, 7, 8];
  const a = seededShuffle(items, "user1:seedA");
  const b = seededShuffle(items, "user1:seedA");
  const c = seededShuffle(items, "user1:seedB");

  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  assert.deepEqual([...a].sort((x, y) => x - y), items);
});

test("getCurrencyRates returns USD=1 and major currencies", async () => {
  const rates = await getCurrencyRates();
  assert.equal(rates.USD, 1);
  assert.equal(typeof rates.KES, "number");
  assert.equal(typeof rates.EUR, "number");
});
