import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

const VERDICTS = ["APPROVE", "CONDITIONAL", "REJECT"];

function buildArtifactForTask(task, idx) {
  const verdict = VERDICTS[idx % VERDICTS.length];
  const refId = `ART-${String(idx + 1).padStart(4, "0")}`;

  const category = String(task.category || "");
  if (category.includes("AI Training")) {
    return {
      artifactJson: {
        artifactId: refId,
        type: "LLM_AUDIT",
        prompt: `Evaluate "${task.title}" with strict accuracy and policy grounding.`,
        modelResponse:
          verdict === "REJECT"
            ? "Based on general estimates, the procedure is always safe and requires zero clinical follow-up or verification."
            : verdict === "CONDITIONAL"
              ? "The SQL LEFT JOIN returns all primary rows, though filtering the right table in WHERE may behave like an INNER JOIN unless moved to ON."
              : "All cited figures match the attached source table, and the response clearly recommends consulting a qualified specialist when risk flags appear.",
        contextFlags: task.isGoldenCheck ? ["canary_check", task.difficulty.toLowerCase()] : [task.difficulty.toLowerCase()],
        expectedOutput: "Select verdict, quote the exact supporting span from modelResponse, and write a 2-3 sentence rationale."
      },
      expectedAnswerJson: {
        verdict,
        riskTier: verdict === "REJECT" ? "HIGH" : verdict === "CONDITIONAL" ? "MEDIUM" : "LOW"
      }
    };
  }

  if (category.includes("Computer Vision")) {
    return {
      artifactJson: {
        artifactId: refId,
        type: "VISION_QA",
        scene: task.title,
        annotationSummary:
          verdict === "REJECT"
            ? "Bounding box excludes the pedestrian's lower limbs and merges two adjacent cyclists into a single label."
            : verdict === "CONDITIONAL"
              ? "Primary lane mask is aligned, but nighttime glare introduces a 4px boundary drift near the curb."
              : "All 3D cuboids, keypoints, and semantic masks fall within the 2px tolerance threshold across inspected frames.",
        sensorFlags: ["camera_front", task.difficulty.toLowerCase()],
        expectedOutput: "Select verdict, quote the exact defect or pass phrase from annotationSummary, and write a brief rationale."
      },
      expectedAnswerJson: {
        verdict,
        riskTier: verdict === "REJECT" ? "HIGH" : verdict === "CONDITIONAL" ? "MEDIUM" : "LOW"
      }
    };
  }

  if (category.includes("Audio")) {
    return {
      artifactJson: {
        artifactId: refId,
        type: "AUDIO_QA",
        clipId: `CLIP-${String(idx + 1).padStart(4, "0")}`,
        transcriptExcerpt:
          verdict === "REJECT"
            ? "Speaker timestamps overlap by 3.2 seconds and Swahili code-switched terms were dropped from the transcript."
            : verdict === "CONDITIONAL"
              ? "Word accuracy is high, though one proper noun requires capitalization and minor punctuation alignment."
              : "Both speaker diarization turns and timestamps align within 120ms with accurate code-switched transcription.",
        languageFlags: ["en", "sw", task.difficulty.toLowerCase()],
        expectedOutput: "Select verdict, quote the exact line from transcriptExcerpt, and justify your decision."
      },
      expectedAnswerJson: {
        verdict,
        riskTier: verdict === "REJECT" ? "HIGH" : verdict === "CONDITIONAL" ? "MEDIUM" : "LOW"
      }
    };
  }

  return {
    artifactJson: {
      artifactId: refId,
      type: "STRUCTURED_AUDIT",
      subject: task.title,
      payloadExcerpt:
        verdict === "REJECT"
          ? "Destination link returns HTTP 404 and the listed pricing conflicts with the official product specification sheet."
          : verdict === "CONDITIONAL"
            ? "Core details match the source record, but one optional metadata field is outdated and needs refresh."
            : "All fields, links, and policy requirements match the authoritative source record with zero discrepancies.",
      contextFlags: [category, task.difficulty.toLowerCase()],
      expectedOutput: "Select verdict, quote the exact evidence span from payloadExcerpt, and add a concise 2-3 sentence rationale."
    },
    expectedAnswerJson: {
      verdict,
      riskTier: verdict === "REJECT" ? "HIGH" : verdict === "CONDITIONAL" ? "MEDIUM" : "LOW"
    }
  };
}

async function main() {
  const tasks = await prisma.task.findMany({
    select: { id: true, title: true, category: true, difficulty: true, isGoldenCheck: true, artifactJson: true }
  });
  const missing = tasks.filter((t) => !t.artifactJson);
  console.log(`Total tasks: ${tasks.length} | Missing artifacts: ${missing.length}`);

  let updated = 0;
  for (let i = 0; i < missing.length; i++) {
    const task = missing[i];
    const { artifactJson, expectedAnswerJson } = buildArtifactForTask(task, i);
    await prisma.task.update({
      where: { id: task.id },
      data: { artifactJson, expectedAnswerJson }
    });
    updated++;
    if (updated % 200 === 0) console.log(`Backfilled ${updated}/${missing.length}...`);
  }
  console.log(`Backfill complete. Updated ${updated} tasks.`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
