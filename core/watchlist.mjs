import { isFresh, qualityScore } from "./jobs-quality.mjs";

export const WATCHLIST_POLL_MS = 6 * 3600_000;

export function normalizeWatchlistEntry(entry = {}) {
  const name = String(entry.name || entry.company || "").trim();
  if (!name) throw new Error("Watchlist entry needs a company name.");
  return {
    id: entry.id || `watch-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
    name: name.slice(0, 120),
    provider: entry.provider || null,
    board: entry.board || null,
    url: entry.url || null,
    roleFamilies: Array.isArray(entry.roleFamilies) ? entry.roleFamilies : [],
    createdAt: entry.createdAt || new Date().toISOString(),
  };
}

export function addWatchlistCompany(data, entry) {
  const normalized = normalizeWatchlistEntry(entry);
  if (!Array.isArray(data.watchlist)) data.watchlist = [];
  const existing = data.watchlist.find(
    (item) =>
      item.id === normalized.id ||
      item.name.toLowerCase() === normalized.name.toLowerCase(),
  );
  if (existing) {
    Object.assign(existing, {
      ...normalized,
      id: existing.id,
      createdAt: existing.createdAt,
    });
    return existing;
  }
  data.watchlist.push(normalized);
  return normalized;
}

export function removeWatchlistCompany(data, idOrName) {
  if (!Array.isArray(data.watchlist)) return false;
  const before = data.watchlist.length;
  const key = String(idOrName || "").toLowerCase();
  data.watchlist = data.watchlist.filter(
    (item) => item.id.toLowerCase() !== key && item.name.toLowerCase() !== key,
  );
  return data.watchlist.length < before;
}

export function watchlistDue({ data = {}, now = new Date() } = {}) {
  const last = data.watchlistLastPolledAt
    ? new Date(data.watchlistLastPolledAt).getTime()
    : 0;
  return now.getTime() - last >= WATCHLIST_POLL_MS;
}

function roleFamilyTerms(roleFamilies = []) {
  const map = {
    "sde-backend": ["backend", "api", "server", "software engineer", "swe"],
    "sde-fullstack": ["fullstack", "full-stack", "software engineer", "web"],
    "ml-engineer": [
      "machine learning",
      "ml engineer",
      "ai engineer",
      "mlops",
      "data scientist",
    ],
    "data-analytics": ["data analyst", "analytics", "data engineer", "bi"],
    "ai-research": ["research", "research engineer", "research scientist"],
    intern: ["intern", "internship", "graduate", "new grad", "trainee"],
  };
  return [
    ...new Set(roleFamilies.flatMap((family) => map[family] || [family])),
  ];
}

/**
 * Instant alerts when a watched company posts a role matching the owner's role
 * families (or any role if no families are set).
 */
export function watchlistAlerts({
  data = {},
  newlyAddedJobs = [],
  now = new Date(),
  maxAlerts = 10,
} = {}) {
  const watchlist = data.watchlist || [];
  if (!watchlist.length || !newlyAddedJobs.length) return [];
  const families =
    data.watchedRoleFamilies ||
    data.structuredProfile?.preferences?.roleFamilies ||
    [];
  const terms = roleFamilyTerms(families).map((term) => term.toLowerCase());
  const alerts = [];
  for (const job of newlyAddedJobs) {
    const companyText =
      `${job.company || ""} ${job.sourceName || ""}`.toLowerCase();
    const entry = watchlist.find(
      (item) =>
        companyText.includes(item.name.toLowerCase()) ||
        (item.url && job.url && job.url.startsWith(item.url)),
    );
    if (!entry) continue;
    const title = `${job.title || ""} ${job.description || ""}`.toLowerCase();
    const matched = terms.filter((term) => title.includes(term));
    if (terms.length && !matched.length) continue;
    const quality = qualityScore({ job, baseScore: job.score || 0, data, now });
    alerts.push({
      watchedCompany: entry.name,
      jobId: job.id,
      title: job.title,
      company: job.company,
      url: job.url,
      score: quality.score,
      fresh: quality.fresh || isFresh(job, now),
      matchedRoleFamilies: matched,
      message: `${entry.name} posted ${job.title}${matched.length ? ` (matches ${matched[0]})` : ""}`,
    });
    if (alerts.length >= maxAlerts) break;
  }
  return alerts;
}
