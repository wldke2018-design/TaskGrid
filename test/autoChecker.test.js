import test from "node:test";
import assert from "node:assert/strict";
import { gradeSubmission, PASS_THRESHOLD_PCT } from "../src/lib/autoChecker.js";

const sampleTask = {
  title: "Rank side-by-side LLM reasoning answers",
  category: "AI Training & RLHF",
  difficulty: "EASY",
  estMinutes: 2,
  isGoldenCheck: true,
  artifactJson: {
    artifactId: "ART-0001",
    modelResponse: "The SQL LEFT JOIN returns all primary rows, though filtering the right table in WHERE may behave like an INNER JOIN unless moved to ON."
  },
  expectedAnswerJson: {
    verdict: "CONDITIONAL"
  }
};

test("PASS_THRESHOLD_PCT is 80", () => {
  assert.equal(PASS_THRESHOLD_PCT, 80);
});

test("rejects low-effort brief submission below 80%", () => {
  const result = gradeSubmission(sampleTask, {
    responseText: "ok",
    durationSeconds: 2,
    wordCount: 1
  });
  assert.equal(result.passed, false);
  assert.ok(result.scorePct < 80);
  assert.ok(result.feedback.length > 0);
});

test("passes detailed on-topic submission with verified evidence and matching verdict >= 80%", () => {
  const result = gradeSubmission(sampleTask, {
    verdict: "CONDITIONAL",
    evidenceQuote: "filtering the right table in WHERE may behave like an INNER JOIN",
    rationale:
      "For this AI Training & RLHF task, the LLM reasoning answer correctly flags the SQL LEFT JOIN behavior in WHERE clauses, so it merits a conditional approval.",
    durationSeconds: 45,
    wordCount: 27
  });
  assert.equal(result.passed, true);
  assert.ok(result.scorePct >= 80);
});

test("rejects fabricated evidence quote and wrong canary verdict", () => {
  const result = gradeSubmission(sampleTask, {
    verdict: "APPROVE",
    evidenceQuote: "this quote definitely does not exist in the artifact",
    rationale:
      "For this AI Training & RLHF task, the LLM reasoning answers look fine to me overall with zero issues found.",
    durationSeconds: 45,
    wordCount: 20
  });
  assert.equal(result.passed, false);
  assert.ok(result.scorePct < 80);
  assert.ok(result.feedback.some((f) => f.includes("not found")));
  assert.ok(result.feedback.some((f) => f.includes("Verdict mismatch")));
});

test("penalizes copy-paste duplicate across recent submissions", () => {
  const text =
    "For this AI Training & RLHF task, the LLM reasoning answer correctly flags the SQL LEFT JOIN behavior in WHERE clauses, so it merits a conditional approval.";
  const result = gradeSubmission(
    sampleTask,
    {
      verdict: "CONDITIONAL",
      evidenceQuote: "filtering the right table in WHERE may behave like an INNER JOIN",
      rationale: text,
      durationSeconds: 45,
      wordCount: 27
    },
    { recentTexts: [text] }
  );
  assert.equal(result.passed, false);
  assert.ok(result.scorePct < 80);
  assert.ok(result.feedback.some((f) => f.includes("similar")));
});

test("fails artifact task when no evidence quote is provided", () => {
  const result = gradeSubmission(sampleTask, {
    verdict: "CONDITIONAL",
    rationale: "A solid rationale that is long enough to meet the minimum word count for this easy task.",
    durationSeconds: 45,
    wordCount: 16
  });
  assert.equal(result.passed, false);
  assert.ok(result.scorePct < PASS_THRESHOLD_PCT);
  assert.ok(result.feedback.some((f) => f.includes("evidence")));
});

test("passes artifact task with valid evidence and matching canary verdict", () => {
  const result = gradeSubmission(sampleTask, {
    verdict: "CONDITIONAL",
    evidenceQuote: "filtering the right table in WHERE may behave like an INNER JOIN",
    rationale: "The model response correctly describes LEFT JOIN semantics. Filtering the right table in the WHERE clause can nullify the outer-join behavior, so a conditional approval is warranted.",
    durationSeconds: 60,
    wordCount: 38
  });
  assert.equal(result.passed, true);
  assert.ok(result.scorePct >= PASS_THRESHOLD_PCT);
});

test("rejects plagiarized response even when other criteria look strong", () => {
  const copied =
    "The model response correctly describes LEFT JOIN semantics. Filtering the right table in the WHERE clause can nullify the outer-join behavior, so a conditional approval is warranted.";
  const result = gradeSubmission(
    { ...sampleTask, isGoldenCheck: false },
    {
      verdict: "CONDITIONAL",
      evidenceQuote: "filtering the right table in WHERE may behave like an INNER JOIN",
      rationale: copied,
      durationSeconds: 60,
      wordCount: 38
    },
    { recentTexts: [copied] }
  );
  assert.equal(result.passed, false);
  assert.ok(result.scorePct <= 55);
  assert.ok(result.feedback.some((f) => f.includes("similar")));
});

test("penalizes submissions far over the word target max", () => {
  const writingTask = {
    title: "Draft a SaaS hero headline",
    category: "Writing, Copy & Prompting",
    difficulty: "EASY",
    estMinutes: 2,
    isGoldenCheck: false,
    wordTargetMin: 20,
    wordTargetMax: 60,
    artifactJson: { artifactId: "ART-0002", modelResponse: "Some source content to quote from here." },
    expectedAnswerJson: { verdict: "APPROVE" }
  };
  const longText =
    "This is filler text. ".repeat(40); // ~120 words, double the max
  const result = gradeSubmission(writingTask, {
    verdict: "APPROVE",
    evidenceQuote: "Some source content to quote from here.",
    rationale: longText,
    durationSeconds: 60,
    wordCount: longText.split(/\s+/).length
  });
  assert.ok(result.feedback.some((f) => f.includes("over target length")));
  assert.ok(result.breakdown.lengthScore < 25);
});

test("penalizes suspiciously fast submissions", () => {
  const result = gradeSubmission(sampleTask, {
    verdict: "CONDITIONAL",
    evidenceQuote: "filtering the right table in WHERE may behave like an INNER JOIN",
    rationale: "The model response correctly describes LEFT JOIN semantics. Filtering the right table in the WHERE clause can nullify the outer-join behavior, so a conditional approval is warranted.",
    durationSeconds: 2,
    wordCount: 38
  });
  assert.ok(result.feedback.some((f) => f.includes("too quickly")));
  assert.ok(result.breakdown.pacingScore < 15);
});

test("rejects empty response", () => {
  const result = gradeSubmission(sampleTask, {
    verdict: "CONDITIONAL",
    durationSeconds: 30,
    wordCount: 0
  });
  assert.equal(result.passed, false);
  assert.ok(result.scorePct < PASS_THRESHOLD_PCT);
  assert.ok(result.feedback.some((f) => f.includes("empty")));
});

test("returns a breakdown with all five scoring categories", () => {
  const result = gradeSubmission(sampleTask, {
    verdict: "CONDITIONAL",
    evidenceQuote: "filtering the right table in WHERE may behave like an INNER JOIN",
    rationale: "The model response correctly describes LEFT JOIN semantics. Filtering the right table in the WHERE clause can nullify the outer-join behavior, so a conditional approval is warranted.",
    durationSeconds: 60,
    wordCount: 38
  });
  assert.ok("lengthScore" in result.breakdown);
  assert.ok("pacingScore" in result.breakdown);
  assert.ok("qualityScore" in result.breakdown);
  assert.ok("evidenceScore" in result.breakdown);
  assert.ok("relevanceScore" in result.breakdown);
  assert.equal(
    result.breakdown.lengthScore + result.breakdown.pacingScore + result.breakdown.qualityScore + result.breakdown.evidenceScore + result.breakdown.relevanceScore,
    result.scorePct
  );
});
