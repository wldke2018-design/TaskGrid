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
