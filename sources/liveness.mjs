// Adapted from career-ops (https://github.com/career-ops-hq/career-ops, MIT, Copyright (c) Santiago Fernandez de Valderrama) and ai-job-search (https://github.com/ai-job-search-dev/ai-job-search, MIT, Copyright (c) Mads Lorentzen and contributors). See NOTICE.md and docs/ATTRIBUTION.md.
import { createRobotsChecker } from "../security/robots.mjs";

export const EXPIRED_PATTERNS = [
  /position (?:has been )?filled/i,
  /no longer accepting applications/i,
  /job (?:posting )?(?:has )?expired/i,
  /this job is no longer available/i,
  /applications? (?:are|is) closed/i,
];

/** API/HEAD-first liveness check with robots-checked HTML fallback only. */
export async function checkJobLiveness(
  job = {},
  {
    fetchImpl = fetch,
    robots = createRobotsChecker({}),
    now = new Date(),
  } = {},
) {
  const url = job.applyUrl || job.url;
  if (!url) return { id: job.id, state: "unknown", reason: "no_url" };
  let response;
  try {
    response = await fetchImpl(url, {
      method: "HEAD",
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
      headers: {
        "user-agent":
          "NorthstarJobAgent/1.0 (+https://github.com/tharungowdapr/job-search-agent)",
      },
    });
  } catch (error) {
    return {
      id: job.id,
      state: "unknown",
      reason: error.message,
      checkedAt: now.toISOString(),
    };
  }
  if (
    response.status === 405 ||
    response.status === 501 ||
    response.status === 403
  ) {
    // HEAD unsupported or blocked: GET only if robots.txt allows it.
    const allowed = await robots.check(url);
    if (!allowed.allowed)
      return {
        id: job.id,
        state: "unknown",
        reason: "robots_disallow",
        checkedAt: now.toISOString(),
      };
    try {
      response = await fetchImpl(url, {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
        headers: {
          "user-agent":
            "NorthstarJobAgent/1.0 (+https://github.com/tharungowdapr/job-search-agent)",
        },
      });
      const text =
        typeof response.text === "function"
          ? (await response.text()).slice(0, 50_000)
          : "";
      if (response.status === 404 || response.status === 410)
        return {
          id: job.id,
          state: "expired",
          status: response.status,
          checkedAt: now.toISOString(),
        };
      if (EXPIRED_PATTERNS.some((pattern) => pattern.test(text)))
        return {
          id: job.id,
          state: "expired",
          status: response.status,
          reason: "expired_pattern",
          checkedAt: now.toISOString(),
        };
    } catch (error) {
      return {
        id: job.id,
        state: "unknown",
        reason: error.message,
        checkedAt: now.toISOString(),
      };
    }
  }
  if (response.status === 404 || response.status === 410)
    return {
      id: job.id,
      state: "expired",
      status: response.status,
      checkedAt: now.toISOString(),
    };
  if (response.status >= 200 && response.status < 400)
    return {
      id: job.id,
      state: "live",
      status: response.status,
      checkedAt: now.toISOString(),
    };
  if (response.status === 429 || response.status === 403)
    return {
      id: job.id,
      state: "unknown",
      reason: `http_${response.status}`,
      status: response.status,
      checkedAt: now.toISOString(),
    };
  return {
    id: job.id,
    state: "unknown",
    status: response.status,
    checkedAt: now.toISOString(),
  };
}

/** Weekly/after-scan sweep with polite pacing and +30 day expiry marking. */
export async function verifyExpiredJobs({
  data,
  limit = 25,
  delayMs = 300,
  sleepImpl = (ms) => new Promise((r) => setTimeout(r, ms)),
  ...options
} = {}) {
  const candidates = (data.jobs || [])
    .filter((job) => !["expired", "archived", "applied"].includes(job.status))
    .slice(0, limit);
  const results = [];
  for (const job of candidates) {
    const result = await checkJobLiveness(job, options);
    results.push(result);
    job.lastCheckedAt = result.checkedAt;
    job.liveness = result.state;
    if (result.state === "expired") job.status = "expired";
    if (delayMs) await sleepImpl(delayMs);
  }
  data.lastLivenessSweepAt = new Date().toISOString();
  return {
    checked: results.length,
    expired: results.filter((item) => item.state === "expired").length,
    results,
  };
}
