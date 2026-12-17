// Adapted from career-ops (https://github.com/career-ops-hq/career-ops, MIT, Copyright (c) Santiago Fernandez de Valderrama) and ai-job-search (https://github.com/ai-job-search-dev/ai-job-search, MIT, Copyright (c) Mads Lorentzen and contributors). See NOTICE.md and docs/ATTRIBUTION.md.
import { jobHash } from "../core/jobs-quality.mjs";
import { classifyPay } from "../core/pay.mjs";

export const PROMPT_VERSION = "v1";
export const DEFAULT_APPLY_LINE = 4.0;

/** Extract years-of-experience requirements from JD text (jd-years style). */
export function extractYears(text = "") {
  const source = String(text || "");
  const range = source.match(
    /\b(\d{1,2})\s*(?:-|–|to)\s*(\d{1,2})\s*\+?\s*years?\b/i,
  );
  if (range)
    return { min: Number(range[1]), max: Number(range[2]), raw: range[0] };
  const plus = source.match(/\b(\d{1,2})\s*\+\s*years?\b/i);
  if (plus) return { min: Number(plus[1]), max: null, raw: plus[0] };
  const single = source.match(
    /\b(?:at least|minimum(?: of)?|min\.?)?\s*(\d{1,2})\s*years?\b/i,
  );
  if (single) return { min: Number(single[1]), max: null, raw: single[0] };
  if (
    /\b(fresher|new grad|new graduate|entry[- ]level|0[- ]2 years|graduate)\b/i.test(
      source,
    )
  )
    return { min: 0, max: 2, raw: "entry-level" };
  return { min: null, max: null, raw: "" };
}

export const ROLE_FAMILY_TERMS = {
  "sde-backend": [
    "backend",
    "back-end",
    "api",
    "server",
    "platform",
    "software engineer",
    "swe",
    "python",
    "java",
    "node",
    "golang",
  ],
  "sde-fullstack": [
    "fullstack",
    "full-stack",
    "software engineer",
    "web developer",
    "react",
    "node",
  ],
  "ml-engineer": [
    "machine learning",
    "ml engineer",
    "ai engineer",
    "ai ml engineer",
    "ai/ml engineer",
    "aiml engineer",
    "mlops",
    "data scientist",
    "llm",
    "genai",
    "generative ai",
    "deep learning",
  ],
  "data-analytics": [
    "data analyst",
    "analytics",
    "data engineer",
    "business intelligence",
    "sql",
    "tableau",
  ],
  "ai-research": [
    "research engineer",
    "research scientist",
    "ai research",
    "nlp",
  ],
  intern: ["intern", "internship", "trainee", "graduate", "new grad"],
};

export function profileSkills(profile = {}) {
  return [
    ...(profile.skills || []),
    ...(profile.technicalSkills || []),
    ...(profile.skillsList || []),
  ]
    .flat()
    .map((skill) => String(skill).trim().toLowerCase())
    .filter(Boolean);
}

export function profileYears(profile = {}) {
  const value = Number(
    profile.yearsExperience ??
      profile.totalExperienceYears ??
      profile.experience?.years ??
      0,
  );
  return Number.isFinite(value) ? value : 0;
}

const EMPLOYMENT_PATTERNS = [
  ["internship", /\b(intern|internship|trainee)\b/i],
  ["part-time", /\bpart[- ]?time\b/i],
  ["contract", /\b(contract|contractor|fixed[- ]term)\b/i],
  ["freelance", /\bfreelanc(?:e|er)\b/i],
  ["full-time", /\b(full[- ]?time|permanent)\b/i],
];

/** Work out the employment type words from the job fields and its text. */
export function detectEmploymentTypes(job = {}) {
  const text = `${job.employmentType || ""}\n${job.title || ""}`;
  const found = new Set();
  for (const [type, pattern] of EMPLOYMENT_PATTERNS)
    if (pattern.test(text)) found.add(type);
  return [...found];
}

/**
 * Zero-token triage: rule-based 0-100 score from title, skills, location,
 * seniority/years, pay floor and batch year. No LLM call.
 */
export function triageJob(job = {}, profile = {}, settings = {}) {
  const title = String(job.title || "");
  const text = `${title}\n${job.description || ""}`.toLowerCase();
  const reasons = [];
  let score = 0;
  const families =
    profile.preferences?.roleFamilies || profile.roleFamilies || [];
  let familyMatch = null;
  for (const family of families) {
    const terms = ROLE_FAMILY_TERMS[family] || [family];
    const matched = terms.filter((term) => text.includes(term));
    if (matched.length) {
      familyMatch = { family, matched };
      break;
    }
  }
  if (familyMatch) {
    score += 30;
    reasons.push(
      `role family ${familyMatch.family} matches (${familyMatch.matched.slice(0, 2).join(", ")})`,
    );
  } else if (!families.length) {
    score += 15;
    reasons.push("no role families set; neutral title score");
  } else {
    reasons.push("title does not match chosen role families");
  }
  const skills = profileSkills(profile);
  const matchedSkills = skills.filter(
    (skill) => skill.length > 1 && text.includes(skill),
  );
  const skillScore = skills.length
    ? Math.min(
        25,
        Math.round((matchedSkills.length / Math.min(skills.length, 6)) * 25),
      )
    : 10;
  score += skillScore;
  if (matchedSkills.length)
    reasons.push(`skills overlap: ${matchedSkills.slice(0, 4).join(", ")}`);
  const years = extractYears(`${title}\n${job.description || ""}`);
  const mine = profileYears(profile);
  const rawMaxYears = profile.preferences?.maxYearsExperience;
  const maxYears =
    rawMaxYears === null || rawMaxYears === undefined || rawMaxYears === ""
      ? null
      : Number(rawMaxYears);
  if (years.min != null) {
    if (maxYears != null && Number.isFinite(maxYears) && years.min > maxYears) {
      score -= 25;
      reasons.push(`asks ${years.min}+ years; your limit is ${maxYears}`);
    } else if (
      mine + 1 >= years.min &&
      (years.max == null || mine <= years.max + 2)
    ) {
      score += 15;
      reasons.push(`experience fits (${years.raw}; profile ${mine} years)`);
    } else if (mine < years.min) {
      score -= 20;
      reasons.push(`needs ${years.min}+ years; profile has ${mine}`);
    }
  } else {
    score += 8;
  }
  const wantedTypes = Array.isArray(profile.preferences?.employmentTypes)
    ? profile.preferences.employmentTypes.filter(Boolean)
    : [];
  if (wantedTypes.length) {
    const jobTypes = detectEmploymentTypes(job);
    if (
      jobTypes.length &&
      !jobTypes.some((type) => wantedTypes.includes(type))
    ) {
      score -= 20;
      reasons.push(
        `employment type ${jobTypes.join("/")} is not in your choices`,
      );
    }
  }
  const loc =
    `${job.location || ""} ${job.remote ? "remote" : ""}`.toLowerCase();
  const wantsIndia =
    profile.preferences?.locations?.some((place) =>
      /india|bengaluru|bangalore|remote/i.test(place),
    ) ?? true;
  if (
    job.indiaRemote ||
    /india|bengaluru|bangalore|hyderabad|pune|chennai|mumbai|remote/.test(loc)
  ) {
    score += 12;
    reasons.push("location or remote is India-friendly");
  } else if (wantsIndia) {
    score -= 10;
    reasons.push("location may not be India-friendly");
  }
  const pay = classifyPay(job, settings);
  const isInternship = /\b(intern|internship|trainee|stipend)\b/i.test(text);
  if (isInternship && mine <= 1) {
    score += 8;
    reasons.push("internship/stipend pay accepted for entry-level profile");
  } else if (pay.status === "below_floor") {
    score -= 15;
    reasons.push("pay below floor");
  } else if (pay.status === "ok") {
    score += 8;
    reasons.push("pay above floor");
  }
  const batchYear = profile.preferences?.batchYear || profile.batchYear;
  const yearMention =
    text.match(/\b(20\d{2})\s+(?:batch|passouts?|graduates?)\b/i) ||
    text.match(/\b(?:batch|graduating)\D{0,10}(20\d{2})\b/i);
  if (batchYear && yearMention && yearMention[1] !== String(batchYear)) {
    score -= 15;
    reasons.push(`targets ${yearMention[1]} batch; profile is ${batchYear}`);
  }
  if (
    /\b(senior|staff|principal|lead|manager|architect)\b/i.test(title) &&
    mine < 4
  ) {
    score -= 15;
    reasons.push("senior title for early-career profile");
  }
  if (job.guard?.verdict === "suspicious") {
    score -= 10;
    reasons.push("posting flagged suspicious by posting guard");
  }
  return {
    score: Math.max(0, Math.min(100, Math.round(score))),
    reasons,
    years,
    familyMatch,
    matchedSkills,
    zeroTokens: true,
  };
}

/** Pre-score gate: only the top slice goes to the LLM. */
export function preScoreGate({
  jobs = [],
  profile = {},
  settings = {},
  topSlice = 20,
} = {}) {
  const scored = jobs.map((job) => {
    const triage = triageJob(job, profile, settings);
    return { job, triage };
  });
  const threshold = Number(settings.triageThreshold ?? 35);
  const eligible = scored
    .filter(
      (item) =>
        item.triage.score >= threshold && item.job.guard?.verdict !== "blocked",
    )
    .sort((a, b) => b.triage.score - a.triage.score);
  const shortlist = eligible.slice(0, topSlice);
  return {
    shortlist: shortlist.map((item) => ({ ...item.job, triage: item.triage })),
    skipped: scored
      .filter((item) => !shortlist.includes(item))
      .map((item) => ({ id: item.job.id, triage: item.triage })),
    total: jobs.length,
    shortlisted: shortlist.length,
    callsSaved: jobs.length - shortlist.length,
    savedPercent: jobs.length
      ? Math.round(((jobs.length - shortlist.length) / jobs.length) * 100)
      : 0,
  };
}

export function evaluationCacheKey({
  job = {},
  profileVersion = 1,
  model = "local",
  promptVersion = PROMPT_VERSION,
} = {}) {
  return `${jobHash(job)}:${profileVersion}:${model}:${promptVersion}`;
}

export function createEvaluationCache({ max = 5000 } = {}) {
  const map = new Map();
  return {
    get(key) {
      const hit = map.get(key);
      if (!hit) return null;
      map.delete(key);
      map.set(key, hit); // LRU touch
      return hit;
    },
    set(key, value) {
      map.set(key, value);
      if (map.size > max) map.delete(map.keys().next().value);
      return value;
    },
    size() {
      return map.size;
    },
    clear() {
      map.clear();
    },
  };
}

export const SPEND_TIERS = Object.freeze({
  economy: {
    provider: "local",
    model: "llama3.2:3b",
    label: "Economy (local Ollama small model)",
  },
  standard: {
    provider: "local",
    model: "qwen2.5:7b-instruct",
    label: "Standard (local 7-8B)",
  },
  premium: {
    provider: "cloud",
    model: "strong",
    label: "Premium (strong cloud model)",
  },
});

export function spendTierRoute(tier = "economy", settings = {}) {
  const chosen = SPEND_TIERS[tier] || SPEND_TIERS.economy;
  const override = settings.spendTiers?.[tier];
  return {
    tier: SPEND_TIERS[tier] ? tier : "economy",
    ...chosen,
    ...(override || {}),
  };
}

/** Advisory calibration after >=30 resolved applications. */
export function calibrate({ data = {}, now = new Date() } = {}) {
  const resolved = (data.applications || []).filter((app) =>
    ["replied", "interview", "offer", "rejected", "closed"].includes(app.state),
  );
  const base = {
    resolvedCount: resolved.length,
    ready: resolved.length >= 30,
    advisoryOnly: true,
    bands: [],
    recommendation: null,
    generatedAt: now.toISOString(),
  };
  if (!base.ready) return base;
  const bands = {};
  for (const app of resolved) {
    const score = Number(
      app.job?.score ??
        (data.jobs || []).find((job) => job.id === app.jobId)?.score ??
        0,
    );
    const band =
      score >= 80
        ? "80-100"
        : score >= 70
          ? "70-79"
          : score >= 60
            ? "60-69"
            : "<60";
    bands[band] = bands[band] || { band, total: 0, positive: 0 };
    bands[band].total += 1;
    if (["replied", "interview", "offer"].includes(app.state))
      bands[band].positive += 1;
  }
  base.bands = Object.values(bands).map((item) => ({
    ...item,
    rate: Math.round((item.positive / item.total) * 100),
  }));
  const low = base.bands.find((item) => item.band === "<60");
  const high = base.bands.find((item) => item.band === "80-100");
  if (
    low &&
    high &&
    low.total >= 8 &&
    high.total >= 5 &&
    low.rate < high.rate / 2
  )
    base.recommendation = `Scores below 60 reply at ${low.rate}% vs ${high.rate}% for 80+. Consider raising the threshold.`;
  return base;
}
