import { randomUUID } from "node:crypto";
import { createSemanticIndex } from "./semantic.mjs";

export const ROLE_FAMILIES = Object.freeze([
  "sde-backend",
  "sde-fullstack",
  "ml-engineer",
  "data-analytics",
  "ai-research",
  "intern",
  "custom",
]);

const FAMILY_KEYWORDS = {
  "sde-backend": [
    "backend",
    "api",
    "apis",
    "node",
    "nodejs",
    "express",
    "fastapi",
    "django",
    "spring",
    "postgres",
    "postgresql",
    "mysql",
    "sql",
    "redis",
    "microservices",
    "docker",
    "kubernetes",
    "distributed",
    "server",
    "rest",
    "grpc",
    "message queue",
  ],
  "sde-fullstack": [
    "fullstack",
    "full-stack",
    "react",
    "next.js",
    "nextjs",
    "frontend",
    "typescript",
    "javascript",
    "html",
    "css",
    "web",
    "ui",
    "vue",
    "angular",
  ],
  "ml-engineer": [
    "machine learning",
    "pytorch",
    "tensorflow",
    "scikit",
    "ml",
    "model",
    "inference",
    "training",
    "mlops",
    "pipeline",
    "feature",
    "nlp",
    "computer vision",
    "deep learning",
    "huggingface",
    "llm",
    "rag",
  ],
  "data-analytics": [
    "data analyst",
    "analytics",
    "pandas",
    "tableau",
    "power bi",
    "excel",
    "statistics",
    "dashboard",
    "etl",
    "spark",
    "hadoop",
    "airflow",
    "data engineering",
    "warehouse",
  ],
  "ai-research": [
    "research",
    "paper",
    "publication",
    "thesis",
    "phd",
    "experiment",
    "benchmark",
    "novel",
    "algorithm",
    "mathematics",
    "reinforcement",
  ],
  intern: ["intern", "internship", "trainee", "graduate", "fresher", "student"],
};

function tokens(text = "") {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9+#.\s-]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length > 1);
}

function phraseCount(haystack, phrase) {
  const target = String(phrase).toLowerCase();
  if (!target) return 0;
  return haystack.includes(target) ? 1 : 0;
}

export function classifyRoleFamily({ text = "", title = "" } = {}) {
  const haystack = `${title} ${text}`.toLowerCase();
  if (!haystack.trim()) return "custom";
  if (/\bintern\b|\binternship\b/.test(String(title).toLowerCase()))
    return "intern";
  let best = "custom";
  let bestScore = 0;
  for (const family of ROLE_FAMILIES) {
    if (family === "custom") continue;
    const score = (FAMILY_KEYWORDS[family] || []).reduce(
      (total, phrase) => total + phraseCount(haystack, phrase),
      0,
    );
    if (score > bestScore) {
      best = family;
      bestScore = score;
    }
  }
  return bestScore > 0 ? best : "custom";
}

function pushText(parts, value) {
  if (typeof value === "string") {
    if (value.trim()) parts.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) pushText(parts, item);
    return;
  }
  if (value && typeof value === "object") {
    for (const key of [
      "name",
      "title",
      "organization",
      "company",
      "oneLiner",
      "summary",
      "description",
      "text",
      "content",
      "stack",
      "tags",
      "bullets",
      "metrics",
      "skills",
      "technologies",
    ])
      if (value[key] !== undefined) pushText(parts, value[key]);
  }
}

export function resumeTextFromProfile(profile = {}) {
  const parts = [];
  for (const field of [
    "skills",
    "roles",
    "experience",
    "projects",
    "achievements",
    "publications",
  ])
    pushText(parts, profile[field]);
  const structured = profile.structuredProfile || profile;
  pushText(parts, structured.identity?.fullName);
  pushText(parts, structured.identity?.summary);
  pushText(parts, structured.summary);
  return parts.join("\n");
}

const KEYWORD_STOP = new Set([
  "and", "the", "for", "with", "you", "our", "are", "will", "role", "team",
  "work", "working", "experience", "using", "from", "this", "that", "have",
  "your", "job", "about", "more", "than", "also", "such", "well", "new",
  "help", "make", "need", "needs", "like", "must", "should", "would", "could",
  "company", "candidates", "candidate", "requirements", "required", "preferred",
  "benefits", "apply", "position", "opportunity", "join", "youll", "etc", "plus",
  "within", "while", "other", "others", "may", "per", "via", "one", "two",
  "three", "who", "what", "when", "where", "how", "their", "they", "them",
  "into", "all", "not", "but", "can", "has", "was", "were", "strong", "skills",
  "ability", "including", "across", "years", "year", "including", "teams",
]);

const TECH_TERMS = [
  "python", "java", "javascript", "typescript", "react", "angular", "vue",
  "node", "nodejs", "express", "fastapi", "django", "flask", "spring", "sql",
  "mysql", "postgres", "postgresql", "mongodb", "redis", "kafka", "rabbitmq",
  "docker", "kubernetes", "aws", "azure", "gcp", "linux", "git", "github",
  "gitlab", "terraform", "ansible", "jenkins", "pytorch", "tensorflow", "keras",
  "scikit", "scikit-learn", "pandas", "numpy", "matplotlib", "tableau", "excel",
  "spark", "hadoop", "airflow", "etl", "warehouse", "machine", "learning", "deep",
  "neural", "nlp", "llm", "rag", "langchain", "langgraph", "transformers",
  "huggingface", "faiss", "chromadb", "opencv", "mlflow", "mlops", "analytics",
  "backend", "frontend", "fullstack", "full-stack", "api", "apis", "rest",
  "graphql", "grpc", "microservices", "distributed", "software", "engineer",
  "developer", "security", "cloud", "devops", "testing", "playwright", "selenium",
  "agile", "scrum", "statistics", "dashboard", "inference", "training", "pipeline",
];

function jobKeywords(job = {}) {
  const title = String(job.title || "").toLowerCase();
  const skillsText = Array.isArray(job.skills)
    ? job.skills.join(" ").toLowerCase()
    : String(job.skills || "").toLowerCase();
  const description = String(job.description || "").toLowerCase().slice(0, 8000);
  const picked = new Set();
  for (const token of tokens(title))
    if (token.length > 2 && !KEYWORD_STOP.has(token)) picked.add(token);
  for (const token of tokens(skillsText))
    if (token.length > 2 && !KEYWORD_STOP.has(token)) picked.add(token);
  for (const term of TECH_TERMS) {
    if (picked.size >= 45) break;
    if (
      (skillsText && skillsText.includes(term)) ||
      description.includes(term)
    )
      picked.add(term);
  }
  // Fill with the most frequent meaningful words in the description.
  const freq = new Map();
  for (const token of tokens(description)) {
    if (token.length <= 2 || KEYWORD_STOP.has(token) || /^\d+$/.test(token)) continue;
    freq.set(token, (freq.get(token) || 0) + 1);
  }
  for (const [token, count] of [...freq.entries()].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  )) {
    if (picked.size >= 60) break;
    if (count >= 2) picked.add(token);
  }
  return [...picked].slice(0, 60);
}

/** Keyword/skill overlap score (0-100) of a resume text against a job. */
export function scoreResumeForJob({ resumeText = "", job = {} } = {}) {
  const resumeTokens = new Set(tokens(resumeText));
  const keywords = jobKeywords(job);
  if (!keywords.length) return { score: 0, matched: [], missing: [] };
  const matched = keywords.filter((keyword) => resumeTokens.has(keyword));
  const missing = keywords.filter((keyword) => !resumeTokens.has(keyword));
  const titleTokens = tokens(job.title || "").filter(
    (token) => token.length > 2,
  );
  const titleHit = titleTokens.filter((token) =>
    resumeTokens.has(token),
  ).length;
  const titleBonus = titleTokens.length
    ? (titleHit / titleTokens.length) * 20
    : 0;
  const overlap = (matched.length / keywords.length) * 80;
  const score = Math.max(0, Math.min(100, Math.round(overlap + titleBonus)));
  return { score, matched, missing: missing.slice(0, 20) };
}

/**
 * Pick the best resume (optionally with LLM judgment), and flag whether the
 * best score is below the tailoring threshold (default 70).
 */
export async function selectResumeForJob({
  job,
  resumes = [],
  threshold = 70,
  llmScore = null,
} = {}) {
  if (!resumes.length)
    return { resumeId: null, score: 0, needsTailor: true, ranked: [] };
  const ranked = [];
  for (const resume of resumes) {
    const text =
      resume.text ||
      resumeTextFromProfile(resume.profile || resume.structuredProfile || {});
    const base = scoreResumeForJob({ resumeText: text, job });
    let score = base.score;
    let llm = null;
    if (typeof llmScore === "function") {
      llm = await llmScore({ resume, job, base });
      if (Number.isFinite(llm))
        score = Math.round(base.score * 0.5 + llm * 0.5);
    }
    ranked.push({
      resumeId: resume.id,
      family: resume.roleFamily || resume.role_family || "custom",
      score,
      matched: base.matched,
      missing: base.missing,
      llm,
    });
  }
  ranked.sort((a, b) => b.score - a.score);
  const best = ranked[0];
  return {
    resumeId: best.resumeId,
    score: best.score,
    needsTailor: best.score < threshold,
    ranked,
  };
}

function profileClaims(profile = {}) {
  const claims = new Set();
  const add = (value) => {
    if (typeof value === "string" && value.trim())
      claims.add(value.replace(/\s+/g, " ").trim());
  };
  const structured = profile.structuredProfile || profile;
  for (const skill of structured.skills || profile.skills || []) {
    if (typeof skill === "string") add(skill);
    else add(skill?.name);
  }
  for (const project of structured.projects || profile.projects || []) {
    add(project?.name);
    add(project?.description);
    add(project?.oneLiner);
    add(project?.summary);
    if (Array.isArray(project?.stack)) project.stack.forEach(add);
    if (Array.isArray(project?.bullets))
      project.bullets.forEach((bullet) =>
        add(typeof bullet === "string" ? bullet : bullet?.text),
      );
  }
  for (const role of structured.experience || profile.experience || []) {
    add(role?.title);
    add(role?.organization);
    add(role?.company);
    add(role?.oneLiner);
    add(role?.summary);
    if (Array.isArray(role?.stack)) role.stack.forEach(add);
    if (Array.isArray(role?.bullets))
      role.bullets.forEach((bullet) =>
        add(typeof bullet === "string" ? bullet : bullet?.text),
      );
  }
  for (const item of structured.achievements || profile.achievements || []) {
    if (typeof item === "string") add(item);
    else {
      add(item?.name);
      add(item?.oneLiner);
      add(item?.evidence);
      add(item?.description);
    }
  }
  return claims;
}

/**
 * Validate that every claim/bullet in a tailored variant exists in the profile.
 * Tailoring may only select and reorder confirmed facts; it never invents.
 */
export function validateVariantClaims(variant = {}, profile = {}) {
  const claims = profileClaims(profile);
  const semanticIndex = createSemanticIndex();
  const known = [...claims].join("\n").toLowerCase();
  const used = [...(variant.selectedBullets || []), ...(variant.skills || [])];
  const knownClaims = [...claims];
  const unsupported = used.filter((item) => {
    const clean = String(item || "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
    if (!clean) return false;
    if (known.includes(clean)) return false;
    // Allow claims that are semantically close to a known profile fact.
    return !knownClaims.some(
      (claim) => semanticIndex.cosine(clean, String(claim).toLowerCase()) >= 0.72,
    );
  });
  return { ok: unsupported.length === 0, unsupported };
}

/**
 * Create a tailored variant by selecting/reordering confirmed skills,
 * experience bullets and projects that match the job keywords.
 */
export function createTailoredVariant({
  profile = {},
  job = {},
  baseResumeId = null,
  profileRevision = 0,
  now = new Date(),
} = {}) {
  const structured = profile.structuredProfile || profile;
  const keywords = jobKeywords(job);
  const keywordSet = new Set(keywords);
  const scoreItem = (text) =>
    tokens(text).reduce(
      (total, token) => total + (keywordSet.has(token) ? 1 : 0),
      0,
    );
  const skills = [
    ...(structured.skills || profile.skills || []).map((skill) =>
      typeof skill === "string" ? skill : skill?.name,
    ),
  ]
    .filter(Boolean)
    .map((name) => ({ name, score: scoreItem(name) }))
    .sort((a, b) => b.score - a.score)
    .map((item) => item.name);
  const bullets = [];
  const experience = (structured.experience || profile.experience || []).map(
    (role) => {
      const rawBullets = Array.isArray(role.bullets)
        ? role.bullets
        : [role.description || role.summary || role.oneLiner].filter(Boolean);
      const items = rawBullets
        .map((bullet) => {
          const text =
            typeof bullet === "string"
              ? bullet
              : bullet?.text || bullet?.summary || "";
          return { text, score: scoreItem(text) };
        })
        .filter((item) => item.text)
        .sort((a, b) => b.score - a.score);
      bullets.push(...items.map((item) => item.text));
      return {
        title: role.title || "",
        company: role.organization || role.company || "",
        bullets: items.map((item) => item.text),
      };
    },
  );
  const projects = (structured.projects || profile.projects || [])
    .map((project) => ({
      ...project,
      score: scoreItem(`${project.name || ""} ${project.description || ""}`),
    }))
    .sort((a, b) => b.score - a.score)
    .map((project) => ({
      name: project.name || "",
      description: project.description || "",
      stack: project.stack || "",
    }));
  const variant = {
    id: randomUUID(),
    parentResumeId: baseResumeId,
    jobId: job.id || null,
    jobTitle: job.title || "",
    company: job.company || "",
    roleFamily: classifyRoleFamily({
      text: resumeTextFromProfile(profile),
      title: job.title || "",
    }),
    keywords,
    skills,
    experience,
    projects,
    selectedBullets: bullets,
    profileRevision,
    createdAt: now.toISOString(),
  };
  const validation = validateVariantClaims(variant, profile);
  return {
    ...variant,
    valid: validation.ok,
    unsupportedClaims: validation.unsupported,
    diff: {
      reorderedSkills: skills.join(", "),
      selectedBullets: bullets.length,
      selectedProjects: projects.length,
    },
  };
}
