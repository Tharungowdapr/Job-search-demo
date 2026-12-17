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
    buildEligibilityConfig(data?.settings || {}, data?.structuredProfile || {}),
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

export function fallbackJobScore(eligibilityDecision, relevanceScore = 0) {
  const base =
    eligibilityDecision === "pass"
      ? 80
      : eligibilityDecision === "review"
        ? 55
        : 15;
  const score = Math.max(
    0,
    Math.min(100, Math.round(base * 0.6 + Number(relevanceScore || 0) * 0.4)),
  );
  return {
    score,
    band: score >= 70 ? "strong" : score >= 45 ? "maybe" : "weak",
  };
}

export function reviewJob(job, data) {
  const { eligibilityReview, eligibility } = eligibilityForJob(job, data);
  const profileRelevance = scoreProfileRelevance(
    job,
    data?.structuredProfile?.schemaVersion === 1
      ? data.structuredProfile
      : data?.profile || {},
    data?.settings || {},
  );
  const scored = fallbackJobScore(
    eligibilityReview.decision,
    profileRelevance.score,
  );
  const hasEvaluationScore =
    job?.evaluation?.score !== undefined && job?.evaluation?.score !== null;
  const prefFiltered =
    eligibilityReview.gates.role.status === "fail" ||
    eligibilityReview.gates.seniority.status === "fail";
  return {
    ...job,
    eligibility,
    eligibilityReview,
    prefFiltered,
    profileRelevance,
    fitScore: job?.fitScore ?? profileRelevance.score,
    score: hasEvaluationScore ? job.score : scored.score,
    band: hasEvaluationScore ? job.band : scored.band,
  };
}

/**
 * After a scan: re-check eligibility, give every job a deterministic score and
 * build the daily shortlist digest. No LLM tokens are needed for this step.
 */
export function runPostScan(data, { now = new Date() } = {}) {
  let reviewed = 0;
  let scored = 0;
  data.jobs = (data.jobs || []).map((job) => {
    if (job.demo) return job;
    const next = reviewJob(job, data);
    reviewed += 1;
    if (Number.isFinite(Number(next.score))) scored += 1;
    return next;
  });
  const settings = data.settings || {};
  const threshold = Number(settings.scoreThreshold ?? 45) || 45;
  const topN = Number(settings.digestTopN || 10);
  const candidates = data.jobs
    .filter(
      (job) =>
        !job.demo &&
        !job.prefFiltered &&
        ["new", "digested"].includes(job.status || "new") &&
        job.guard?.verdict !== "blocked" &&
        job.verdict !== "skip" &&
        ["strong", "maybe"].includes(job.band) &&
        Number(job.score || 0) >= Math.min(threshold, 45) &&
        !(job.ghost?.ghost && Number(job.score || 0) < 55),
    )
    .sort((a, b) => Number(b.score || 0) - Number(a.score || 0))
    .slice(0, topN);
  let digest = null;
  if (candidates.length) {
    const stamp = now.toISOString();
    const ids = new Set(candidates.map((job) => job.id));
    data.jobs = data.jobs.map((job) =>
      ids.has(job.id) ? { ...job, status: "digested" } : job,
    );
    digest = {
      id: `digest-${stamp.slice(0, 10)}`,
      generatedAt: stamp,
      items: candidates.map((job) => ({
        jobId: job.id,
        title: job.title,
        company: job.company,
        url: job.url,
        score: job.score,
        band: job.band,
        eligibility: job.eligibilityReview?.decision || "review",
        fitReasons: [
          ...(job.profileRelevance?.reasons || []),
          ...(job.triage?.reasons || []),
        ].slice(0, 3),
        redFlags: job.evaluation?.redFlags || [],
        ghost: Boolean(job.ghost?.ghost),
        fast: false,
        fastThresholdHours: 48,
        resumeId:
          data.resumeSelections?.[job.id] ||
          data.jobResumeSelections?.[job.id] ||
          data.structuredProfile?.activeResumeId ||
          null,
        mode:
          data.settings?.autoSubmitApproved && data.settings?.autoApplyEnabled
            ? "auto"
            : "manual",
      })),
    };
    data.digest = digest;
    data.digests = [digest, ...(data.digests || [])].slice(0, 30);
  }
  return { reviewed, scored, digestItems: digest?.items?.length || 0 };
}

/** Deterministic fallback score for a job without a stored score. */
export function ensureJobScore(job, data) {
  if (Number.isFinite(Number(job?.score))) return job;
  const review = reviewJob(job, data || {});
  return { ...job, ...review };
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
