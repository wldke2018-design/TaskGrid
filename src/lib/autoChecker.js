/**
 * Automated submission quality checker (v2 — structured artifact & verifiable QA).
 * Evaluates a worker's submission against task requirements and returns a 0-100% score.
 * Submissions below PASS_THRESHOLD_PCT (80%) are returned without payout.
 */

export const PASS_THRESHOLD_PCT = 80;

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "your", "are",
  "was", "were", "have", "has", "had", "not", "but", "can", "will", "all",
  "any", "set", "complex", "edge", "cases", "batch", "audit"
]);

function extractKeywords(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

function getMinWordsForTask(task) {
  if (task.wordTargetMin && task.wordTargetMin > 0) return task.wordTargetMin;
  if (task.difficulty === "EXPERT") return 35;
  if (task.difficulty === "MEDIUM") return 20;
  return 10;
}

function jaccardSimilarity(textA, textB) {
  const a = new Set(String(textA || "").toLowerCase().split(/\s+/).filter(Boolean));
  const b = new Set(String(textB || "").toLowerCase().split(/\s+/).filter(Boolean));
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const w of a) {
    if (b.has(w)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function artifactToSearchableText(artifactJson) {
  if (!artifactJson) return "";
  return JSON.stringify(artifactJson).toLowerCase().replace(/\s+/g, " ");
}

/**
 * Grade a task submission from 0 to 100.
 * Supports both structured QA ({ verdict, evidenceQuote, rationale }) and legacy responseText.
 * @param {object} task - Prisma Task record
 * @param {{ responseText?: string, verdict?: string, evidenceQuote?: string, rationale?: string, durationSeconds: number, wordCount?: number }} submission
 * @param {{ recentTexts?: string[] }} options
 * @returns {{ scorePct: number, passed: boolean, feedback: string[], breakdown: object }}
 */
export function gradeSubmission(task, submission, options = {}) {
  const {
    responseText = "",
    verdict,
    evidenceQuote,
    rationale,
    durationSeconds = 0,
    wordCount = 0
  } = submission || {};

  const combinedText = String(rationale || responseText || "").trim();
  const words = combinedText ? combinedText.split(/\s+/).filter(Boolean) : [];
  const actualWordCount = Math.max(wordCount || 0, words.length);
  const feedback = [];

  // 1. Word count & completeness (25 pts)
  const minWords = getMinWordsForTask(task);
  let lengthScore = 25;
  if (actualWordCount === 0) {
    lengthScore = 0;
    feedback.push("Rationale / response is empty.");
  } else if (actualWordCount < minWords) {
    const ratio = actualWordCount / minWords;
    lengthScore = Math.round(25 * Math.max(0.15, ratio));
    feedback.push(`Too brief (${actualWordCount} words; expected at least ${minWords} words).`);
  } else if (task.wordTargetMax && actualWordCount > task.wordTargetMax * 1.3) {
    lengthScore = 20;
    feedback.push(`Slightly over target length (${actualWordCount} vs max ${task.wordTargetMax} words).`);
  }

  // 2. Effort & pacing (15 pts)
  const estSeconds = Math.max(15, (task.estMinutes || 2) * 60);
  const minExpectedSeconds = Math.max(8, Math.round(estSeconds * 0.15));
  let pacingScore = 15;
  if (durationSeconds < minExpectedSeconds) {
    pacingScore = Math.round(15 * Math.max(0.2, durationSeconds / minExpectedSeconds));
    feedback.push(`Submitted too quickly (${durationSeconds}s; expected at least ~${minExpectedSeconds}s of review).`);
  }

  // 3. Anti-filler, uniqueness & cross-submission plagiarism (20 pts)
  let qualityScore = 20;
  const uniqueWords = new Set(words.map((w) => w.toLowerCase()));
  const uniqueRatio = words.length > 0 ? uniqueWords.size / words.length : 0;
  if (words.length >= 6 && uniqueRatio < 0.45) {
    qualityScore -= 12;
    feedback.push("High repetition detected; avoid copy-paste filler.");
  }
  const titleLower = String(task.title || "").toLowerCase();
  if (titleLower && combinedText.toLowerCase() === titleLower) {
    qualityScore = 0;
    feedback.push("Response cannot simply repeat the task title.");
  }
  if (/(.)\1{5,}/.test(combinedText)) {
    qualityScore = Math.max(0, qualityScore - 8);
    feedback.push("Repeated character spam detected.");
  }
  const recentTexts = Array.isArray(options.recentTexts) ? options.recentTexts : [];
  let isPlagiarized = false;
  if (words.length >= 6 && recentTexts.some((prev) => jaccardSimilarity(combinedText, prev) >= 0.8)) {
    qualityScore = 0;
    isPlagiarized = true;
    feedback.push("Response is too similar to a previous submission (possible copy-paste).");
  }

  // 4. Verifiable Artifact Evidence & Golden Verdict (25 pts)
  let evidenceScore = 25;
  const hasArtifact = Boolean(task.artifactJson);
  const artifactBlob = artifactToSearchableText(task.artifactJson);

  if (hasArtifact) {
    const cleanQuote = String(evidenceQuote || "").trim().toLowerCase().replace(/\s+/g, " ");
    if (cleanQuote.length === 0) {
      evidenceScore = 0;
      feedback.push("This task has an artifact; an evidence quote from the artifact is required to pass.");
    } else if (cleanQuote.length < 8) {
      evidenceScore -= 12;
      feedback.push("Evidence quote is too short; quote a concrete span from the task artifact.");
    } else if (!artifactBlob.includes(cleanQuote)) {
      evidenceScore -= 15;
      feedback.push("Evidence quote was not found inside the task artifact.");
    }
  }

  const expectedVerdict = task.expectedAnswerJson?.verdict;
  if (task.isGoldenCheck && expectedVerdict) {
    if (!verdict) {
      evidenceScore = Math.max(0, evidenceScore - 15);
      feedback.push("Golden/canary task requires selecting a verdict.");
    } else if (String(verdict).toUpperCase() !== String(expectedVerdict).toUpperCase()) {
      evidenceScore = 0;
      feedback.push(`Verdict mismatch on canary calibration check (selected ${verdict}).`);
    }
  }

  // 5. Topic & rubric relevance (15 pts)
  const taskKeywords = new Set([
    ...extractKeywords(task.title),
    ...extractKeywords(task.category)
  ]);
  const responseLower = combinedText.toLowerCase();
  let matched = 0;
  for (const kw of taskKeywords) {
    if (responseLower.includes(kw)) matched++;
  }
  let relevanceScore = 15;
  if (taskKeywords.size > 0 && matched === 0 && actualWordCount < minWords * 1.5) {
    relevanceScore = 6;
    feedback.push("Response appears off-topic relative to the task title and rubric.");
  }

  const rawScorePct = Math.max(
    0,
    Math.min(100, lengthScore + pacingScore + qualityScore + evidenceScore + relevanceScore)
  );
  const scorePct = isPlagiarized ? Math.min(rawScorePct, 55) : rawScorePct;
  const passed = !isPlagiarized && scorePct >= PASS_THRESHOLD_PCT;

  if (passed && feedback.length === 0) {
    feedback.push("Meets artifact evidence, verdict, and rubric requirements.");
  }

  return {
    scorePct,
    passed,
    feedback,
    breakdown: {
      lengthScore,
      pacingScore,
      qualityScore,
      evidenceScore,
      relevanceScore
    }
  };
}
