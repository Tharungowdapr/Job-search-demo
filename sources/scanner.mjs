// Adapted from career-ops (https://github.com/career-ops-hq/career-ops, MIT, Copyright (c) Santiago Fernandez de Valderrama) and ai-job-search (https://github.com/ai-job-search-dev/ai-job-search, MIT, Copyright (c) Mads Lorentzen and contributors). See NOTICE.md and docs/ATTRIBUTION.md.
import { createHash } from "node:crypto";
import { postingGuard } from "../security/posting-guard.mjs";
import { normalizeLocation } from "./providers/_shared.mjs";
import { extractYears, detectEmploymentTypes } from "./triage.mjs";
import { parsePay, DEFAULT_FX_RATES } from "../core/pay.mjs";
import { evaluateEligibility } from "../eligibility.mjs";
import { buildEligibilityConfig } from "../eligibility-config.mjs";
import { jobInsights } from "../core/job-insights.mjs";

export const SCAN_BUDGET_MS = 10 * 60_000;
export const SIMILARITY_THRESHOLD = 0.82;

export function tokenizeTitle(title = "") {
  return new Set(
    String(title)
      .toLowerCase()
      .replace(/[^a-z0-9+# ]+/g, " ")
      .split(/\s+/)
      .filter(
        (word) =>
          word.length > 2 &&
          !["the", "and", "for", "with", "job", "role"].includes(word),
      ),
  );
}

export function titleSimilarity(a = "", b = "") {
  const left = tokenizeTitle(a);
  const right = tokenizeTitle(b);
  if (!left.size || !right.size) return 0;
  let common = 0;
  for (const word of left) if (right.has(word)) common += 1;
  return common / (left.size + right.size - common);
}

export function canonicalUrl(value = "") {
  try {
    const url = new URL(value);
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_|gh_src|lever-source|source|ref)/i.test(key))
        url.searchParams.delete(key);
    }
    return `${url.origin}${url.pathname.replace(/\/$/, "")}${url.search}`;
  } catch {
    return String(value || "");
  }
}

/** Normalize and validate one RawJob into Northstar's job shape. */
export function normalizeJob(
  raw = {},
  { provider = "unknown", providerLabel = "", now = new Date() } = {},
) {
  const title = String(raw.title || "").trim();
  if (!title) return null;
  const url = canonicalUrl(raw.url || raw.applyUrl || "");
  if (!url || !/^https?:/i.test(url)) return null;
  const loc = normalizeLocation(raw.location || "", raw.remote ? "remote" : "");
  const posted = raw.postedAt ? new Date(raw.postedAt) : null;
  const postedValid =
    posted && !Number.isNaN(posted.getTime()) ? posted.toISOString() : null;
  return {
    externalId: String(raw.externalId || ""),
    title: title.slice(0, 200),
    company: String(raw.company || "")
      .trim()
      .slice(0, 160),
    location: loc.location,
    city: loc.city,
    country: loc.country,
    remote: Boolean(raw.remote) || loc.remote,
    indiaRemote: loc.indiaRemote,
    url,
    applyUrl: canonicalUrl(raw.applyUrl || url),
    postedAt: postedValid,
    firstSeenAt: now.toISOString(),
    dateUnknown: !postedValid,
    description: String(raw.description || "").slice(0, 20_000),
    salaryText: String(raw.salaryText || ""),
    compensation: String(raw.salaryText || ""),
    employmentType: String(raw.employmentType || ""),
    ats: raw.ats || provider,
    source: provider,
    sourceName: providerLabel || provider,
    lane: inferLaneFromJob(raw, provider),
    status: "new",
    sources: [
      {
        provider,
        externalId: String(raw.externalId || ""),
        url,
        seenAt: now.toISOString(),
      },
    ],
  };
}

function inferLaneFromJob(job = {}, provider = "") {
  const text =
    `${job.title || ""} ${job.employmentType || ""} ${job.description || ""}`.toLowerCase();
  if (/\bintern|internship\b/.test(text)) return "internship";
  if (/\bnew grad|graduate|fresher|entry[- ]level\b/.test(text))
    return "new-grad";
  if (/a16z|speedrun|wellfound/.test(provider)) return "startup";
  return "standard";
}

/**
 * Decide whether a normalized job matches the candidate's profile preferences.
 * Used during scanning so jobs that cannot fit are not stored or scored.
 * An empty/missing profile accepts every job (backward compatible).
 */
export function profileMatch(job = {}, profile = {}) {
  const mergedPrefs =
    (profile &&
      (profile.preferences || profile.structuredProfile?.preferences)) ||
    (profile && typeof profile === "object" ? profile : {}) ||
    {};
  const p = mergedPrefs && typeof mergedPrefs === "object" ? mergedPrefs : {};
  const reasons = [];
  const text = `${job.title || ""}\n${job.description || ""}`.toLowerCase();
  const configuredRoles = Array.isArray(p.roleFamilies)
    ? p.roleFamilies.filter(Boolean)
    : Array.isArray(profile?.roleFamilies)
      ? profile.roleFamilies.filter(Boolean)
      : [];
  if (configuredRoles.length) {
    // Use the same role and seniority rules as the eligibility check so jobs
    // that are senior, intermediate or outside the target roles are not kept.
    const config = buildEligibilityConfig(
      {
        ...p,
        targetRoles: configuredRoles,
        entryLevelOnly: profile?.entryLevelOnly !== false,
      },
      { preferences: p },
    );
    const review = evaluateEligibility(job, {}, config);
    if (review.gates.role.status === "fail")
      reasons.push("role_family_mismatch");
    if (review.gates.seniority.status === "fail")
      reasons.push("seniority_too_high");
  }
  const wantedTypes = Array.isArray(p.employmentTypes)
    ? p.employmentTypes.filter(Boolean)
    : [];
  if (wantedTypes.length) {
    const jobTypes = detectEmploymentTypes(job);
    if (
      !jobTypes.length &&
      /\b(working student|intern|internship|trainee)\b/i.test(job.title || "")
    )
      jobTypes.push("internship");
    if (jobTypes.length && !jobTypes.some((type) => wantedTypes.includes(type)))
      reasons.push("employment_type_mismatch");
  }
  const rawMax = p.maxYearsExperience ?? profile?.maxYearsExperience;
  const maxYears =
    rawMax === null || rawMax === undefined || rawMax === ""
      ? null
      : Number(rawMax);
  if (maxYears != null && Number.isFinite(maxYears)) {
    const years = extractYears(`${job.title || ""}\n${job.description || ""}`);
    if (years.min != null && years.min > maxYears)
      reasons.push("experience_too_high");
  }
  const minComp = p.minimumCompensation || profile?.minimumCompensation || null;
  if (minComp && typeof minComp === "object") {
    const amount = Number(minComp.amount);
    const currency = String(minComp.currency || "INR").toUpperCase();
    const basis = String(minComp.basis || "annual").toLowerCase();
    if (Number.isFinite(amount) && amount > 0) {
      const salaryText = [job.salaryText, job.salary, job.compensation, job.pay]
        .filter(Boolean)
        .join(" ");
      if (salaryText) {
        try {
          const pay = parsePay(salaryText);
          let annualAmount = amount;
          if (basis === "monthly") annualAmount = amount * 12;
          const rate =
            currency === "INR"
              ? 1
              : DEFAULT_FX_RATES?.[currency] || DEFAULT_FX_RATES?.USD || 1;
          const floorInr = annualAmount * rate;
          // Use annualInr from parsePay for comparison when currency differs.
          const jobAnnualInr = pay?.minAnnualInr ?? pay?.annualInr;
          if (
            Number.isFinite(jobAnnualInr) &&
            jobAnnualInr > 0 &&
            jobAnnualInr < floorInr
          )
            reasons.push("pay_below_floor");
        } catch {
          // Unparseable salary: do not reject.
        }
      }
    }
  }
  const avoid = Array.isArray(p.avoidKeywords) ? p.avoidKeywords : [];
  if (avoid.length) {
    if (
      avoid.some((kw) => kw && text.includes(String(kw).toLowerCase().trim()))
    )
      reasons.push("avoid_keyword");
  }
  const mustHave = Array.isArray(p.mustHaveKeywords) ? p.mustHaveKeywords : [];
  if (mustHave.length) {
    if (
      !mustHave.every(
        (kw) => !kw || text.includes(String(kw).toLowerCase().trim()),
      )
    )
      reasons.push("missing_must_have");
  }
  return { ok: reasons.length === 0, reasons };
}

export function dedupeJobs(jobs = []) {
  const merged = [];
  for (const job of jobs) {
    const hash = jobHash(job);
    const existing = merged.find((item) => {
      if (item.urlKey === job.url || item.applyKey === job.applyUrl)
        return true;
      if (item.dedupeKey === hash) return true;
      return (
        item.companyKey === job.companyKey &&
        item.locationKey === job.locationKey &&
        titleSimilarity(item.title, job.title) >= SIMILARITY_THRESHOLD
      );
    });
    if (!existing) {
      merged.push({ ...job, dedupeKey: hash });
      continue;
    }
    // Merge sources; keep the first posting's content and earliest date.
    const sourceList = [...existing.sources];
    for (const source of job.sources || []) {
      if (
        !sourceList.some(
          (item) =>
            item.provider === source.provider && item.url === source.url,
        )
      )
        sourceList.push(source);
    }
    existing.sources = sourceList;
    if (
      job.postedAt &&
      (!existing.postedAt || job.postedAt < existing.postedAt)
    )
      existing.postedAt = job.postedAt;
    existing.dateUnknown = !existing.postedAt;
    if (
      job.description.length > existing.description.length &&
      existing.guard?.verdict === "clean"
    )
      existing.description = job.description;
  }
  return merged;
}

function jobHash(job = {}) {
  const text = `${norm(job.company)}|${norm(job.title)
    .replace(/\b(senior|sr|junior|jr|ii|iii|i)\b/g, "")
    .replace(/\s+/g, " ")}|${norm(job.city || job.location)}`;
  return createHash("sha1").update(text).digest("hex").slice(0, 20);
}
function norm(value = "") {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function jobUrlKeys(job) {
  job.urlKey = job.url;
  job.applyKey = job.applyUrl;
  job.companyKey = norm(job.company);
  job.locationKey = norm(job.city || job.location.split(",")[0] || "");
  return job;
}

/**
 * Scan enabled providers, guard postings, normalize, dedupe and store results.
 * Incremental checkpoint lets a sleep/shutdown mid-run continue later.
 */
export async function runScan({
  registry,
  data = { jobs: [], scanRuns: [], settings: {} },
  profile = null,
  profileInput = null,
  entriesByProvider = {},
  now: _now = new Date(),
  clock = () => new Date(),
  budgetMs = SCAN_BUDGET_MS,
  sinceDays = null,
  company = null,
  dryRun = false,
  verify = false,
  scheduled = false,
  checkpoint = null,
  onCheckpoint = null,
  fetchImpl = null,
  verifyOptions = {},
} = {}) {
  const startedAt = clock();
  const enabled = registry
    .enabledProviders({ scheduled })
    .filter((provider) => {
      if (company && entriesByProvider[provider.id]) {
        const entries = entriesByProvider[provider.id];
        return entries.some((entry) =>
          String(entry.company || "")
            .toLowerCase()
            .includes(company.toLowerCase()),
        );
      }
      return true;
    });
  // Resolve profile: accept param, fall back to data.structuredProfile, then data.profile
  let resolvedProfile = profile || profileInput;
  if (!resolvedProfile && data && data.structuredProfile)
    resolvedProfile = data.structuredProfile;
  if (!resolvedProfile && data && data.profile) resolvedProfile = data.profile;
  const resolved = resolvedProfile;
  const profilePref =
    resolved && resolved.preferences && typeof resolved.preferences === "object"
      ? resolved.preferences
      : resolved && typeof resolved === "object"
        ? resolved
        : {};
  const filteredCount = { value: 0 };
  const checkpointState = checkpoint || {
    runId: `scan-${startedAt.getTime()}`,
    done: [],
    collected: [],
  };
  const collected = [...(checkpointState.collected || [])];
  const perProvider = [];
  let interrupted = false;
  const blacklist = [
    ...(data.settings?.blacklistCompanies || []),
    ...(data.settings?.providerBlacklist || []),
  ].map((item) => String(item).toLowerCase());
  const cutoff = sinceDays
    ? new Date(startedAt.getTime() - Number(sinceDays) * 86_400_000).getTime()
    : null;

  for (const provider of enabled) {
    if (checkpointState.done.includes(provider.id)) {
      perProvider.push({
        provider: provider.id,
        skipped: "already in checkpoint",
      });
      continue;
    }
    if (clock().getTime() - startedAt.getTime() > budgetMs) {
      interrupted = true;
      break;
    }
    let entries = entriesByProvider[provider.id] || [null];
    if (company)
      entries = entries.filter((entry) =>
        String(entry.company || "")
          .toLowerCase()
          .includes(company.toLowerCase()),
      );
    const overrides = fetchImpl ? { fetchImpl } : {};
    const result = await registry.runProvider(provider.id, entries, overrides);
    const guardedJobs = [];
    let providerFiltered = 0;
    for (const raw of result.jobs || []) {
      const normalized = normalizeJob(raw, {
        provider: provider.id,
        providerLabel: provider.label,
        now: clock(),
      });
      if (!normalized) continue;
      jobUrlKeys(normalized);
      // --- profile preference filter ---
      const { ok, reasons } = profileMatch(normalized, profilePref);
      if (!ok) {
        providerFiltered += 1;
        filteredCount.value += 1;
        perProvider.push({
          provider: provider.id,
          filtered: normalized.url,
          reasons,
        });
        continue;
      }
      // --------------------------------
      if (
        blacklist.some(
          (name) => name && normalized.company.toLowerCase().includes(name),
        )
      ) {
        perProvider.push({
          provider: provider.id,
          blacklisted: normalized.url,
        });
        continue;
      }
      if (
        cutoff &&
        normalized.postedAt &&
        new Date(normalized.postedAt).getTime() < cutoff
      )
        continue;
      normalized.insights = jobInsights(normalized, { preferences: profilePref });
      const guard = postingGuard({
        text: `${normalized.title}\n${normalized.description}`,
      });
      normalized.guard = { verdict: guard.verdict, findings: guard.findings };
      if (guard.verdict === "blocked") {
        normalized.status = "blocked";
        normalized.blockedReason = guard.findings
          .filter((item) => item.severity === "blocked")
          .map((item) => item.type)
          .join(",");
        perProvider.push({
          provider: provider.id,
          blocked: normalized.url,
          reason: normalized.blockedReason,
        });
        continue;
      }
      normalized.description = guard.cleanText;
      normalized.excludeFromAutoApply = guard.verdict === "suspicious";
      guardedJobs.push(normalized);
      collected.push(normalized);
    }
    perProvider.push({
      provider: provider.id,
      ok: result.ok,
      count: result.count || 0,
      kept: guardedJobs.length,
      filtered: providerFiltered,
      error: result.error || (result.errors || []).join("; ") || null,
      ms: result.ms || 0,
    });
    checkpointState.done.push(provider.id);
    if (typeof onCheckpoint === "function")
      await onCheckpoint({ ...checkpointState, collected });
  }

  const deduped = dedupeJobs(collected);
  const existing = data.jobs || [];
  let newCount = 0;
  const merged = [...existing];
  for (const job of deduped) {
    const match = merged.find(
      (item) =>
        item.url === job.url ||
        (item.sources || []).some((source) =>
          job.sources.some(
            (other) =>
              other.provider === source.provider && other.url === source.url,
          ),
        ) ||
        (norm(item.company) === norm(job.company) &&
          norm(item.city || item.location) === norm(job.city || job.location) &&
          titleSimilarity(item.title, job.title) >= SIMILARITY_THRESHOLD),
    );
    if (match) {
      for (const source of job.sources) {
        if (
          !(match.sources || []).some(
            (item) =>
              item.provider === source.provider && item.url === source.url,
          )
        )
          (match.sources = match.sources || []).push(source);
      }
      continue;
    }
    const stored = {
      ...job,
      id: job.id || `job-${jobHash(job)}-${merged.length}`,
    };
    delete stored.firstSeenAtRaw;
    merged.push(stored);
    newCount += 1;
  }
  const failed = perProvider.filter((item) => item.ok === false);
  const summary = {
    id: checkpointState.runId,
    startedAt: startedAt.toISOString(),
    finishedAt: clock().toISOString(),
    checkedBoards: enabled.length,
    providersOk: perProvider.filter((item) => item.ok).length,
    failed: failed.length,
    newJobs: newCount,
    totalCollected: collected.length,
    deduped: deduped.length,
    blockedByGuard: perProvider.filter((item) => item.blocked).length,
    interrupted,
    resumable: interrupted,
    perProvider,
    tokensUsed: 0,
    cost: "zero LLM tokens",
    verify: Boolean(verify),
    filteredByProfile: filteredCount.value,
  };
  if (!dryRun) {
    data.jobs = merged;
    data.scanRuns = [summary, ...(data.scanRuns || [])].slice(0, 50);
    data.scanCheckpoint = interrupted
      ? {
          runId: checkpointState.runId,
          done: checkpointState.done,
          collected,
          startedAt: startedAt.toISOString(),
        }
      : null;
  }
  let verifyResults = null;
  if (verify && !dryRun) {
    const { verifyExpiredJobs } = await import("./liveness.mjs");
    verifyResults = await verifyExpiredJobs({
      data,
      fetchImpl,
      ...verifyOptions,
    });
  }
  return {
    summary,
    jobs: dryRun
      ? deduped
      : data.jobs.filter(
          (job) => job.firstSeenAt === startedAt.toISOString() || newCount >= 0,
        ),
    checkpoint: checkpointState,
    exitCode: enabled.length > 0 && failed.length === enabled.length ? 2 : 0,
    verifyResults,
  };
}
