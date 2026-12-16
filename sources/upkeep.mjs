// Adapted from career-ops (https://github.com/career-ops-hq/career-ops, MIT, Copyright (c) Santiago Fernandez de Valderrama) and ai-job-search (https://github.com/ai-job-search-dev/ai-job-search, MIT, Copyright (c) Mads Lorentzen and contributors). See NOTICE.md and docs/ATTRIBUTION.md.
import { jobHash } from "../core/jobs-quality.mjs";
import { detectGhost } from "../core/jobs-quality.mjs";
import { SCAN_BUDGET_MS } from "./scanner.mjs";
import { createRegistry } from "./registry.mjs";
import { runScan } from "./scanner.mjs";

/** Dead/empty board detection based on consecutive provider run results. */
export function updateBoardHealth({
  data = {},
  perProvider = [],
  now = new Date(),
  deadRunThreshold = 3,
  emptyRunThreshold = 3,
} = {}) {
  const boards = (data.boardHealth = data.boardHealth || {});
  const notifications = [];
  for (const item of perProvider) {
    if (!item?.provider) continue;
    const record = (boards[item.provider] = boards[item.provider] || {
      consecutiveFailures: 0,
      consecutiveEmpty: 0,
      disabled: false,
    });
    if (item.brokenSchema || item.ok === false) record.consecutiveFailures += 1;
    else record.consecutiveFailures = 0;
    if (item.ok === true && item.count === 0) record.consecutiveEmpty += 1;
    else if (item.ok === true) record.consecutiveEmpty = 0;
    record.lastCheckedAt = now.toISOString();
    if (!record.disabled && record.consecutiveFailures >= deadRunThreshold) {
      record.disabled = true;
      record.disabledReason = "repeated failures (dead board)";
      if (data.settings) {
        data.settings.providers = data.settings.providers || {};
        data.settings.providers[item.provider] = {
          ...(data.settings.providers[item.provider] || {}),
          enabled: false,
        };
      }
      notifications.push({
        kind: "provider_auto_disabled",
        provider: item.provider,
        reason: record.disabledReason,
      });
    } else if (
      !record.disabled &&
      record.consecutiveEmpty >= emptyRunThreshold
    ) {
      record.disabled = true;
      record.disabledReason = "empty board for repeated runs";
      if (data.settings) {
        data.settings.providers = data.settings.providers || {};
        data.settings.providers[item.provider] = {
          ...(data.settings.providers[item.provider] || {}),
          enabled: false,
        };
      }
      notifications.push({
        kind: "provider_auto_disabled",
        provider: item.provider,
        reason: record.disabledReason,
      });
    }
  }
  return { boards, notifications };
}

/** Repost/ghost, closing-soon and role-change radar over stored jobs. */
export function upkeepJobs({
  data = {},
  now = new Date(),
  closingSoonDays = 3,
} = {}) {
  const hashes = new Map();
  for (const job of data.jobs || []) {
    const hash = jobHash(job);
    hashes.set(hash, (hashes.get(hash) || 0) + 1);
  }
  const repostedHashes = [];
  for (const [hash, count] of hashes) if (count > 1) repostedHashes.push(hash);
  for (const job of data.jobs || []) {
    job.repostedSameText = repostedHashes.includes(jobHash(job));
    const ghost = detectGhost({
      job,
      data,
      now,
      previouslySeenHashes: repostedHashes,
    });
    job.ghost = ghost.ghost;
    job.ghostFlags = ghost.flags;
    const deadline = job.applicationDeadline || job.closingDate || job.closesAt;
    if (deadline) {
      const days = Math.ceil(
        (new Date(deadline).getTime() - now.getTime()) / 86_400_000,
      );
      job.daysToClose = days;
      job.closingSoon = days >= 0 && days <= closingSoonDays;
    } else {
      job.closingSoon = false;
    }
  }
  return data.jobs || [];
}

export function roleChangeRadar({ data = {}, watchlistJobs = [] } = {}) {
  const watched = new Set(
    (data.watchlist || []).map((item) => item.name.toLowerCase()),
  );
  const alerts = [];
  const seen = data.watchlistSeenJobs || {};
  for (const job of watchlistJobs) {
    const company = String(job.company || "").toLowerCase();
    if (!watched.size || watched.has(company)) {
      const key = `${company}:${job.title}`;
      if (!(seen[company] || []).includes(key)) {
        alerts.push({
          kind: "role_change",
          company: job.company,
          title: job.title,
          url: job.url,
          message: `New role at watched company ${job.company}: ${job.title}`,
        });
        seen[company] = [...(seen[company] || []), key];
      }
    }
  }
  data.watchlistSeenJobs = seen;
  return alerts;
}

/** Funded-company discovery from public structured feeds only (review-first). */
export function discoverFundedCompanies({ fundedFeed = [], data = {} } = {}) {
  const existing = new Set(
    (data.companies || []).map((item) =>
      String(item.company || item.name).toLowerCase(),
    ),
  );
  const suggestions = [];
  for (const item of fundedFeed) {
    const name = item.company || item.name;
    if (!name || existing.has(String(name).toLowerCase())) continue;
    suggestions.push({
      company: name,
      round: item.round || "",
      amount: item.amount || "",
      source: item.source || "public-feed",
      needsReview: true,
      autoAdded: false,
    });
  }
  data.fundedCompanySuggestions = suggestions;
  return suggestions;
}

/** Scan task helper used by the daemon/CLI. */
export async function runScheduledScan({
  data,
  registryOptions = {},
  scanOptions = {},
  now = new Date(),
} = {}) {
  const registry = await createRegistry({
    ...registryOptions,
    settings: data.settings || {},
  });
  try {
    const result = await runScan({
      registry,
      data,
      now,
      scheduled: true,
      ...scanOptions,
    });
    const upkeep = updateBoardHealth({
      data,
      perProvider: result.summary.perProvider,
      now,
    });
    return { ...result, upkeep };
  } finally {
    registry.close();
  }
}
export { SCAN_BUDGET_MS };
