// Prepare hub logic: skill demand from the owner's saved job descriptions,
// evidence matching against the profile, gap prioritization and a study plan.
// Baseline skills and free study resources live in seed/*.json and fall back to
// the built-in lists if the seed files are missing.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SEED_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "seed",
);
function readSeed(name) {
  try {
    return JSON.parse(fs.readFileSync(path.join(SEED_DIR, name), "utf8"));
  } catch {
    return null;
  }
}
const SEED_BASELINES = readSeed("role-baselines.json") || {};
const SEED_RESOURCES = readSeed("resources.json") || {};

/** Free study resource for a skill, from seed/resources.json. */
export function resourceFor(skill = "") {
  const entry = SEED_RESOURCES[String(skill).toLowerCase()];
  if (!entry || !entry.url) return null;
  return { label: entry.label || String(skill), url: entry.url };
}

export const SKILL_BANK = Object.freeze([
  { name: "python", category: "Languages" },
  { name: "java", category: "Languages" },
  { name: "javascript", category: "Languages" },
  { name: "typescript", category: "Languages" },
  { name: "c++", category: "Languages" },
  { name: "go", category: "Languages" },
  { name: "sql", category: "Languages" },
  { name: "data structures", category: "DSA" },
  { name: "algorithms", category: "DSA" },
  { name: "dynamic programming", category: "DSA" },
  { name: "graphs", category: "DSA" },
  { name: "rest", category: "Backend" },
  { name: "fastapi", category: "Backend" },
  { name: "django", category: "Backend" },
  { name: "flask", category: "Backend" },
  { name: "node", category: "Backend" },
  { name: "express", category: "Backend" },
  { name: "microservices", category: "Backend" },
  { name: "graphql", category: "Backend" },
  { name: "postgres", category: "Databases" },
  { name: "mysql", category: "Databases" },
  { name: "mongodb", category: "Databases" },
  { name: "redis", category: "Databases" },
  { name: "machine learning", category: "ML" },
  { name: "deep learning", category: "ML" },
  { name: "pytorch", category: "ML" },
  { name: "tensorflow", category: "ML" },
  { name: "scikit-learn", category: "ML" },
  { name: "nlp", category: "ML" },
  { name: "computer vision", category: "ML" },
  { name: "llm", category: "ML" },
  { name: "rag", category: "ML" },
  { name: "docker", category: "MLOps" },
  { name: "kubernetes", category: "MLOps" },
  { name: "mlflow", category: "MLOps" },
  { name: "airflow", category: "MLOps" },
  { name: "ci/cd", category: "MLOps" },
  { name: "aws", category: "Cloud" },
  { name: "azure", category: "Cloud" },
  { name: "gcp", category: "Cloud" },
  { name: "git", category: "Tools" },
  { name: "linux", category: "Tools" },
  { name: "testing", category: "Tools" },
  { name: "communication", category: "Soft skills" },
  { name: "teamwork", category: "Soft skills" },
]);

export const ROLE_FAMILIES = Object.freeze([
  "ml-engineer",
  "sde-backend",
  "sde-fullstack",
  "data-analytics",
  "ai-research",
  "intern",
]);

const ROLE_ALIASES = [
  [/machine learning|\bml\b|\bai\b|aiml|artificial intelligence|applied scientist/, "ml-engineer"],
  [/full[- ]?stack|front[- ]?end|web developer/, "sde-fullstack"],
  [/data (?:analyst|analytics|engineer|science|scientist)|\banalytics\b|business intelligence/, "data-analytics"],
  [/research/, "ai-research"],
  [/\bintern(?:ship)?\b|trainee/, "intern"],
  [/back[- ]?end|software engineer|\bsde\b|\bswe\b|developer|programmer/, "sde-backend"],
];

/** Map saved role labels (for example "software engineer") to a family id. */
export function canonicalRoleFamily(role = "") {
  const value = String(role || "").trim().toLowerCase();
  if (!value) return "";
  if (ROLE_FAMILIES.includes(value)) return value;
  for (const [pattern, id] of ROLE_ALIASES)
    if (pattern.test(value)) return id;
  return "";
}

const BASELINE = Object.freeze({
  "ml-engineer": ["python", "machine learning", "pytorch", "sql", "docker", "git", "nlp", "llm"],
  "sde-backend": ["python", "sql", "rest", "fastapi", "postgres", "docker", "git", "data structures", "algorithms"],
  "sde-fullstack": ["javascript", "typescript", "react", "node", "sql", "git", "rest"],
  "data-analytics": ["python", "sql", "pandas", "machine learning", "communication"],
  "ai-research": ["python", "pytorch", "machine learning", "deep learning", "nlp"],
  "intern": ["python", "data structures", "algorithms", "git", "communication"],
});

function profilesSkills(profile = {}) {
  const structured = profile.structuredProfile || profile;
  const list = [];
  for (const skill of structured.skills || profile.skills || []) {
    if (typeof skill === "string" && skill.trim()) list.push(skill.trim());
    else if (skill?.name) list.push(String(skill.name).trim());
  }
  return [...new Set(list)];
}

function profileEvidence(profile = {}, skill) {
  const structured = profile.structuredProfile || profile;
  const needle = String(skill).toLowerCase();
  for (const project of structured.projects || profile.projects || []) {
    const hay = [
      project.name,
      project.description,
      project.oneLiner,
      ...(project.bullets || []),
      ...(project.tags || []),
      ...(project.stack || []),
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    if (hay.includes(needle))
      return { proven: true, quote: `Project: ${project.name || "project"}` };
  }
  for (const role of structured.experience || profile.experience || []) {
    const hay = [role.title, role.company, role.description, ...(role.bullets || [])]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    if (hay.includes(needle))
      return { proven: true, quote: `Experience: ${role.title || "role"}${role.company ? ` at ${role.company}` : ""}` };
  }
  for (const item of structured.achievements || profile.achievements || []) {
    const hay = typeof item === "string" ? item : `${item.oneLiner || item.description || item.evidence || ""}`;
    if (hay.toLowerCase().includes(needle))
      return { proven: true, quote: `Achievement: ${String(hay).slice(0, 80)}` };
  }
  return { proven: false, quote: "" };
}

function skillLevel(profile, skill) {
  const listed = profilesSkills(profile).some(
    (item) => item.toLowerCase() === String(skill).toLowerCase(),
  );
  const evidence = profileEvidence(profile, skill);
  if (evidence.proven) return { level: "Proven", evidence: evidence.quote };
  if (listed) return { level: "Listed", evidence: "" };
  return { level: "Missing", evidence: "" };
}

function jobHay(job = {}) {
  return `${job.title || ""}\n${job.description || ""}`.toLowerCase();
}

function jobMatchesRole(job, role) {
  if (!role) return true;
  const title = String(job.title || "").toLowerCase();
  const map = {
    "ml-engineer": /(machine learning|\bml\b|\bai\b|deep learning|llm|nlp|computer vision|applied scientist)/,
    "sde-backend": /(backend|back-end|server|api|software engineer|\bsde\b|developer)/,
    "sde-fullstack": /(full[- ]?stack|frontend|front-end|web developer)/,
    "data-analytics": /(data|analytics|business intelligence)/,
    "ai-research": /(research|scientist|ai|ml)/,
    intern: /(intern|internship|trainee)/,
  };
  const re = map[role];
  return re ? re.test(title) || re.test(jobHay(job).slice(0, 400)) : true;
}

/** Count skill mentions across the owner's matched job descriptions. */
export function aggregateRoleSkills({
  jobs = [],
  role = "",
  days = 90,
  now = new Date(),
  profile = {},
  threshold = 0.25,
} = {}) {
  const family = canonicalRoleFamily(role) || role;
  const cutoff = now.getTime() - Number(days) * 86_400_000;
  const relevant = jobs.filter((job) => {
    if (job.demo || job.prefFiltered) return false;
    if (job.status === "skipped" || job.status === "rejected") return false;
    const stamp = new Date(job.firstSeenAt || job.postedAt || 0).getTime();
    if (Number.isFinite(stamp) && stamp && stamp < cutoff) return false;
    return jobMatchesRole(job, family);
  });
  const total = relevant.length;
  const demand = new Map();
  for (const job of relevant) {
    const hay = jobHay(job);
    for (const skill of SKILL_BANK) {
      if (hay.includes(skill.name)) {
        const key = skill.name;
        demand.set(key, (demand.get(key) || 0) + 1);
      }
    }
  }
  const baseline = [
    ...new Set([
      ...(BASELINE[family] || []),
      ...(Array.isArray(SEED_BASELINES[family]) ? SEED_BASELINES[family] : []),
    ]),
  ];
  const rows = [];
  for (const skill of SKILL_BANK) {
    const count = demand.get(skill.name) || 0;
    const inBaseline = baseline.includes(skill.name);
    if (!count && !inBaseline) continue;
    const share = total ? count / total : 0;
    if (!inBaseline && share < threshold) continue;
    const lvl = skillLevel(profile, skill.name);
    rows.push({
      name: skill.name,
      category: skill.category,
      count,
      total,
      share: Math.round(share * 100),
      source: count >= (total ? 1 : 99) && count > 0 ? "your jobs" : "baseline",
      baseline: inBaseline,
      level: lvl.level,
      evidence: lvl.evidence,
      resource: resourceFor(skill.name),
      importance: Math.round((share * 100 + (inBaseline ? 20 : 0)) * 10) / 10,
    });
  }
  if (!rows.length && total) {
    // Unknown role name: keep the most requested skills so the page is not empty.
    for (const [name, count] of [...demand.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15)) {
      const skill = SKILL_BANK.find((item) => item.name === name);
      if (!skill) continue;
      const share = count / total;
      const lvl = skillLevel(profile, name);
      rows.push({
        name,
        category: skill.category,
        count,
        total,
        share: Math.round(share * 100),
        source: "your jobs",
        baseline: false,
        level: lvl.level,
        evidence: lvl.evidence,
        resource: resourceFor(name),
        importance: Math.round(share * 100 * 10) / 10,
      });
    }
  }
  rows.sort((a, b) => b.importance - a.importance || a.name.localeCompare(b.name));
  const levels = rows.reduce(
    (acc, row) => {
      acc[row.level] = (acc[row.level] || 0) + 1;
      return acc;
    },
    { Proven: 0, Listed: 0, Missing: 0 },
  );
  const coverage = rows.length
    ? Math.round(((levels.Proven + levels.Listed * 0.5) / rows.length) * 100)
    : 0;
  return {
    role,
    days,
    total,
    rows,
    coverage,
    levels,
    basedOn: total,
  };
}

/** Prioritized gaps: demand x missing level. */
export function computeGaps(skills = { rows: [] }) {
  return skills.rows
    .filter((row) => row.level !== "Proven")
    .map((row) => {
      const factor = row.level === "Missing" ? 1 : 0.5;
      const score = row.importance * factor;
      return {
        ...row,
        priority: Math.round(score * 10) / 10,
        why: row.count
          ? `Asked in ${row.count} of ${row.total} jobs`
          : "Common baseline skill for this role",
      };
    })
    .sort((a, b) => b.priority - a.priority);
}

/** Build a weekly plan that respects study hours per day. */
export function buildStudyPlan({
  gaps = [],
  minutesPerDay = 60,
  days = 7,
  startDate = new Date(),
  topicsPerDay = 1,
} = {}) {
  const daily = Math.max(15, Math.min(480, Number(minutesPerDay) || 60));
  const plan = [];
  let index = 0;
  const start = new Date(startDate);
  start.setUTCHours(0, 0, 0, 0);
  for (let d = 0; d < Math.max(1, Number(days) || 7); d += 1) {
    const day = new Date(start.getTime() + d * 86_400_000);
    const picked = [];
    for (let i = 0; i < topicsPerDay && index < gaps.length; i += 1) {
      picked.push(gaps[index]);
      index += 1;
    }
    if (picked.length) plan.push({ date: day.toISOString().slice(0, 10), minutes: daily, topics: picked });
  }
  return { minutesPerDay: daily, plan, covered: index };
}

export function roleFamiliesFor(data = {}) {
  const prefs = data?.structuredProfile?.preferences || {};
  const families = new Set();
  for (const value of Array.isArray(prefs.roleFamilies) ? prefs.roleFamilies : []) {
    const id = canonicalRoleFamily(value);
    if (id) families.add(id);
  }
  jobsList(data)
    .filter((job) =>
      ["approved", "applied"].includes(String(job.status || "")) ||
      (data.applications || []).some((app) => app.jobId === job.id),
    )
    .forEach((job) => {
      const title = String(job.title || "").toLowerCase();
      if (/(machine learning|\bml\b|\bai\b)/.test(title)) families.add("ml-engineer");
      else if (/(backend|api|server)/.test(title)) families.add("sde-backend");
      else if (/(full[- ]?stack|frontend)/.test(title)) families.add("sde-fullstack");
      else if (/(data|analytics)/.test(title)) families.add("data-analytics");
      else if (/intern/.test(title)) families.add("intern");
      else families.add("sde-backend");
    });
  if (!families.size) families.add("ml-engineer");
  return [...families];
}

function jobsList(data = {}) {
  return Array.isArray(data.jobs) ? data.jobs : [];
}

/** Interviews/tests from calendar events, applications and manual entries. */
export function listInterviews(data = {}, now = new Date()) {
  const out = [];
  const seen = new Set();
  for (const event of data.calendarEvents || []) {
    if (event.kind === "study") continue;
    const title = String(event.title || event.summary || "Event");
    if (/^Interview practice:/i.test(title)) continue;
    const start = event.start || event.startTime;
    if (!start || new Date(start).getTime() < now.getTime() - 86_400_000) continue;
    if (!/(interview|assessment|test|deadline|oa)/i.test(title)) continue;
    const key = `${title}|${start}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const derivedCompany =
      event.company ||
      (title.includes("-") ? title.split(/[-–—:]/).slice(1).join("-").trim() : "");
    out.push({
      id: event.id || key,
      company: derivedCompany,
      role: event.role || title,
      round: /technical|system|ml/i.test(title)
        ? "Technical"
        : /hr|behavi/i.test(title)
          ? "HR"
          : /assessment|test|oa/i.test(title)
            ? "Assessment"
            : "Interview",
      at: start,
      title,
      source: "calendar",
    });
  }
  for (const app of data.applications || []) {
    const state = String(app.state || app.stage || "").toLowerCase();
    if (!["interview", "assessment", "oa", "test"].includes(state)) continue;
    const at = app.interviewAt || app.scheduledAt || app.updatedAt;
    if (!at) continue;
    const key = `${app.jobTitle || app.role}|${at}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: `app-${app.id}`,
      company: app.company || "",
      role: app.jobTitle || app.role || "Role",
      round: state === "interview" ? "Interview" : "Assessment",
      at,
      title: `${app.jobTitle || app.role || "Role"} at ${app.company || "Company"}`,
      source: "application",
      applicationId: app.id,
    });
  }
  for (const item of data.interviews || []) {
    const key = `${item.title || item.role}|${item.at || item.date}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: item.id || key,
      company: item.company || "",
      role: item.role || "",
      round: item.round || "Interview",
      at: item.at || item.date,
      title: item.title || `${item.round || "Interview"} · ${item.company || ""}`,
      source: "manual",
      note: item.note || "",
    });
  }
  out.sort((a, b) => new Date(a.at) - new Date(b.at));
  return out;
}
