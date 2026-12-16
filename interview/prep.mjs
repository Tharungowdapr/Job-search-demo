export const INTERVIEW_ROUNDS = ["recruiter", "coding", "system_ml", "hr"];

function skillList(profile = {}) {
  return [...(profile.skills || []), ...(profile.technicalSkills || [])]
    .flat()
    .map((skill) => String(skill).trim())
    .filter(Boolean);
}

function projectStar(project = {}) {
  const name = project.name || project.title || "Project";
  return {
    title: name,
    situation:
      project.situation ||
      project.context ||
      `Built ${name}${project.oneLiner ? `: ${project.oneLiner}` : ""}.`,
    task:
      project.task ||
      project.problem ||
      `Design and ship a reliable solution using ${(project.tags || project.stack || ["the core stack"]).join(", ")}.`,
    action:
      project.action ||
      project.approach ||
      `Implemented the architecture, core features and tests${project.link ? ` (${project.link})` : ""}.`,
    result:
      project.result ||
      project.outcome ||
      `${project.metric || "Working end-to-end system with documented results"}.`,
    sourceProject: name,
  };
}

function defaultQuestions(role, company, topics) {
  return {
    recruiter: [
      `Walk me through your background for the ${role} role at ${company}.`,
      "Why this company and why this role now?",
      "What are your salary expectations and notice period?",
    ],
    coding: [
      "Solve a data-structure problem and explain time/space complexity.",
      `Write clean code using ${topics[0] || "your primary language"} with edge-case tests.`,
      "Debug a failing function and explain your reasoning out loud.",
    ],
    system_ml: [
      `Design a production component using ${topics.slice(0, 2).join(" and ") || "your main stack"}.`,
      "How would you measure quality and handle failure modes?",
      "Talk through a trade-off you made in a recent project.",
    ],
    hr: [
      "Tell me about a conflict on a team and how you handled it.",
      "Describe a time you missed a deadline. What changed after?",
      "Where do you want to grow in the next year?",
    ],
  };
}

function heuristicTopics(jd = "", profile = {}) {
  const hay = `${jd} ${skillList(profile).join(" ")}`.toLowerCase();
  const bank = [
    ["dsa", ["algorithm", "data structure", "leetcode", "complexity"]],
    ["backend", ["backend", "api", "rest", "server", "fastapi", "node"]],
    ["databases", ["sql", "postgres", "database", "index"]],
    ["system-design", ["system design", "scalable", "distributed"]],
    ["ml", ["machine learning", "pytorch", "tensorflow", "model", "llm"]],
    ["frontend", ["react", "frontend", "typescript", "css"]],
    ["testing", ["test", "quality", "ci/cd"]],
  ];
  const topics = bank
    .filter(([, keys]) => keys.some((key) => hay.includes(key)))
    .map(([topic]) => topic);
  return topics.length ? topics : ["dsa", "projects", "behavioral"];
}

/**
 * Build an interview prep pack. Optional model(prompt, schema) is injected so
 * tests can mock it. Public pages are fetched only when the owner approved.
 */
export async function buildPrepPack({
  company = "Company",
  role = "Software Engineer",
  jobDescription = "",
  profile = {},
  projects = [],
  model = null,
  approvedUrls = [],
  fetchPage = null,
  now = new Date(),
} = {}) {
  const baseTopics = heuristicTopics(jobDescription, profile);
  let llm = null;
  if (typeof model === "function") {
    try {
      llm = await model({
        task: "prep_pack",
        prompt: `Create interview prep JSON with keys topics, questions {recruiter,coding,system_ml,hr}, questionsToAsk for ${role} at ${company}. Use only these confirmed facts and do not invent.`,
        facts: {
          profile,
          projects,
          jobDescription: String(jobDescription).slice(0, 4000),
        },
      });
    } catch {
      llm = null;
    }
  }
  const topics =
    Array.isArray(llm?.topics) && llm.topics.length ? llm.topics : baseTopics;
  const questions = { ...defaultQuestions(role, company, topics) };
  for (const round of INTERVIEW_ROUNDS) {
    if (Array.isArray(llm?.questions?.[round]) && llm.questions[round].length)
      questions[round] = llm.questions[round];
  }
  const questionsToAsk =
    Array.isArray(llm?.questionsToAsk) && llm.questionsToAsk.length
      ? llm.questionsToAsk
      : [
          "What does success look like in the first 90 days?",
          "How does the team review code and ship changes?",
          "Which part of the stack would I own first?",
        ];
  const stories = (projects || []).slice(0, 5).map(projectStar);
  while (stories.length < 3 && stories.length < (projects || []).length) {
    stories.push(projectStar(projects[stories.length]));
  }
  const publicPages = [];
  if (typeof fetchPage === "function") {
    for (const url of approvedUrls.slice(0, 3)) {
      try {
        const text = await fetchPage(url);
        if (text)
          publicPages.push({ url, excerpt: String(text).slice(0, 500) });
      } catch {
        // Skip failed public page.
      }
    }
  }
  const cheatSheet = [
    `${company} — ${role}`,
    `Topics: ${topics.join(", ")}`,
    `Skills to mention: ${skillList(profile).slice(0, 8).join(", ") || "from profile"}`,
    ...stories
      .slice(0, 3)
      .map((story) => `Story: ${story.title} — ${story.result}`),
    "Ask: " + questionsToAsk.slice(0, 2).join(" | "),
  ].join("\n");
  return {
    company,
    role,
    generatedAt: now.toISOString(),
    topics,
    rounds: questions,
    questionsToAsk,
    starStories: stories,
    publicPages,
    cheatSheet,
    sources: {
      publicPages: publicPages.map((page) => page.url),
      generatedWith: llm ? "mock-or-llm" : "rules",
    },
  };
}

export function prepPackToMarkdown(pack) {
  const lines = [
    `# Interview prep: ${pack.company} — ${pack.role}`,
    "",
    "## Topics",
    ...pack.topics.map((topic) => `- ${topic}`),
    "",
    "## Likely questions",
  ];
  for (const round of INTERVIEW_ROUNDS) {
    lines.push(`### ${round}`);
    for (const question of pack.rounds[round] || [])
      lines.push(`- ${question}`);
  }
  lines.push("", "## STAR stories (confirmed projects only)");
  for (const story of pack.starStories) {
    lines.push(
      `### ${story.title}`,
      `- S: ${story.situation}`,
      `- T: ${story.task}`,
      `- A: ${story.action}`,
      `- R: ${story.result}`,
    );
  }
  lines.push(
    "",
    "## Questions to ask",
    ...pack.questionsToAsk.map((q) => `- ${q}`),
  );
  lines.push("", "## Cheat sheet", "```", pack.cheatSheet, "```");
  return lines.join("\n");
}

export function prepPackToHtml(pack) {
  const body = prepPackToMarkdown(pack)
    .split("\n")
    .map((line) => {
      if (line.startsWith("# ")) return `<h1>${escapeHtml(line.slice(2))}</h1>`;
      if (line.startsWith("## "))
        return `<h2>${escapeHtml(line.slice(3))}</h2>`;
      if (line.startsWith("### "))
        return `<h3>${escapeHtml(line.slice(4))}</h3>`;
      if (line.startsWith("- ")) return `<li>${escapeHtml(line.slice(2))}</li>`;
      return line ? `<p>${escapeHtml(line)}</p>` : "";
    })
    .join("\n");
  return `<!doctype html><html><head><meta charset="utf-8"><title>Prep pack — ${escapeHtml(pack.company)}</title>
<style>body{font-family:system-ui;max-width:760px;margin:24px auto;line-height:1.5;font-size:12px}h1{font-size:20px}h2{font-size:15px;margin-top:18px}</style>
</head><body>${body}</body></html>`;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Export PDF/DOCX-compatible artifacts. PDF is a print-ready HTML document;
 * DOCX uses an HTML-based .doc container that Word opens natively.
 */
export function exportPrepPack(pack, format = "html") {
  const base = `prep-${pack.company.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "company"}-${pack.role.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "role"}`;
  if (format === "markdown" || format === "md")
    return {
      filename: `${base}.md`,
      mime: "text/markdown",
      content: prepPackToMarkdown(pack),
    };
  if (format === "docx" || format === "doc")
    return {
      filename: `${base}.docx`,
      mime: "application/msword",
      content: prepPackToHtml(pack),
      note: "Word-compatible HTML document (.docx container not used; opens in Word).",
    };
  return {
    filename: `${base}.html`,
    mime: "text/html",
    content: prepPackToHtml(pack),
    note: "Open and print to PDF for a one-page cheat sheet.",
  };
}
