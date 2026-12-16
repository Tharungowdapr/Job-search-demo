import { createHash } from "node:crypto";
import { zonedParts } from "../services/scheduler.mjs";
import { classifyPay } from "./pay.mjs";

export const DEFAULT_PUSH_TIMES = Object.freeze(["08:00", "18:00"]);
export const DEFAULT_FRESH_BOOST = 8;
export const DEFAULT_SCORE_THRESHOLD = 60;
export const DEFAULT_DAILY_APPLY_CAP = 15;
export const FRESH_HOURS = 48;
export const DUPLICATE_COMPANY_DAYS = 30;
export const GHOST_OPEN_DAYS = 60;

export function jobHash(job = {}) {
  return createHash("sha1")
    .update(
      [
        job.company || "",
        job.title || "",
        String(job.description || "")
          .toLowerCase()
          .replace(/\s+/g, " ")
          .trim(),
      ].join("|"),
    )
    .digest("hex")
    .slice(0, 24);
}

export function postedAtFor(job = {}) {
  return job.postedAt || job.firstSeenAt || job.updatedAt || null;
}

export function isFresh(job, now = new Date(), hours = FRESH_HOURS) {
  const posted = postedAtFor(job);
  if (!posted) return false;
  const time = new Date(posted).getTime();
  if (!Number.isFinite(time)) return false;
  return (
    now.getTime() - time <= hours * 3600_000 &&
    time <= now.getTime() + 86_400_000
  );
}

function hoursSince(value, now) {
  const time = new Date(value || 0).getTime();
  if (!Number.isFinite(time)) return 0;
  return (now.getTime() - time) / 3600_000;
}

/**
 * Ghost-job detection: open > 60 days, reposted with same text, no apply link,
 * or company on a dead board. Returns flags + score penalty.
 */
export function detectGhost({
  job = {},
  data = {},
  now = new Date(),
  previouslySeenHashes = [],
} = {}) {
  const flags = [];
  const posted = postedAtFor(job);
  if (posted && hoursSince(posted, now) > GHOST_OPEN_DAYS * 24)
    flags.push({
      code: "open_over_60d",
      detail: `Open for more than ${GHOST_OPEN_DAYS} days`,
    });
  const hash = jobHash(job);
  if (
    job.repostedSameText ||
    (job.repostCount || 0) > 1 ||
    previouslySeenHashes.filter((item) => item === hash).length > 1
  )
    flags.push({
      code: "reposted_same_text",
      detail: "Same text posted again",
    });
  if (!job.url || !/^https?:\/\//i.test(job.url) || job.url === "#")
    flags.push({ code: "no_apply_link", detail: "No valid apply link" });
  const boardTokens = [];
  const sourceKey = job.source || job.provider || "";
  for (const token of [job.sourceId, job.board, job.boardId, job.company]) {
    if (sourceKey)
      boardTokens.push(`${sourceKey}:${String(token || "").toLowerCase()}`);
  }
  if (job.board) boardTokens.push(String(job.board).toLowerCase());
  if (
    (data.deadBoards || []).some((item) =>
      boardTokens.includes(String(item).toLowerCase()),
    )
  )
    flags.push({
      code: "dead_board",
      detail: "Source board has repeated dead links",
    });
  if (
    data.ghostBoards?.[job.source] &&
    data.ghostBoards[job.source].deadRatio > 0.5
  )
    flags.push({
      code: "dead_board",
      detail: "Source board has many dead links",
    });
  const ghost = flags.length > 0;
  return {
    ghost,
    flags,
    penalty: ghost ? Math.min(20, flags.length * 8) : 0,
  };
}

export function appliedCompaniesWithinWindow(
  data = {},
  now = new Date(),
  days = DUPLICATE_COMPANY_DAYS,
) {
  const cutoff = now.getTime() - days * 86_400_000;
  const companies = new Map();
  for (const app of data.applications || []) {
    if (!(app.state === "submitted" || app.submittedAt)) continue;
    if (new Date(app.submittedAt || 0).getTime() < cutoff) continue;
    const job = (data.jobs || []).find((item) => item.id === app.jobId) || app;
    const company = String(app.company || job.company || "")
      .trim()
      .toLowerCase();
    if (company && !companies.has(company))
      companies.set(company, {
        company,
        appliedAt: app.submittedAt,
        applicationId: app.id,
        title: app.jobTitle || job.title || "",
      });
  }
  return companies;
}

/**
 * Machine-readable reasons why a job was filtered or held back.
 */
export function filterReasons({
  job = {},
  data = {},
  now = new Date(),
  score = job.score || 0,
  threshold = data?.settings?.scoreThreshold ?? DEFAULT_SCORE_THRESHOLD,
  ghost = null,
  appliedCompanies = null,
} = {}) {
  const reasons = [];
  const gates = job.eligibilityReview?.gates || {};
  const push = (code, detail, gate) =>
    reasons.push({ code, gate: gate || null, detail });
  const blacklist = [
    ...(data?.preferences?.blacklistCompanies || []),
    ...(data?.structuredProfile?.preferences?.blacklistCompanies || []),
    ...(data?.settings?.blacklistCompanies || []),
  ].map((item) => String(item).toLowerCase());
  if (
    blacklist.some(
      (name) =>
        name &&
        String(job.company || "")
          .toLowerCase()
          .includes(name),
    )
  )
    push(
      "blacklist",
      `Company ${job.company || ""} is blacklisted`,
      "blacklist",
    );
  const visaGate = gates.visaSponsorship;
  if (visaGate && ["fail", "review"].includes(visaGate.status))
    push(
      "visa",
      visaGate.reason || "Visa sponsorship status is not acceptable",
      "visaSponsorship",
    );
  const seniority = gates.seniority;
  if (seniority && seniority.status !== "pass")
    push(
      "experience",
      seniority.reason || "Years of experience or seniority does not match",
      "seniority",
    );
  const location = gates.location;
  if (location && location.status !== "pass")
    push("location", location.reason || "Location is not eligible", "location");
  const pay = classifyPay(job, data?.settings || {});
  if (pay.status === "below_floor")
    push(
      "pay_floor",
      `Pay ${pay.parsed.annualInr.toLocaleString("en-IN")} INR is below floor ${pay.floorInr.toLocaleString("en-IN")} INR`,
      "compensation",
    );
  if (pay.status === "unknown")
    push("pay_unknown", "Pay is not stated in the posting", "compensation");
  const text = `${job.title || ""} ${job.description || ""}`;
  const batchYear = data?.structuredProfile?.preferences?.batchYear;
  const yearMatch =
    text.match(/\b(?:batch|graduating|graduation year)\D{0,12}(20\d{2})\b/i) ||
    text.match(/\b(20\d{2})\s+(?:batch|passouts?|graduates?)\b/i);
  if (batchYear && yearMatch && yearMatch[1] !== String(batchYear))
    push(
      "batch_year",
      `Role targets ${yearMatch[1]} graduates; your batch year is ${batchYear}`,
      "batchYear",
    );
  const post = postedAtFor(job);
  if (post && hoursSince(post, now) > 45 * 24)
    push("stale", "Posting is older than 45 days", "stale");
  const ghostInfo = ghost || detectGhost({ job, data, now });
  for (const flag of ghostInfo.flags)
    push("ghost", flag.detail || flag.code, flag.code);
  const applied = appliedCompanies || appliedCompaniesWithinWindow(data, now);
  const companyKey = String(job.company || "")
    .trim()
    .toLowerCase();
  const priorCompany = applied.get(companyKey);
  if (priorCompany && !job.duplicateOverride)
    push(
      "duplicate_company",
      `Already applied to ${job.company} within ${DUPLICATE_COMPANY_DAYS} days (${priorCompany.title || "prior role"})`,
      "duplicate",
    );
  if (Number(score) < Number(threshold))
    push(
      "low_score",
      `Score ${Math.round(Number(score))} is below the threshold ${threshold}`,
      "scoreThreshold",
    );
  return reasons;
}

/**
 * Compute quality-adjusted score (fresh boost +8 by default, ghost penalty).
 */
export function qualityScore({
  job = {},
  baseScore = 0,
  data = {},
  now = new Date(),
  ghost = null,
} = {}) {
  const settings = data?.settings || {};
  const boost =
    settings.freshBoost === undefined
      ? DEFAULT_FRESH_BOOST
      : Number(settings.freshBoost) || 0;
  const fresh = isFresh(job, now);
  const ghostInfo = ghost || detectGhost({ job, data, now });
  const score = Math.max(
    0,
    Math.min(
      100,
      Math.round(Number(baseScore) + (fresh ? boost : 0) - ghostInfo.penalty),
    ),
  );
  return {
    score,
    fresh,
    freshBoost: fresh ? boost : 0,
    ghost: ghostInfo.ghost,
    ghostFlags: ghostInfo.flags,
  };
}

/** Queue-level quality gate: threshold + daily cap that resets per local day. */
export function applyQualityGate({
  candidates = [],
  data = {},
  now = new Date(),
  settings = data?.settings || {},
  timezone = settings.timezone || "UTC",
} = {}) {
  const threshold = Number(settings.scoreThreshold ?? DEFAULT_SCORE_THRESHOLD);
  const cap = Number(settings.dailyApplyCap ?? DEFAULT_DAILY_APPLY_CAP);
  const dayKey = zonedParts(now, timezone).key;
  const appliedToday = (data.applications || []).filter(
    (app) =>
      (app.state === "submitted" || app.submittedAt) &&
      zonedParts(new Date(app.submittedAt || app.createdAt || 0), timezone)
        .key === dayKey,
  ).length;
  const duplicated = appliedCompaniesWithinWindow(data, now);
  const accepted = [];
  const heldBack = [];
  const sorted = [...candidates].sort(
    (a, b) => (b.score || 0) - (a.score || 0),
  );
  for (const job of sorted) {
    const ghost = detectGhost({ job, data, now });
    const reasons = filterReasons({
      job,
      data,
      now,
      score: job.score,
      threshold,
      ghost,
      appliedCompanies: duplicated,
    });
    const blocking = reasons.filter(
      (reason) => !["pay_unknown"].includes(reason.code),
    );
    if (blocking.length) {
      heldBack.push({ ...job, reasons });
      continue;
    }
    if (accepted.length >= Math.max(0, cap - appliedToday)) {
      heldBack.push({
        ...job,
        reasons: [
          {
            code: "daily_cap",
            detail: `Daily apply cap reached (${cap}/day, resets at midnight ${timezone})`,
          },
        ],
      });
      continue;
    }
    accepted.push({ ...job, reasons });
  }
  return {
    accepted,
    heldBack,
    heldCount: heldBack.length,
    threshold,
    cap,
    appliedToday,
    remainingToday: Math.max(0, cap - appliedToday),
    dayKey,
  };
}

/** Two configurable push times per day (default 08:00 and 18:00 local). */
export function pushSchedule({ settings = {}, now = new Date() } = {}) {
  const timezone = settings.timezone || "UTC";
  const times =
    Array.isArray(settings.pushTimes) && settings.pushTimes.length
      ? settings.pushTimes
      : DEFAULT_PUSH_TIMES;
  const current = zonedParts(now, timezone);
  const parsed = times
    .map((value) => {
      const [hour, minute] = String(value).split(":").map(Number);
      return { label: value, minutes: hour * 60 + minute };
    })
    .filter((item) => Number.isFinite(item.minutes))
    .sort((a, b) => a.minutes - b.minutes);
  const due = parsed.filter((slot) => current.minutes >= slot.minutes).at(-1);
  const next =
    parsed.find((slot) => slot.minutes > current.minutes) || parsed[0];
  return {
    dayKey: current.key,
    dueSlot: due ? `${current.key} ${due.label}` : null,
    nextSlot: next
      ? `${current.key === zonedParts(new Date(now.getTime() + 86_400_000), timezone).key && next.minutes < current.minutes ? zonedParts(new Date(now.getTime() + 86_400_000), timezone).key : current.key} ${next.label}`
      : null,
    slots: parsed.map((slot) => slot.label),
  };
}

/**
 * Build a push payload for fresh jobs. Fresh (<48h) jobs come first with FAST
 * badge and boost applied. Returns null when there is nothing new.
 */
export function buildFreshPush({
  jobs = [],
  data = {},
  now = new Date(),
  lastPushAt = null,
  limit = 10,
} = {}) {
  const settings = data.settings || {};
  const since = lastPushAt ? new Date(lastPushAt).getTime() : 0;
  const unseen = jobs.filter((job) => {
    if (
      job.demo ||
      ["applied", "skipped", "rejected", "archived"].includes(job.status)
    )
      return false;
    if (!lastPushAt) return true;
    const stamp = new Date(
      job.firstSeenAt || job.postedAt || job.updatedAt || 0,
    ).getTime();
    return stamp > since;
  });
  if (!unseen.length) return null;
  const ranked = unseen
    .map((job) => {
      const quality = qualityScore({
        job,
        baseScore: job.score || 0,
        data,
        now,
      });
      return {
        jobId: job.id,
        title: job.title,
        company: job.company,
        url: job.url,
        score: quality.score,
        fresh: quality.fresh,
        fast: quality.fresh,
        ghost: quality.ghost,
        band:
          quality.score >= 70
            ? "strong"
            : quality.score >= 45
              ? "maybe"
              : "weak",
      };
    })
    .sort((a, b) => Number(b.fast) - Number(a.fast) || b.score - a.score)
    .slice(0, limit);
  return {
    title: `Northstar fresh jobs: ${ranked.length}`,
    items: ranked,
    freshCount: ranked.filter((item) => item.fast).length,
    generatedAt: now.toISOString(),
  };
}

// ---- result cache: (job hash, profile revision, model) ----
export function scoreCacheKey({
  job = {},
  profileRevision = 0,
  model = "",
} = {}) {
  return `${jobHash(job)}:${profileRevision}:${model}`;
}

export function getCachedResult(data, key) {
  return data?.resultCache?.[key] || null;
}

export function setCachedResult(data, key, value, now = new Date()) {
  if (!data.resultCache) data.resultCache = {};
  data.resultCache[key] = { ...value, cachedAt: now.toISOString() };
  const keys = Object.keys(data.resultCache);
  if (keys.length > 5000) {
    for (const oldKey of keys.slice(0, keys.length - 5000))
      delete data.resultCache[oldKey];
  }
  return data.resultCache[key];
}

export function invalidateCacheOnProfileChange(data, revision) {
  if (!data) return false;
  if (data.cacheProfileRevision === revision) return false;
  data.cacheProfileRevision = revision;
  data.resultCache = {};
  return true;
}
