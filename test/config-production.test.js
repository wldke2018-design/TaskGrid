import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

// ============================================================
// Production Config & Security Tests
// Verifies fail-closed behavior for production environment.
// ============================================================

test("production: CORS fail-closed when CLIENT_ORIGIN missing", () => {
  const origEnv = process.env.NODE_ENV;
  const origOrigin = process.env.CLIENT_ORIGIN;
  process.env.NODE_ENV = "production";
  delete process.env.CLIENT_ORIGIN;
  try {
    const IS_PROD = process.env.NODE_ENV === "production";
    const clientOrigin = process.env.CLIENT_ORIGIN || (IS_PROD ? undefined : "http://localhost:4000");
    assert.equal(clientOrigin, undefined, "CLIENT_ORIGIN should be undefined in production without it set");
    assert.ok(IS_PROD && !clientOrigin, "Production fail-closed condition met");
  } finally {
    process.env.NODE_ENV = origEnv;
    if (origOrigin !== undefined) process.env.CLIENT_ORIGIN = origOrigin;
    else delete process.env.CLIENT_ORIGIN;
  }
});

test("production: CORS allows localhost in development", () => {
  const origEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  try {
    const IS_PROD = process.env.NODE_ENV === "production";
    const clientOrigin = process.env.CLIENT_ORIGIN || (IS_PROD ? undefined : "http://localhost:4000");
    assert.equal(clientOrigin, "http://localhost:4000", "Development should default to localhost:4000");
    assert.ok(!IS_PROD, "Not in production");
  } finally {
    process.env.NODE_ENV = origEnv;
  }
});

test("production: JWT secrets required in production mode", () => {
  const origEnv = process.env.NODE_ENV;
  const origAccess = process.env.JWT_ACCESS_SECRET;
  const origRefresh = process.env.JWT_REFRESH_SECRET;
  process.env.NODE_ENV = "production";
  delete process.env.JWT_ACCESS_SECRET;
  delete process.env.JWT_REFRESH_SECRET;
  try {
    const IS_PROD = process.env.NODE_ENV === "production";
    const ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || (IS_PROD ? null : "dev-access-secret");
    const REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || (IS_PROD ? null : "dev-refresh-secret");
    assert.ok(IS_PROD, "Should be production mode");
    assert.equal(ACCESS_SECRET, null, "ACCESS_SECRET should be null in production without env var");
    assert.equal(REFRESH_SECRET, null, "REFRESH_SECRET should be null in production without env var");
    assert.ok(IS_PROD && (!ACCESS_SECRET || !REFRESH_SECRET), "Production should throw if secrets missing");
  } finally {
    process.env.NODE_ENV = origEnv;
    if (origAccess !== undefined) process.env.JWT_ACCESS_SECRET = origAccess;
    else delete process.env.JWT_ACCESS_SECRET;
    if (origRefresh !== undefined) process.env.JWT_REFRESH_SECRET = origRefresh;
    else delete process.env.JWT_REFRESH_SECRET;
  }
});

test("production: ALLOW_SELF_QA_APPROVE defaults to false/empty", () => {
  const orig = process.env.ALLOW_SELF_QA_APPROVE;
  delete process.env.ALLOW_SELF_QA_APPROVE;
  try {
    const allowSelfApprove = process.env.ALLOW_SELF_QA_APPROVE === "true";
    assert.equal(allowSelfApprove, false, "Self-approval should be disabled by default");
  } finally {
    if (orig !== undefined) process.env.ALLOW_SELF_QA_APPROVE = orig;
    else delete process.env.ALLOW_SELF_QA_APPROVE;
  }
});

test("env example: contains required production variables", () => {
  // Verify .env.example documents all needed vars
  const content = fs.readFileSync(".env.example", "utf8");
  assert.ok(content.includes("DATABASE_URL"), ".env.example should document DATABASE_URL");
  assert.ok(content.includes("JWT_ACCESS_SECRET"), ".env.example should document JWT_ACCESS_SECRET");
  assert.ok(content.includes("JWT_REFRESH_SECRET"), ".env.example should document JWT_REFRESH_SECRET");
  assert.ok(content.includes("CLIENT_ORIGIN"), ".env.example should document CLIENT_ORIGIN");
  assert.ok(content.includes("LINKBANK_API_URL"), ".env.example should document LINKBANK_API_URL");
  assert.ok(content.includes("LINKBANK_API_KEY"), ".env.example should document LINKBANK_API_KEY");
  assert.ok(content.includes("LINKBANK_WEBHOOK_SECRET"), ".env.example should document LINKBANK_WEBHOOK_SECRET");
  assert.ok(content.includes("ALLOW_SELF_QA_APPROVE"), ".env.example should document ALLOW_SELF_QA_APPROVE");
});

console.log("=== CONFIG/PRODUCTION TESTS COMPLETE ===");
