// Adapted from career-ops (https://github.com/career-ops-hq/career-ops, MIT, Copyright (c) Santiago Fernandez de Valderrama) and ai-job-search (https://github.com/ai-job-search-dev/ai-job-search, MIT, Copyright (c) Mads Lorentzen and contributors). See NOTICE.md and docs/ATTRIBUTION.md.
import { createHash } from "node:crypto";
import { postingGuard } from "../security/posting-guard.mjs";
import { normalizeLocation } from "./providers/_shared.mjs";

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
    for (const raw of result.jobs || []) {
      const normalized = normalizeJob(raw, {
        provider: provider.id,
        providerLabel: provider.label,
        now: clock(),
      });
      if (!normalized) continue;
      jobUrlKeys(normalized);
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
