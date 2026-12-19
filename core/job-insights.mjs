// Normalized job fields for cards: location chips, pay, fresher fit,
// employment type, apply method, and the "why this rank" breakdown.
// Pure functions: safe to import from tests and from the scanner.
import {
  annualizePay,
  convertToInr,
  normalizeLocationDetailed,
  seniorityCheck,
} from "./match.mjs";
import { semanticScore } from "./semantic.mjs";

// FX table date. Update this date when the rates below change.
export const FX_DATE = "2026-12-18";
export const FX_RATES = Object.freeze({ INR: 1, USD: 83, EUR: 90, GBP: 105 });

const FRESHER_RE =
  /\b(fresher|new grad|new graduate|entry[- ]?level|junior|jr\.?|intern|internship|trainee|graduate|0\s*[-–]\s*[12]\s*years?|0\s*to\s*[12]\s*years?|batch of 20\d\d|20\d\d batch|final year)\b/i;
const INTERN_RE = /\b(intern|internship)\b/i;

function locationScopeText(job) {
  const raw = `${job.location || ""} ${job.remote ? "remote" : ""}`.trim();
  const loc = normalizeLocationDetailed(job.location || "", job.remote ? "remote" : "");
  if (loc.remote === "none") {
    if (/hybrid/i.test(raw)) return { key: "hybrid", label: "Hybrid" };
    if (!raw) return { key: "unclear", label: "Location unclear" };
    return { key: "onsite", label: "On-site" };
  }
  if (loc.remote === "worldwide")
    return { key: "remote-worldwide", label: "Remote (worldwide)" };
  if (loc.remote === "country") {
    const scope = (loc.countries || []).slice(0, 2).join("/");
    return {
      key: "remote-country",
      label: scope ? `Remote (${scope})` : "Remote (country-limited)",
    };
  }
  if (loc.remote === "unknown")
    return { key: "unclear", label: "Location unclear" };
  return { key: "unclear", label: "Location unclear" };
}

export function locationChips(job = {}) {
  const scope = locationScopeText(job);
  const chips = [scope.label];
  const loc = normalizeLocationDetailed(job.location || "", job.remote ? "remote" : "");
  if (scope.key.startsWith("remote") && loc.countries?.length)
    chips.push(loc.countries.slice(0, 2).join(", "));
  if (loc.onsiteHybrid && scope.key !== "hybrid") chips.push("Hybrid");
  return {
    chips,
    key: scope.key,
    countries: loc.countries || [],
    cities: loc.cities || [],
    text: String(job.location || "").trim() || scope.label,
  };
}

export function payInsight(job = {}, preferences = {}) {
  const original = String(
    job.salaryText || job.compensation || job.pay || "",
  ).trim();
  const parsed = annualizePay(original);
  if (!parsed) {
    return {
      original,
      listed: false,
      label: "Pay not listed",
      target: "unknown",
      fxDate: FX_DATE,
    };
  }
  const stipend = parsed.period === "month" && INTERN_RE.test(
    `${job.title || ""} ${job.employmentType || ""} ${original}`,
  );
  const annualInr = Math.round(
    convertToInr(parsed.annual, parsed.currency, FX_RATES),
  );
  const currency = parsed.currency || "INR";
  let target = "unknown";
  const regions = Array.isArray(preferences.regions) ? preferences.regions : [];
  const loc = normalizeLocationDetailed(job.location || "", job.remote ? "remote" : "");
  const matched = regions.filter(
    (region) =>
      region.enabled !== false &&
      ((region.countries || []).some((c) => (loc.countries || []).includes(c)) ||
        !loc.countries.length),
  );
  const floor = matched[0]?.minPay;
  if (floor && Number.isFinite(Number(floor.amount))) {
    let floorAnnual = Number(floor.amount);
    if (floor.period === "month") floorAnnual *= 12;
    const floorInr =
      floorAnnual * (FX_RATES[String(floor.currency || "INR").toUpperCase()] || 1);
    target = annualInr >= floorInr ? "meets" : "below";
  }
  return {
    original,
    listed: true,
    currency,
    period: parsed.period,
    amount: parsed.amount,
    annualInr,
    stipend,
    label: `${original}${stipend ? " (stipend)" : ""}`,
    normalized: `≈ ₹${Math.round(annualInr / 1000)}k / year${stipend ? " (stipend)" : ""}`,
    target,
    fxDate: FX_DATE,
  };
}

const BATCH_RE = /batch of (\d{4})|(\d{4})\s*batch|graduat\w*\s*(?:in\s*)?(\d{4})/i;

export function fresherFit(job = {}, preferences = {}) {
  const text = `${job.title || ""}\n${job.description || ""}`;
  const lower = text.toLowerCase();
  const fresherMention = lower.match(FRESHER_RE);
  const years = seniorityCheck(
    job.title || "",
    job.description || "",
    preferences.maxYearsExperience ?? null,
    preferences.batchYear || "",
  );
  const yearsMatch = lower.match(/(\d+)\s*[-–to]+\s*(\d+)\s*years?/i);
  const plusYears = lower.match(/(\d+)\+?\s*years?/i);
  const minYears = yearsMatch
    ? Number(yearsMatch[1])
    : plusYears
      ? Number(plusYears[1])
      : null;
  const batch = text.match(BATCH_RE);
  const postedBatch = batch?.[1] || batch?.[2] || batch?.[3] || null;
  const batchMismatch = Boolean(
    postedBatch &&
      preferences.batchYear &&
      String(postedBatch) !== String(preferences.batchYear),
  );
  // Evidence snippet around the fresher mention or years phrase.
  let evidence = "";
  if (fresherMention) {
    const idx = lower.search(FRESHER_RE);
    evidence = text.slice(Math.max(0, idx - 40), idx + 80).replace(/\s+/g, " ").trim();
  } else if (minYears != null) {
    const m = lower.match(/(\d+)\s*[-–to]+\s*(\d+)\s*years?|(\d+)\+?\s*years?/i);
    if (m?.index != null)
      evidence = text.slice(Math.max(0, m.index - 40), m.index + 60).replace(/\s+/g, " ").trim();
  }
  if (fresherMention && !/senior|staff|principal/i.test(job.title || ""))
    return {
      badge: "Fresher-friendly",
      tone: "green",
      years: minYears,
      evidence,
      batchMismatch,
      postedBatch,
    };
  if (minYears != null && minYears >= 2 && !fresherMention)
    return {
      badge: `Needs ${minYears}+ years`,
      tone: "amber",
      years: minYears,
      evidence,
      batchMismatch,
      postedBatch,
    };
  if (years.reasons.includes("experience_too_high") || minYears != null)
    return {
      badge: minYears != null ? `Needs ${minYears}+ years` : "Not stated",
      tone: "amber",
      years: minYears,
      evidence,
      batchMismatch,
      postedBatch,
    };
  return {
    badge: "Not stated",
    tone: "",
    years: minYears,
    evidence,
    batchMismatch,
    postedBatch,
  };
}

export function employmentTypeOf(job = {}) {
  const text = `${job.employmentType || ""} ${job.title || ""}`.toLowerCase();
  if (/intern/.test(text)) return "Internship";
  if (/part[- ]?time/.test(text)) return "Part-time";
  if (/contract|contractor|fixed[- ]?term/.test(text)) return "Contract";
  if (/freelanc/.test(text)) return "Freelance";
  if (/full[- ]?time|permanent/.test(text)) return "Full-time";
  return job.employmentType || "Not stated";
}

export function postedAge(job = {}, now = new Date()) {
  const stamp = job.postedAt || job.firstSeenAt;
  if (!stamp) return { days: null, label: "Date unknown" };
  const at = new Date(stamp).getTime();
  if (!Number.isFinite(at)) return { days: null, label: "Date unknown" };
  const days = Math.max(0, Math.floor((now.getTime() - at) / 86_400_000));
  const label =
    days <= 0 ? "Today" : days === 1 ? "1 day ago" : `${days} days ago`;
  return { days, label };
}

export function applyMethodOf(job = {}, settings = {}) {
  const ats = String(job.ats || job.source || "").toLowerCase();
  const isAutoAts = ["greenhouse", "lever", "ashby"].includes(ats);
  if (isAutoAts && settings.autoSubmitApproved !== true)
    return { key: "manual", label: "Apply manually" };
  if (isAutoAts) return { key: "auto", label: "Auto-apply" };
  if (["workable", "generic", "smartrecruiters", "recruitee", "breezy"].includes(ats))
    return { key: "assisted", label: "Assisted" };
  return { key: "manual", label: "Apply manually" };
}

const SKILL_WORDS = [
  "python", "java", "javascript", "typescript", "c++", "go", "rust", "sql",
  "react", "node", "nodejs", "fastapi", "django", "flask", "spring", "express",
  "pytorch", "tensorflow", "scikit-learn", "pandas", "numpy", "llm", "nlp",
  "machine learning", "deep learning", "docker", "kubernetes", "aws", "azure",
  "gcp", "linux", "git", "redis", "postgres", "postgresql", "mysql", "mongodb",
  "kafka", "spark", "hadoop", "airflow", "mlops", "rest", "graphql", "microservices",
];

function skillOverlap(job, profile) {
  const text = `${job.title || ""} ${job.description || ""}`.toLowerCase();
  const profileText = JSON.stringify(profile || {}).toLowerCase();
  const required = SKILL_WORDS.filter((s) => text.includes(s));
  const matched = required.filter((s) => profileText.includes(s));
  const ratio = required.length ? matched.length / required.length : 0;
  return { required: [...new Set(required)], matched: [...new Set(matched)], ratio };
}

// Explainable ranking breakdown. Every component has a max and earned points.
export function whyRank(job = {}, profile = {}, preferences = profile.preferences || {}) {
  const components = [];
  // Role fit: does the title match the owner's role families / titles?
  const families = Array.isArray(preferences.roleFamilies)
    ? preferences.roleFamilies
    : [];
  const title = String(job.title || "").toLowerCase();
  const roleHit = families.some((f) =>
    title.includes(String(f).toLowerCase().split(/[-_ ]/)[0]),
  );
  const rolePoints = families.length ? (roleHit ? 25 : 5) : 18;
  components.push({ key: "role", label: "Role fit", points: rolePoints, max: 25 });
  // Skills overlap
  const skills = skillOverlap(job, profile);
  const skillPoints = Math.round(skills.ratio * 25);
  components.push({
    key: "skills",
    label: "Skills overlap",
    points: skillPoints,
    max: 25,
    detail: skills.matched.slice(0, 5).join(", "),
  });
  // Text similarity between the job and the full profile (local TF-IDF).
  const semantic = semanticScore(job, profile);
  components.push({
    key: "semantic",
    label: "Text similarity",
    points: Math.round(semantic / 10),
    max: 10,
    detail: `${semantic}% word match`,
  });
  // Location
  const loc = locationChips(job);
  const locPoints = loc.key === "remote-worldwide" || loc.key === "remote-country"
    ? 15
    : loc.key === "onsite" || loc.key === "hybrid"
      ? 10
      : 5;
  components.push({
    key: "location",
    label: "Location",
    points: locPoints,
    max: 15,
    detail: loc.chips.join(" · "),
  });
  const pay = payInsight(job, preferences);
  const payPoints = pay.target === "meets" ? 10 : pay.target === "below" ? 0 : 5;
  components.push({
    key: "pay",
    label: "Pay",
    points: payPoints,
    max: 10,
    detail: pay.label,
  });
  const fit = fresherFit(job, preferences);
  const seniorityPoints = fit.badge === "Fresher-friendly" ? 10 : fit.badge === "Not stated" ? 6 : 0;
  components.push({
    key: "seniority",
    label: "Seniority",
    points: seniorityPoints,
    max: 10,
    detail: fit.badge,
  });
  const age = postedAge(job);
  const freshnessPoints = age.days == null ? 3 : age.days <= 3 ? 5 : age.days <= 14 ? 3 : 1;
  components.push({
    key: "freshness",
    label: "Freshness",
    points: freshnessPoints,
    max: 5,
    detail: age.label,
  });
  const total = components.reduce((sum, c) => sum + c.points, 0);
  return { total, components, skills: skills.matched };
}

// Stable ranking: score desc, then freshness (newer postedAt first).
export function rankJobs(jobs = []) {
  const scored = jobs.map((job) => ({
    job,
    score: Number.isFinite(job.score) ? job.score : null,
    freshness: new Date(job.postedAt || job.firstSeenAt || 0).getTime() || 0,
  }));
  scored.sort((a, b) => {
    const sa = a.score ?? -1;
    const sb = b.score ?? -1;
    if (sb !== sa) return sb - sa;
    return b.freshness - a.freshness;
  });
  return scored.map((entry, index) => ({ ...entry.job, rank: index + 1 }));
}

export function jobInsights(job = {}, profile = {}) {
  const preferences = profile.preferences || profile || {};
  return {
    location: locationChips(job),
    pay: payInsight(job, preferences),
    fresher: fresherFit(job, preferences),
    employment: employmentTypeOf(job),
    posted: postedAge(job),
    method: applyMethodOf(job, profile.settings || {}),
    why: whyRank(job, profile, preferences),
  };
}
