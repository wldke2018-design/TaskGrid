import test from "node:test";
import assert from "node:assert/strict";
import { gradeSubmission, PASS_THRESHOLD_PCT } from "../src/lib/autoChecker.js";
import { z } from "zod";

const submitSchema = z.object({
  responseText: z.string().min(1).max(5000),
  verdict: z.enum(["APPROVE", "CONDITIONAL", "REJECT"]).optional(),
  evidenceQuote: z.string().max(1000).optional(),
  rationale: z.string().max(2000).optional(),
  durationSeconds: z.number().int().min(1),
  wordCount: z.number().int().min(0).default(0)
});

test("submit schema: accepts valid submission", () => {
  const data = submitSchema.parse({
    responseText: "The model response correctly describes LEFT JOIN semantics.",
    verdict: "CONDITIONAL",
    evidenceQuote: "filtering the right table in WHERE may behave like an INNER JOIN",
    rationale: "Detailed rationale here.",
    durationSeconds: 60,
    wordCount: 10
  });
  assert.equal(data.verdict, "CONDITIONAL");
  assert.equal(data.durationSeconds, 60);
});

test("submit schema: rejects empty responseText", () => {
  assert.throws(() => submitSchema.parse({ responseText: "", durationSeconds: 60 }));
});

test("submit schema: rejects responseText > 5000 chars", () => {
  assert.throws(() => submitSchema.parse({ responseText: "x".repeat(5001), durationSeconds: 60 }));
});

test("submit schema: rejects durationSeconds < 1", () => {
  assert.throws(() => submitSchema.parse({ responseText: "valid text", durationSeconds: 0 }));
});

test("submit schema: rejects non-integer durationSeconds", () => {
  assert.throws(() => submitSchema.parse({ responseText: "valid text", durationSeconds: 1.5 }));
});


const baseTask = {
  title: "Rank side-by-side LLM reasoning answers",
  category: "AI Training & RLHF",
  difficulty: "EASY",
  estMinutes: 2,
  isGoldenCheck: true,
  artifactJson: {
    artifactId: "ART-0001",
    modelResponse: "The SQL LEFT JOIN returns all primary rows, though filtering the right table in WHERE may behave like an INNER JOIN unless moved to ON."
  },
  expectedAnswerJson: { verdict: "CONDITIONAL" }
};

test("autoChecker: golden check with missing verdict fails evidence score", () => {
  const result = gradeSubmission(baseTask, {
    rationale: "A detailed rationale that meets the minimum word count for this easy task and discusses the artifact content thoroughly.",
    durationSeconds: 60,
    wordCount: 25
  });
  assert.equal(result.passed, false);
  assert.ok(result.feedback.some((f) => f.includes("verdict")));
});

test("autoChecker: non-golden task without artifact passes with good rationale", () => {
  const task = { ...baseTask, isGoldenCheck: false, artifactJson: null, expectedAnswerJson: null };
  const result = gradeSubmission(task, {
    rationale: "This product is excellent for everyday use. It has many great features that customers will love. The quality is top-notch and the price is reasonable.",
    durationSeconds: 60,
    wordCount: 25
  });
  assert.equal(result.passed, true);
});

test("autoChecker: character spam is penalized", () => {
  const result = gradeSubmission(baseTask, {
    rationale: "aaaaaa this is a test with repeated characters bbbbbb and more text cccccc",
    durationSeconds: 60,
    wordCount: 15
  });
  assert.ok(result.feedback.some((f) => f.includes("spam") || f.includes("repeated character")));
});

test("autoChecker: response equal to task title gets zero quality", () => {
  const result = gradeSubmission(baseTask, {
    rationale: "Rank side-by-side LLM reasoning answers",
    durationSeconds: 60,
    wordCount: 7
  });
  assert.ok(result.feedback.some((f) => f.includes("repeat the task title")));
});

test("autoChecker: off-topic response with low word count penalized", () => {
  const task = {
    title: "SQL join optimization suggestions",
    category: "Computer Vision & Annotation",
    difficulty: "MEDIUM",
    estMinutes: 4,
    isGoldenCheck: false,
    wordTargetMin: 20,
    artifactJson: null,
    expectedAnswerJson: null
  };
  const result = gradeSubmission(task, {
    rationale: "I like pizza and ice cream very much.",
    durationSeconds: 60,
    wordCount: 8
  });
  assert.ok(result.relevanceScore < 15 || result.feedback.some((f) => f.includes("off-topic")));
});

test("autoChecker: evidence quote found in artifact passes evidence", () => {
  const result = gradeSubmission(baseTask, {
    verdict: "CONDITIONAL",
    evidenceQuote: "filtering the right table in WHERE may behave like an INNER JOIN",
    rationale: "Detailed rationale about LEFT JOIN behavior.",
    durationSeconds: 60,
    wordCount: 20
  });
  assert.equal(result.passed, true);
  assert.ok(result.scorePct >= PASS_THRESHOLD_PCT);
});

test("autoChecker: fabricated evidence quote fails", () => {
  const result = gradeSubmission(baseTask, {
    verdict: "APPROVE",
    evidenceQuote: "this quote definitely does not exist anywhere in the artifact",
    rationale: "Detailed rationale about the task.",
    durationSeconds: 60,
    wordCount: 20
  });
  assert.equal(result.passed, false);
  assert.ok(result.feedback.some((f) => f.includes("not found")));
});

test("autoChecker: wrong canary verdict fails evidence", () => {
  const result = gradeSubmission(baseTask, {
    verdict: "APPROVE",
    evidenceQuote: "filtering the right table in WHERE may behave like an INNER JOIN",
    rationale: "Detailed rationale.",
    durationSeconds: 60,
    wordCount: 20
  });
  assert.equal(result.passed, false);
  assert.ok(result.feedback.some((f) => f.includes("Verdict mismatch")));
});

test("autoChecker: all five breakdown categories present and sum to score", () => {
  const result = gradeSubmission(baseTask, {
    verdict: "CONDITIONAL",
    evidenceQuote: "filtering the right table in WHERE may behave like an INNER JOIN",
    rationale: "The model response correctly describes LEFT JOIN semantics. Filtering the right table in the WHERE clause can nullify the outer-join behavior, so a conditional approval is warranted.",
    durationSeconds: 60,
    wordCount: 38
  });
  const { breakdown } = result;
  assert.ok("lengthScore" in breakdown);
  assert.ok("pacingScore" in breakdown);
  assert.ok("qualityScore" in breakdown);
  assert.ok("evidenceScore" in breakdown);
  assert.ok("relevanceScore" in breakdown);
  const sum =
    breakdown.lengthScore +
    breakdown.pacingScore +
    breakdown.qualityScore +
    breakdown.evidenceScore +
    breakdown.relevanceScore;
  assert.equal(sum, result.scorePct);
});

test("submit schema: defaults wordCount to 0", () => {
  const data = submitSchema.parse({ responseText: "text", durationSeconds: 60 });
  assert.equal(data.wordCount, 0);
});
