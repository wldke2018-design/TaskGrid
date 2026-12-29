/**
 * Automated submission quality checker.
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

/**
 * Grade a task submission from 0 to 100.
 * @param {object} task - Prisma Task record
 * @param {{ responseText: string, durationSeconds: number, wordCount: number }} submission
 * @param {{ recentTexts?: string[] }} options
 * @returns {{ scorePct: number, passed: boolean, feedback: string[], breakdown: object }}
 */
export function gradeSubmission(task, { responseText, durationSeconds, wordCount }, options = {}) {
  const text = String(responseText || "").trim();
  const words = text ? text.split(/\s+/).filter(Boolean) : [];
  const actualWordCount = Math.max(wordCount || 0, words.length);
  const feedback = [];

  // 1. Word count & completeness (35 pts)
  const minWords = getMinWordsForTask(task);
  let lengthScore = 35;
  if (actualWordCount === 0) {
    lengthScore = 0;
    feedback.push("Submission is empty.");
  } else if (actualWordCount < minWords) {
    const ratio = actualWordCount / minWords;
    lengthScore = Math.round(35 * Math.max(0.15, ratio));
    feedback.push(`Too brief (${actualWordCount} words; expected at least ${minWords} words).`);
  } else if (task.wordTargetMax && actualWordCount > task.wordTargetMax * 1.3) {
    lengthScore = 28;
    feedback.push(`Slightly over target length (${actualWordCount} vs max ${task.wordTargetMax} words).`);
  }

  // 2. Effort & pacing (20 pts)
  const estSeconds = Math.max(15, (task.estMinutes || 2) * 60);
  const minExpectedSeconds = Math.max(8, Math.round(estSeconds * 0.15));
  let pacingScore = 20;
  if (durationSeconds < minExpectedSeconds) {
    pacingScore = Math.round(20 * Math.max(0.2, durationSeconds / minExpectedSeconds));
    feedback.push(`Submitted too quickly (${durationSeconds}s; expected at least ~${minExpectedSeconds}s of review).`);
  }

  // 3. Anti-filler & uniqueness (25 pts)
  let qualityScore = 25;
  const uniqueWords = new Set(words.map((w) => w.toLowerCase()));
  const uniqueRatio = words.length > 0 ? uniqueWords.size / words.length : 0;
  if (words.length >= 6 && uniqueRatio < 0.45) {
    qualityScore -= 15;
    feedback.push("High repetition detected; avoid copy-paste filler.");
  }
  const titleLower = String(task.title || "").toLowerCase();
  if (titleLower && text.toLowerCase() === titleLower) {
    qualityScore = 0;
    feedback.push("Response cannot simply repeat the task title.");
  }
  if (/(.)\1{5,}/.test(text)) {
    qualityScore = Math.max(0, qualityScore - 10);
    feedback.push("Repeated character spam detected.");
  }
  const recentTexts = Array.isArray(options.recentTexts) ? options.recentTexts : [];
  if (words.length >= 6 && recentTexts.some((prev) => jaccardSimilarity(text, prev) >= 0.8)) {
    qualityScore = 0;
    feedback.push("Response is too similar to a previous submission (possible copy-paste).");
  }

  // 4. Topic & rubric relevance (20 pts)
  const taskKeywords = new Set([
    ...extractKeywords(task.title),
    ...extractKeywords(task.category)
  ]);
  const responseLower = text.toLowerCase();
  let matched = 0;
  for (const kw of taskKeywords) {
    if (responseLower.includes(kw)) matched++;
  }
  let relevanceScore = 20;
  if (taskKeywords.size > 0 && matched === 0 && actualWordCount < minWords * 1.5) {
    relevanceScore = 8;
    feedback.push("Response appears off-topic relative to the task title and rubric.");
  }

  const scorePct = Math.max(
    0,
    Math.min(100, lengthScore + pacingScore + qualityScore + relevanceScore)
  );
  const passed = scorePct >= PASS_THRESHOLD_PCT;

  if (passed && feedback.length === 0) {
    feedback.push("Meets accuracy, length, and rubric requirements.");
  }

  return {
    scorePct,
    passed,
    feedback,
    breakdown: {
      lengthScore,
      pacingScore,
      qualityScore,
      relevanceScore
    }
  };
}
