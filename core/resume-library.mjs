import { randomUUID } from "node:crypto";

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

export function resumeTextFromProfile(profile = {}) {
  const parts = [];
  const push = (value) => {
    if (typeof value === "string" && value.trim()) parts.push(value);
  };
  for (const field of [
    "skills",
    "roles",
    "experience",
    "projects",
    "achievements",
  ])
    push(profile[field]);
  for (const skill of profile.skills || []) {
    if (typeof skill === "string") push(skill);
    else if (skill?.name) push(skill.name);
  }
  for (const project of profile.projects || []) {
    push(project?.name);
    push(project?.description);
    push(project?.stack);
  }
  for (const role of profile.experience || []) {
    push(role?.title);
    push(role?.company);
    push(role?.description);
    if (Array.isArray(role?.bullets)) role.bullets.forEach(push);
  }
  const structured = profile.structuredProfile || profile;
  const identity = structured.identity || {};
  push(identity.fullName);
  push(identity.summary);
  return parts.join("\n");
}

function jobKeywords(job = {}) {
  const text =
    `${job.title || ""} ${job.skills || ""} ${job.description || ""}`.toLowerCase();
  const base = new Set(
    tokens(text).filter(
      (token) =>
        token.length > 2 &&
        ![
          "and",
          "the",
          "for",
          "with",
          "you",
          "our",
          "are",
          "will",
          "role",
          "team",
          "work",
          "experience",
          "using",
          "from",
          "this",
          "that",
          "have",
          "your",
        ].includes(token),
    ),
  );
  return [...base].slice(0, 60);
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
    if (Array.isArray(project?.bullets)) project.bullets.forEach(add);
  }
  for (const role of structured.experience || profile.experience || []) {
    add(role?.title);
    add(role?.company);
    add(role?.description);
    if (Array.isArray(role?.bullets)) role.bullets.forEach(add);
  }
  for (const item of structured.achievements || profile.achievements || []) {
    if (typeof item === "string") add(item);
    else add(item?.oneLiner || item?.evidence || item?.description);
  }
  return claims;
}

/**
 * Validate that every claim/bullet in a tailored variant exists in the profile.
 * Tailoring may only select and reorder confirmed facts; it never invents.
 */
export function validateVariantClaims(variant = {}, profile = {}) {
  const claims = profileClaims(profile);
  const known = [...claims].join("\n").toLowerCase();
  const used = [...(variant.selectedBullets || []), ...(variant.skills || [])];
  const unsupported = used.filter((item) => {
    const clean = String(item || "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
    return clean && !known.includes(clean);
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
      const items = (
        Array.isArray(role.bullets)
          ? role.bullets
          : [role.description].filter(Boolean)
      )
        .map((text) => ({ text, score: scoreItem(text) }))
        .sort((a, b) => b.score - a.score);
      bullets.push(...items.map((item) => item.text));
      return {
        title: role.title || "",
        company: role.company || "",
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
