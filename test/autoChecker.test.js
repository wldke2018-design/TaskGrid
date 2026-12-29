import test from "node:test";
import assert from "node:assert/strict";
import { gradeSubmission, PASS_THRESHOLD_PCT } from "../src/lib/autoChecker.js";

const sampleTask = {
  title: "Rank side-by-side LLM reasoning answers",
  category: "AI Training & RLHF",
  difficulty: "EASY",
  estMinutes: 2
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

test("passes detailed on-topic submission >= 80%", () => {
  const result = gradeSubmission(sampleTask, {
    responseText:
      "For this AI Training & RLHF task, Response A provides clearer step-by-step LLM reasoning answers with accurate verification and no hallucinated claims compared to Response B.",
    durationSeconds: 45,
    wordCount: 25
  });
  assert.equal(result.passed, true);
  assert.ok(result.scorePct >= 80);
});

test("penalizes copy-paste duplicate across recent submissions", () => {
  const text =
    "For this AI Training & RLHF task, Response A provides clearer step-by-step LLM reasoning answers with accurate verification and no hallucinated claims compared to Response B.";
  const result = gradeSubmission(
    sampleTask,
    { responseText: text, durationSeconds: 45, wordCount: 25 },
    { recentTexts: [text] }
  );
  assert.equal(result.passed, false);
  assert.ok(result.scorePct < 80);
  assert.ok(result.feedback.some((f) => f.includes("similar")));
});
