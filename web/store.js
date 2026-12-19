// One shared, server-backed store for every page.
import {
  emptyStructuredProfile,
  validateStructuredProfile,
} from "./components/profile-rules.js";
import { apiJson } from "./api.js";
import { toast } from "./toast.js";
import { jobInsights } from "../core/job-insights.mjs";

export const FREE_FEEDS = [
  "remotive",
  "arbeitnow",
  "weworkremotely",
  "hackernews",
  "jobicy",
  "himalayas",
  "remoteok",
  "workingnomads",
];

export const DEFAULT_SETTINGS = {
  scheduleEnabled: false,
  frequency: "daily",
  time: "08:00",
  secondTime: "18:00",
  timezone: "Asia/Kolkata",
  limit: 100,
  provider: "ollama",
  model: "",
  ollamaUrl: "http://127.0.0.1:11434",
  targetLocations: "India, remote from India, sponsored relocation",
  remoteIndia: true,
  relocation: true,
  freeJobSources: ["remotive", "arbeitnow", "weworkremotely", "hackernews"],
  sources: [],
  applyMode: "test",
  autoSubmitApproved: false,
  scanEnabled: false,
  aiChoice: "local",
  applyLine: 4.0,
  dailyCap: 15,
  paused: false,
};

export const DEFAULT_PROFILE = {
  fullname: "",
  firstname: "",
  email: "",
  phone: "",
  city: "",
  country: "",
  linkedin: "",
  github: "",
  portfolio: "",
  degree: "",
  college: "",
  grad: "",
  cgpa: "",
  resume: "",
  roles: "",
  skills: "",
  experience: "",
  projects: "",
  remoteIndia: true,
  relocation: true,
  photo: "",
  activeResumeId: "",
  workAuthorization: "",
  noticePeriod: "",
  expectedCtc: "",
};

export const store = {
  data: null,
  resumes: [],
  status: null,
  help: [],
  answers: [],
  loaded: false,
};

const listeners = new Set();
const STATUS_TOPICS = new Set(["status"]);

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function emit(topic = "data") {
  for (const fn of listeners) {
    try {
      fn(topic);
    } catch (error) {
      console.error(error);
    }
  }
}

export function isStatusTopic(topic) {
  return STATUS_TOPICS.has(topic);
}

/** Fill in missing top-level fields so old or partial files still work. */
export function ensureShape(raw) {
  const data = raw && typeof raw === "object" ? raw : {};
  data.jobs = Array.isArray(data.jobs) ? data.jobs : [];
  data.profile = { ...DEFAULT_PROFILE, ...(data.profile || {}) };
  data.settings = { ...DEFAULT_SETTINGS, ...(data.settings || {}) };
  data.settings.notifications = {
    enabled: true,
    channels: { ntfy: true, telegram: true, slack: true, toast: true },
    quietStart: "",
    quietEnd: "",
    ...(data.settings.notifications || {}),
    channels: {
      ntfy: true,
      telegram: true,
      slack: true,
      toast: true,
      ...((data.settings.notifications || {}).channels || {}),
    },
  };
  if (!Array.isArray(data.applications)) data.applications = [];
  if (!Array.isArray(data.answerBank)) data.answerBank = [];
  if (!Array.isArray(data.calendarEvents)) data.calendarEvents = [];
  if (!Array.isArray(data.activity)) data.activity = [];
  if (!Array.isArray(data.sources) && Array.isArray(data.settings.sources))
    data.sources = data.settings.sources;
  if (
    !data.structuredProfile ||
    typeof data.structuredProfile !== "object" ||
    data.structuredProfile.schemaVersion !== 1
  ) {
    data.structuredProfile = emptyStructuredProfile();
  }
  return data;
}

export async function loadCore() {
  const [{ data, revision }, resumes, status, help, answers] =
    await Promise.all([
      apiJson("/api/data"),
      apiJson("/api/resumes").catch(() => ({ resumes: [] })),
      apiJson("/api/agent/status").catch(() => null),
      apiJson("/api/agent/needs-help").catch(() => ({ tasks: [] })),
      apiJson("/api/answer-bank").catch(() => ({ answers: [] })),
    ]);
  store.data = ensureShape(data);
  store.workspaceRevision = revision;
  store.resumes = resumes.resumes || [];
  store.status = status;
  store.help = help.tasks || [];
  store.answers = answers.answers || [];
  store.loaded = true;
  emit("data");
  return store;
}

export async function refreshFromServer({ topic = "data" } = {}) {
  try {
    const { data, revision } = await apiJson("/api/data");
    store.data = ensureShape(data);
    store.workspaceRevision = revision;
  } catch {
    // Keep the current copy when offline; pages show their own errors.
  }
  emit(topic);
}

export async function refreshStatus() {
  try {
    store.status = await apiJson("/api/agent/status");
  } catch {
    // Keep the last known status.
  }
  try {
    store.help = (await apiJson("/api/agent/needs-help")).tasks || [];
  } catch {
    // Keep the last known help list.
  }
  emit("status");
}

export async function refreshResumes() {
  try {
    const { resumes } = await apiJson("/api/resumes");
    store.resumes = resumes || [];
  } catch {
    // Keep the current list.
  }
}

export async function refreshAnswers() {
  try {
    const { answers } = await apiJson("/api/answer-bank");
    store.answers = answers || [];
  } catch {
    // Keep the current list.
  }
}

/** Save the whole workspace (server re-checks jobs against your profile). */
export async function saveData(mutator, { message = "" } = {}) {
  if (!store.data) return;
  if (typeof mutator === "function") await mutator(store.data);
  try {
    const result = await apiJson("/api/data", {
      method: "PUT",
      headers: {
        "x-workspace-revision": String(store.workspaceRevision ?? "new"),
      },
      body: JSON.stringify(store.data),
    });
    store.workspaceRevision = result.revision;
    if (Array.isArray(result.jobs)) store.data.jobs = result.jobs;
    if (result.structuredProfile)
      store.data.structuredProfile = result.structuredProfile;
    if (result.coverLetterDrafts)
      store.data.coverLetterDrafts = result.coverLetterDrafts;
    if (message) toast(message);
  } catch (error) {
    toast(error.message, { error: true });
    throw error;
  }
  emit("data");
}

/** Keep the simple profile fields in sync with the structured profile. */
export function syncLegacyProfile(data, profile) {
  if (!data || !profile) return;
  data.profile = data.profile || {};
  const identity = profile.identity || {};
  const links = profile.links || {};
  const prefs = profile.preferences || {};
  const education = (profile.education || [])[0] || {};
  const legacy = data.profile;
  legacy.fullname = identity.fullName || "";
  legacy.email = identity.email || "";
  legacy.phone = identity.phone || "";
  legacy.city = identity.city || "";
  legacy.country = identity.country || "";
  legacy.linkedin = links.linkedin || "";
  legacy.github = links.github || "";
  legacy.portfolio = links.portfolio || "";
  legacy.degree = education.degree || "";
  legacy.college = education.institution || "";
  legacy.grad = education.graduationYear || prefs.batchYear || "";
  legacy.cgpa = education.score || "";
  legacy.roles = (prefs.roleFamilies || []).join(", ");
  legacy.skills = (profile.skills || []).map((skill) => skill.name).join(", ");
  legacy.experience = (profile.experience || [])
    .map((item) =>
      `${item.title || ""}${item.organization || item.name ? ` at ${item.organization || item.name}` : ""}`.trim(),
    )
    .filter(Boolean)
    .join("\n");
  legacy.projects = (profile.projects || [])
    .map((item) => item.name)
    .join(", ");
  legacy.remoteIndia = prefs.remoteFromIndia !== false;
  legacy.relocation = prefs.relocation !== false;
  legacy.workAuthorization = identity.workAuthorization || "";
  legacy.noticePeriod = prefs.noticePeriod || "";
  legacy.firstname =
    String(identity.fullName || "")
      .trim()
      .split(/\s+/)[0] || "";
}

/** Validate and save the structured profile, then re-check jobs. */
export async function saveProfile(profile) {
  validateStructuredProfile(profile);
  const { profile: saved } = await apiJson("/api/profile", {
    method: "PUT",
    body: JSON.stringify({ profile }),
  });
  store.data.structuredProfile = saved;
  syncLegacyProfile(store.data, saved);
  const prefs = saved.preferences || {};
  store.data.settings = store.data.settings || {};
  store.data.settings.targetLocations = (prefs.locations || []).join(", ");
  store.data.settings.remoteIndia = prefs.remoteFromIndia !== false;
  store.data.settings.relocation = prefs.relocation !== false;
  await saveData(null, { message: "Profile saved" });
  return saved;
}

export async function decideJobs(jobIds, decision) {
  if (!jobIds.length) return null;
  const result = await apiJson("/api/jobs/decide", {
    method: "POST",
    body: JSON.stringify({ jobIds, decision, source: "ui" }),
  });
  await refreshFromServer();
  await refreshStatus();
  return result;
}

/** Plain-text summary of what happened after approving jobs. */
export function queuedOutcome(result) {
  const queued = result?.queued;
  if (!queued) return "";
  if (queued.error) return `Approved, but preparation failed: ${queued.error}`;
  const applied = queued.applied || {};
  const prepared = queued.prepared || {};
  if (applied.skipped === "awaiting-application-review")
    return "Prepared. Review the employer form and résumé on Applications before submitting.";
  if (applied.skipped === "test-mode")
    return prepared.needsHelp
      ? "Prepared, but it needs your help. Test mode: nothing was submitted."
      : "Prepared. Test mode: nothing was submitted.";
  if (Array.isArray(applied.results)) {
    if (applied.results.some((item) => item.outcome === "submitted"))
      return "Application submitted. The confirmation is saved on the Applications page.";
    const blocked = applied.results.find(
      (item) => item.outcome === "blocked" || item.outcome === "needs_help",
    );
    if (blocked)
      return `Not submitted: ${(blocked.reasons || [blocked.outcome]).join(", ")}`;
  }
  if (applied.needsHelp || queued.needsHelp)
    return "Needs your help on the Applications page.";
  if (prepared.needsHelp)
    return "Prepared, but it needs your help on the Applications page.";
  if (prepared.prepared) return "Prepared. Open Applications to review it.";
  return "";
}

export async function setPaused(paused) {
  await apiJson(paused ? "/api/agent/pause" : "/api/agent/resume", {
    method: "POST",
    body: "{}",
  });
  if (store.data) store.data.settings.paused = paused;
  await refreshStatus();
  emit("data");
  toast(paused ? "Paused. Nothing will run until you resume." : "Resumed");
}

export async function runAgentChain(input = {}) {
  return apiJson("/api/agent/run", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function runSearchScan({ limit = 80, since = 14 } = {}) {
  const result = await apiJson("/api/sources/scan", {
    method: "POST",
    body: JSON.stringify({ limit, since }),
  });
  await refreshFromServer();
  return result;
}

/* ---------- Job helpers ---------- */

const DECIDED = new Set([
  "approved",
  "skipped",
  "saved",
  "applied",
  "blocked",
  "closed",
  "rejected",
  "archived",
]);

export function realJobs() {
  return ((store.data && store.data.jobs) || []).filter(
    (job) => !job.prefFiltered,
  );
}

export function jobId(job) {
  return job.id || job.externalId || job.urlKey || job.url || "";
}

export function matchScore(job) {
  if (Number.isFinite(job.score)) return job.score;
  if (Number.isFinite(job.qualityScore)) return job.qualityScore;
  if (job.profileRelevance || job.eligibilityReview) {
    const decision = job.eligibilityReview && job.eligibilityReview.decision;
    const base = decision === "pass" ? 80 : decision === "review" ? 55 : 15;
    const relevance = Number((job.profileRelevance || {}).score || 0);
    return Math.max(0, Math.min(100, Math.round(base * 0.6 + relevance * 0.4)));
  }
  return null;
}

export function isRecommended(job) {
  if (!job || job.demo) return false;
  if (DECIDED.has(String(job.status || "new"))) return false;
  if ((job.eligibilityReview || {}).decision === "fail") return false;
  if (["weak", "skip"].includes(job.band)) return false;
  return true;
}

export function isHeldBack(job) {
  if (!job || job.demo) return false;
  if (String(job.status) === "blocked") return true;
  if (DECIDED.has(String(job.status || "new"))) return false;
  if ((job.eligibilityReview || {}).decision === "fail") return true;
  if (["weak", "skip"].includes(job.band)) return true;
  return Boolean(job.guard && job.guard.verdict === "suspicious");
}

export function isSaved(job) {
  return Boolean(job) && job.status === "saved";
}

export function sortByMatch(jobs) {
  return [...jobs].sort((a, b) => {
    const scoreA = matchScore(a) ?? -1;
    const scoreB = matchScore(b) ?? -1;
    if (scoreB !== scoreA) return scoreB - scoreA;
    const dateA = new Date(a.firstSeenAt || a.postedAt || 0).getTime();
    const dateB = new Date(b.firstSeenAt || b.postedAt || 0).getTime();
    if (Number.isNaN(dateA)) return 1;
    if (Number.isNaN(dateB)) return -1;
    return dateB - dateA;
  });
}

export function approvalJobs() {
  return sortByMatch(realJobs().filter(isRecommended));
}

export function heldBackJobs() {
  return sortByMatch(realJobs().filter(isHeldBack));
}

export function savedJobs() {
  return sortByMatch(realJobs().filter(isSaved));
}

export function approvedJobs() {
  return sortByMatch(realJobs().filter((job) => job.status === "approved"));
}

export function matchReasons(job) {
  const lists = [
    (job.profileRelevance || {}).reasons,
    job.fitReasons,
    (job.triage || {}).reasons,
  ];
  const out = [];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (typeof item === "string" && item) out.push(item);
      else if (item && typeof item === "object")
        out.push(item.label || item.reason || item.message || "");
    }
  }
  if (!out.length && job.profileRelevance && job.profileRelevance.summary)
    out.push(job.profileRelevance.summary);
  return [...new Set(out.filter(Boolean))];
}

export function heldReasons(job) {
  const out = [];
  if (Array.isArray(job.filterReasons)) {
    for (const item of job.filterReasons) {
      if (typeof item === "string" && item) out.push(item);
      else if (item && typeof item === "object")
        out.push(item.label || item.reason || item.message || "");
    }
  }
  const review = job.eligibilityReview || {};
  if (Array.isArray(review.reasons))
    for (const item of review.reasons)
      out.push(
        typeof item === "string"
          ? item
          : item.label || item.reason || item.message || "",
      );
  if (review.summary) out.push(review.summary);
  if (job.guard && job.guard.verdict === "suspicious")
    out.push(
      "The posting text looked strange, so it is not used for automatic steps.",
    );
  if (job.blockedReason) out.push(`Blocked: ${job.blockedReason}`);
  if (job.excludeFromAutoApply)
    out.push("No automatic applying for this job. Open it and apply yourself.");
  if (job.band === "weak" || job.band === "skip")
    out.push("Below your current match line.");
  return [...new Set(out.filter(Boolean))];
}

/** Insights stored at scan time, or computed on the fly for older jobs. */
export function jobInsight(job) {
  const profile = store.data?.structuredProfile || store.data?.profile || {};
  const preferences = profile.preferences || profile || {};
  return jobInsights(job, {
    ...profile,
    preferences,
    settings: store.data?.settings || {},
  });
}

export function badgeList(job) {
  const badges = [];
  const seenAt = new Date(job.firstSeenAt || job.postedAt || 0).getTime();
  if (Number.isFinite(seenAt) && Date.now() - seenAt < 48 * 3600_000)
    badges.push(["New", "badge-green"]);
  const insights = job.insights || jobInsight(job);
  if (insights?.location?.chips?.length) {
    badges.push([insights.location.chips[0], "badge-accent"]);
  } else if (
    job.remote ||
    job.indiaRemote ||
    /remote|anywhere|worldwide/i.test(job.location || "")
  )
    badges.push(["Remote", "badge-accent"]);
  if (insights?.pay) {
    if (insights.pay.listed)
      badges.push([
        insights.pay.target === "below"
          ? "Pay below target"
          : insights.pay.label,
        insights.pay.target === "below" ? "badge-amber" : "badge",
      ]);
    else badges.push(["Pay not listed", "badge"]);
  } else if (job.salaryText || job.compensation) badges.push(["Pay", "badge"]);
  if (insights?.fresher) {
    const tone =
      insights.fresher.badge === "Fresher-friendly"
        ? "badge-green"
        : insights.fresher.badge === "Not stated"
          ? "badge"
          : "badge-amber";
    badges.push([insights.fresher.badge, tone]);
  }
  if (insights?.method)
    badges.push([
      insights.method.label,
      insights.method.key === "auto" ? "badge-green" : "badge-amber",
    ]);
  else if (
    (job.eligibilityReview || {}).decision === "review" ||
    !["greenhouse", "lever", "ashby"].includes(
      String(job.ats || job.source || "").toLowerCase(),
    )
  )
    badges.push(["Needs manual", "badge-amber"]);
  return badges
    .map(([label, tone]) => `<span class="badge ${tone}">${label}</span>`)
    .join("");
}

/** Same stage grouping as tracker helpers, for the Applications board. */
export function stageOfJobState(state) {
  const value = String(state || "").toLowerCase();
  if (["offer"].includes(value)) return "Offer";
  if (["interview"].includes(value)) return "Interview";
  if (
    [
      "rejected",
      "rejected_by_employer",
      "withdrawn",
      "closed",
      "skipped",
    ].includes(value)
  )
    return "Closed";
  if (["replied", "received", "acknowledged", "assessment"].includes(value))
    return "Replied";
  if (
    [
      "prepared",
      "needs_help",
      "needs_manual",
      "approved_to_submit",
      "awaiting_review",
    ].includes(value)
  )
    return "Preparing";
  return "Applied";
}
