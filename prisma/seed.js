import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

const CATEGORIES = [
  {
    name: "AI Training & RLHF",
    payBase: 0.65,
    verbs: ["Rank", "Audit", "Fact-check", "Critique", "Stress-test", "Debug", "Rewrite", "Score", "Compare", "Verify", "Evaluate", "Trace", "Grade"],
    topics: [
      "side-by-side LLM reasoning answers",
      "multi-turn chatbot memory retention",
      "RAG citation grounding against PDF sources",
      "Python async code generation snippets",
      "SQL join optimization suggestions",
      "algebra and calculus step proofs",
      "safety refusal tone neutrality",
      "medical disclaimer hallucination risks",
      "financial calculation accuracy",
      "instruction-following constraint compliance",
      "JSON schema output formatting",
      "Swahili-to-English cultural nuance"
    ]
  },
  {
    name: "Computer Vision & Annotation",
    payBase: 0.42,
    verbs: ["Box", "Segment", "Trace", "Tag", "Classify", "Count", "Keypoint", "Label", "Inspect", "Track", "Extract", "Mask", "Outline"],
    topics: [
      "2D urban pedestrian bounding boxes",
      "autonomous lane semantic segmentation",
      "3D LiDAR delivery truck cuboids",
      "portrait facial landmark keypoints",
      "athlete pose skeleton joints",
      "scanned retail receipt totals",
      "blurry street sign OCR text",
      "satellite solar rooftop footprints",
      "warehouse conveyor parcel defects",
      "duplicate e-commerce product shots",
      "nighttime dashcam headlight glare",
      "agricultural crop leaf blight spots"
    ]
  },
  {
    name: "Audio, Speech & Language",
    payBase: 0.48,
    verbs: ["Transcribe", "Diarize", "Validate", "Tag", "Record", "Align", "Edit", "Classify", "Map", "Review", "Rate", "Segment", "Normalize"],
    topics: [
      "short Swahili-English code-switched clips",
      "customer support call emotion shifts",
      "noisy matatu-background voice commands",
      "podcast two-speaker timestamps",
      "wake-word pronunciation variants",
      "text-to-speech naturalness prosody",
      "machine translation idiom corrections",
      "named entity mentions in news audio",
      "medical clinic intake voice notes",
      "accent clarity across East African regions",
      "overlapping courtroom speech boundaries",
      "voice assistant intent fulfillment"
    ]
  },
  {
    name: "Search Engine & Ad Relevance",
    payBase: 0.32,
    verbs: ["Rate", "Judge", "Audit", "Score", "Verify", "Match", "Classify", "Flag", "Check", "Compare", "Evaluate", "Rank", "Validate"],
    topics: [
      "query-to-landing-page topical intent",
      "sponsored search ad usefulness",
      "autocomplete suggestion safety",
      "local Nairobi business map pins",
      "e-commerce sneaker attribute matches",
      "news headline clickbait exaggerations",
      "video feed recommendation alignment",
      "navigational vs transactional queries",
      "voice search direct-answer snippets",
      "shopping carousel price accuracy",
      "outdated opening hours on maps",
      "spelling correction query rewrites"
    ]
  },
  {
    name: "Data Entry, Research & Moderation",
    payBase: 0.38,
    verbs: ["Enrich", "Extract", "Audit", "Log", "Verify", "Digitize", "Moderate", "Clean", "Confirm", "Update", "Cross-check", "Index", "Compile"],
    topics: [
      "B2B SaaS official contact emails",
      "online store SKU weight and materials",
      "broken 404 outbound documentation links",
      "competitor retail electronics pricing",
      "restaurant menu photo items and prices",
      "community comment policy violations",
      "real estate square-footage listings",
      "upcoming local event calendar dates",
      "charity registration status records",
      "duplicate CRM company entries",
      "product warranty PDF summaries",
      "marketplace seller authenticity cues"
    ]
  },
  {
    name: "UX Testing, Surveys & Micro-Gigs",
    payBase: 0.85,
    verbs: ["Test", "Review", "Complete", "Report", "Audit", "Vote", "Evaluate", "Narrate", "Inspect", "Log", "Compare", "Survey", "Verify"],
    topics: [
      "checkout flow friction on mobile",
      "beta Android dark-mode UI glitches",
      "A/B SaaS pricing page trust cues",
      "onboarding tutorial clarity steps",
      "short-form video subtitle sync",
      "university decision-making survey",
      "brand logo recall perception poll",
      "accessibility keyboard tab navigation",
      "email spam header classification",
      "app store review sentiment tagging",
      "signup form validation error copy",
      "dashboard chart readability checks"
    ]
  },
  {
    name: "Writing, Copy & Prompting",
    payBase: 1.25,
    verbs: ["Draft", "Polish", "Rewrite", "Craft", "Refine", "Summarize", "Author", "Adapt", "Edit", "Compose", "Tighten", "Expand", "Outline"],
    topics: [
      "gold-standard AI instruction prompts",
      "high-converting SaaS hero headlines",
      "concise e-commerce product descriptions",
      "cold outreach emails with natural tone",
      "technical API quickstart micro-guides",
      "help-center FAQ troubleshooting answers",
      "A/B paid social ad hook variations",
      "executive bullet summaries of reports",
      "UX button and empty-state microcopy",
      "clear step-by-step math explanations",
      "editorial blog intro paragraphs",
      "customer apology reply templates"
    ]
  }
];

function buildTasks() {
  const tasks = [];
  for (const cat of CATEGORIES) {
    const used = new Set();
    let i = 0;
    while (used.size < 150) {
      const verb = cat.verbs[i % cat.verbs.length];
      const topic = cat.topics[Math.floor(i / cat.verbs.length) % cat.topics.length];
      const round = Math.floor(i / (cat.verbs.length * cat.topics.length));
      const tierTag = round > 0 ? ` (Set #${round + 1})` : i >= 38 ? " (Complex Edge Cases)" : i >= 22 ? " (Batch Audit)" : "";
      const title = `${verb} ${topic}${tierTag}`;
      i++;
      if (used.has(title)) continue;
      used.add(title);

      const difficulty = i % 5 === 0 ? "EXPERT" : i % 2 === 0 ? "MEDIUM" : "EASY";
      const mult = difficulty === "EXPERT" ? 2.4 : difficulty === "MEDIUM" ? 1.4 : 1.0;
      const isWriting = cat.name === "Writing, Copy & Prompting";
      const totalSlots = 40 + ((i * 13) % 180);

      tasks.push({
        category: cat.name,
        title,
        rubric: `Follow accuracy, clarity, and edge-case formatting guidelines for "${title}". Zero copy-paste filler allowed.`,
        difficulty,
        payUsd: Number((cat.payBase * mult).toFixed(2)),
        estMinutes: difficulty === "EXPERT" ? 8 : difficulty === "MEDIUM" ? 4 : 2,
        totalSlots,
        remainingSlots: Math.max(5, totalSlots - ((i * 7) % 35)),
        surgeBonusPct: i % 9 === 0 ? 25 : i % 6 === 0 ? 15 : 0,
        isGoldenCheck: i % 11 === 0,
        wordTargetMin: isWriting ? (difficulty === "EXPERT" ? 120 : 40) : null,
        wordTargetMax: isWriting ? (difficulty === "EXPERT" ? 300 : 120) : null
      });
    }
  }
  return tasks;
}

async function main() {
  const tasks = buildTasks();
  console.log(`Seeding ${tasks.length} unique tasks across 7 categories...`);
  for (const t of tasks) {
    await prisma.task.upsert({
      where: { category_title: { category: t.category, title: t.title } },
      update: {},
      create: t
    });
  }
  console.log("Seed complete.");
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
