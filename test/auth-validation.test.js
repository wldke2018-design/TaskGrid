import test from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";

// ============================================================
// Auth & Validation Tests
// Tests Zod schemas used by auth routes without a real DB.
// ============================================================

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

const pinSchema = z.object({ pin: z.string().regex(/^\d{4}$/) });

const focusTagsSchema = z.object({ focusTags: z.array(z.string()).max(7) });

test("register: accepts valid worker registration", () => {
  const data = registerSchema.parse({
    name: "Jane Doe",
    email: "jane@example.com",
    password: "SecurePass123",
    role: "WORKER"
  });
  assert.equal(data.name, "Jane Doe");
  assert.equal(data.email, "jane@example.com");
  assert.equal(data.role, "WORKER");
});

test("register: accepts valid requester registration", () => {
  const data = registerSchema.parse({
    name: "Requester Co",
    email: "req@example.com",
    password: "SecurePass123",
    role: "REQUESTER",
    focusTags: ["AI Training", "Computer Vision"]
  });
  assert.equal(data.role, "REQUESTER");
  assert.equal(data.focusTags.length, 2);
});

test("register: rejects name too short (< 2 chars)", () => {
  assert.throws(() =>
    registerSchema.parse({ name: "J", email: "a@b.com", password: "pass1234" })
  );
});

test("register: rejects name too long (> 80 chars)", () => {
  assert.throws(() =>
    registerSchema.parse({
      name: "A".repeat(81),
      email: "a@b.com",
      password: "pass1234"
    })
  );
});

test("register: rejects invalid email", () => {
  assert.throws(() =>
    registerSchema.parse({ name: "Jane", email: "not-an-email", password: "pass1234" })
  );
});

test("register: rejects password < 8 chars", () => {
  assert.throws(() =>
    registerSchema.parse({ name: "Jane", email: "a@b.com", password: "short" })
  );
});

test("register: defaults role to WORKER when omitted", () => {
  const data = registerSchema.parse({
    name: "Jane",
    email: "a@b.com",
    password: "pass1234"
  });
  assert.equal(data.role, "WORKER");
});

test("login: accepts valid credentials", () => {
  const data = loginSchema.parse({ email: "a@b.com", password: "pass1234" });
  assert.equal(data.email, "a@b.com");
});

test("login: rejects missing email", () => {
  assert.throws(() => loginSchema.parse({ password: "pass1234" }));
});

test("login: rejects missing password", () => {
  assert.throws(() => loginSchema.parse({ email: "a@b.com" }));
});

test("login: rejects invalid email", () => {
  assert.throws(() => loginSchema.parse({ email: "not-email", password: "pass1234" }));
});

test("pin: accepts valid 4-digit PIN", () => {
  const data = pinSchema.parse({ pin: "1234" });
  assert.equal(data.pin, "1234");
});

test("pin: rejects non-4-digit PIN", () => {
  assert.throws(() => pinSchema.parse({ pin: "123" }));
  assert.throws(() => pinSchema.parse({ pin: "12345" }));
  assert.throws(() => pinSchema.parse({ pin: "abcd" }));
});

test("focus-tags: accepts up to 7 tags", () => {
  const data = focusTagsSchema.parse({ focusTags: ["a", "b", "c", "d", "e", "f", "g"] });
  assert.equal(data.focusTags.length, 7);
});

test("focus-tags: rejects more than 7 tags", () => {
  assert.throws(() =>
    focusTagsSchema.parse({ focusTags: ["a","b","c","d","e","f","g","h"] })
  );
});

console.log("=== AUTH/VALIDATION TESTS COMPLETE ===");
