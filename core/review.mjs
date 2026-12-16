import { evaluateEligibility } from "../eligibility.mjs";
import { buildEligibilityConfig } from "../eligibility-config.mjs";
import { preferenceSnapshot } from "../preferences.mjs";
import { scoreProfileRelevance } from "../job-ranking.mjs";

export const SUPPORTED_PROVIDERS = Object.freeze([
  "greenhouse",
  "lever",
  "ashby",
  "smartrecruiters",
]);

export function normalizeSources(sources) {
  if (!Array.isArray(sources)) return [];
  return sources
    .slice(0, 40)
    .map((item) => ({
      provider: String(item.provider || "").toLowerCase(),
      board: String(item.board || "").trim(),
      company: String(item.company || "")
        .trim()
        .slice(0, 120),
    }))
    .filter(
      (x) =>
        SUPPORTED_PROVIDERS.includes(x.provider) &&
        /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(x.board),
    );
}

export function boardsByProvider(sources) {
  const normalized = normalizeSources(sources);
  return Object.fromEntries(
    SUPPORTED_PROVIDERS.map((provider) => [
      provider,
      normalized
        .filter((item) => item.provider === provider)
        .map((item) => ({
          slug: item.board,
          ...(item.company ? { company: item.company } : {}),
        })),
    ]),
  );
}

export function eligibilityForJob(job, data) {
  const eligibilityReview = evaluateEligibility(
    job,
    data?.profile || {},
    buildEligibilityConfig(data?.settings || {}),
  );
  eligibilityReview.preferenceSnapshot = preferenceSnapshot(
    data?.settings || {},
  );
  const location = eligibilityReview.gates.location;
  const eligibility =
    eligibilityReview.decision === "fail"
      ? "blocked"
      : eligibilityReview.decision === "review"
        ? "unknown"
        : /india/i.test(`${job.location} ${location.evidence}`)
          ? "india"
          : /worldwide/i.test(location.evidence)
            ? "remote"
            : "sponsor";
  return { eligibilityReview, eligibility };
}

export function reviewJob(job, data) {
  const { eligibilityReview, eligibility } = eligibilityForJob(job, data);
  const profileRelevance = scoreProfileRelevance(
    job,
    data?.profile || {},
    data?.settings || {},
  );
  return {
    ...job,
    eligibility,
    eligibilityReview,
    profileRelevance,
  };
}

export function mergeJobs(existing, discovered, data) {
  const list = Array.isArray(existing) ? existing : [];
  const byUrl = new Map(list.map((j) => [j.url, j]));
  const additions = [];
  for (const raw of discovered || []) {
    const job = reviewJob(
      {
        ...raw,
        compensation: raw.compensation || "",
        status: "new",
        updatedAt: new Date().toISOString(),
        demo: false,
      },
      data,
    );
    const prior = job.url && byUrl.get(job.url);
    if (prior) {
      Object.assign(prior, {
        description: job.description || prior.description,
        location: job.location || prior.location,
        compensation: job.compensation || prior.compensation,
        source: job.source,
        sourceName: job.sourceName || prior.sourceName,
        sourceUrl: job.sourceUrl || prior.sourceUrl,
        sourceId: job.sourceId,
        postedAt: job.postedAt,
        eligibility: job.eligibility,
        eligibilityReview: job.eligibilityReview,
        profileRelevance: job.profileRelevance,
      });
    } else {
      additions.push(job);
      if (job.url) byUrl.set(job.url, job);
    }
  }
  return [...additions, ...list];
}
