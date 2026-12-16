import { weeklyReferralProgress } from "../outreach/engine.mjs";

export const RESOLVED_STATES = [
  "replied",
  "interview",
  "offer",
  "rejected",
  "closed",
];
export const OUTCOME_STATES = ["replied", "interview", "offer"];
export const STALE_DAYS = 14;
export const THRESHOLD_SAMPLE_MIN = 30;

const STAGE_ORDER = [
  "found",
  "approved",
  "applied",
  "replied",
  "interview",
  "offer",
];
const STAGE_FOR_STATE = {
  draft: "approved",
  approved: "approved",
  queued: "approved",
  submitted: "applied",
  applied: "applied",
  replied: "replied",
  interview: "interview",
  offer: "offer",
};

function jobFor(data, app) {
  return (data.jobs || []).find((job) => job.id === app.jobId) || app.job || {};
}

function rate(part, total) {
  return total ? Math.round((part / total) * 100) : 0;
}

function groupRates(
  applications,
  data,
  keyFn,
  outcome = (app) => OUTCOME_STATES.includes(app.state),
) {
  const groups = {};
  for (const app of applications) {
    const key = String(keyFn(app, data) || "unknown");
    if (!groups[key])
      groups[key] = {
        total: 0,
        applied: 0,
        replied: 0,
        interview: 0,
        offer: 0,
      };
    groups[key].total += 1;
    if (
      app.state !== "draft" &&
      app.state !== "approved" &&
      app.state !== "queued"
    ) {
      groups[key].applied += 1;
      if (outcome(app)) groups[key].replied += 1;
      if (["interview", "offer"].includes(app.state))
        groups[key].interview += 1;
      if (app.state === "offer") groups[key].offer += 1;
    }
  }
  return Object.fromEntries(
    Object.entries(groups).map(([key, value]) => [
      key,
      { ...value, responseRate: rate(value.replied, value.applied) },
    ]),
  );
}

function scoreBand(score) {
  const value = Number(score || 0);
  if (value >= 80) return "80-100";
  if (value >= 70) return "70-79";
  if (value >= 60) return "60-69";
  return "<60";
}

function companySizeBand(job = {}) {
  const size = Number(job.companySize || job.employees || 0);
  if (!size) return "unknown";
  if (size < 50) return "startup (<50)";
  if (size <= 500) return "mid (50-500)";
  return "large (500+)";
}

function dayKey(iso) {
  if (!iso) return "unknown";
  return new Date(iso).toLocaleDateString("en-US", {
    weekday: "short",
    timeZone: "UTC",
  });
}

function timeBand(iso) {
  if (!iso) return "unknown";
  const hour = new Date(iso).getUTCHours();
  if (hour < 12) return "morning";
  if (hour < 17) return "afternoon";
  return "evening";
}

/**
 * Aggregate funnel, response rates and suggestions from real workspace data.
 */
export function weeklyReport({ data = {}, now = new Date() } = {}) {
  const apps = (data.applications || []).filter(Boolean);
  const jobs = data.jobs || [];
  const counts = {
    found: jobs.length,
    approved: 0,
    applied: 0,
    replied: 0,
    interview: 0,
    offer: 0,
  };
  for (const app of apps) {
    const stage = STAGE_FOR_STATE[app.state] || "approved";
    counts.approved += 1;
    const idx = STAGE_ORDER.indexOf(stage);
    if (idx >= STAGE_ORDER.indexOf("applied")) counts.applied += 1;
    if (idx >= STAGE_ORDER.indexOf("replied")) counts.replied += 1;
    if (idx >= STAGE_ORDER.indexOf("interview")) counts.interview += 1;
    if (idx >= STAGE_ORDER.indexOf("offer")) counts.offer += 1;
  }
  const funnel = STAGE_ORDER.map((stage, index) => ({
    stage,
    count: counts[stage],
    conversionFromPrevious:
      index === 0 ? 100 : rate(counts[stage], counts[STAGE_ORDER[index - 1]]),
  }));
  const applied = apps.filter(
    (app) => STAGE_ORDER.indexOf(STAGE_FOR_STATE[app.state] || "approved") >= 2,
  );
  const responseRateBySource = groupRates(
    applied,
    data,
    (app, d) => jobFor(d, app).source || app.source,
  );
  const responseRateByLane = groupRates(
    applied,
    data,
    (app, d) => jobFor(d, app).lane || "standard",
  );
  const responseRateByResume = groupRates(
    applied,
    data,
    (app) => app.resumeId || app.resumeVersion || app.resumeFamily || "default",
  );
  const responseRateByScoreBand = groupRates(applied, data, (app, d) =>
    scoreBand((jobFor(d, app).score ?? app.score) || 0),
  );
  const responseRateByCompanySize = groupRates(applied, data, (app, d) =>
    companySizeBand(jobFor(d, app)),
  );
  const responseRateByDay = groupRates(applied, data, (app) =>
    dayKey(app.submittedAt || app.createdAt),
  );
  const responseRateByTime = groupRates(applied, data, (app) =>
    timeBand(app.submittedAt || app.createdAt),
  );
  const responseRateByTemplate = groupRates(
    data.outreachEvents || [],
    data,
    (event) => event.template || event.kind || "referral",
    (event) => event.type === "replied" || event.outcome === "replied",
  );

  const stale = [];
  for (const app of applied) {
    if (!["submitted", "applied"].includes(app.state)) continue;
    const last = new Date(
      app.lastActivityAt || app.submittedAt || app.createdAt || 0,
    ).getTime();
    const days = Math.floor((now.getTime() - last) / 86_400_000);
    if (days > STALE_DAYS)
      stale.push({
        applicationId: app.id,
        company: app.company || jobFor(data, app).company || "",
        role: app.jobTitle || jobFor(data, app).title || "",
        daysSince: days,
        suggestion: "Send a follow-up or close it",
      });
  }

  const resolved = apps.filter((app) => RESOLVED_STATES.includes(app.state));
  const tuner = thresholdTuner({ data, now });
  const suggestions = buildSuggestions({
    data,
    applied,
    resolved,
    responseRateBySource,
    responseRateByResume,
    responseRateByScoreBand,
    stale,
    tuner,
    now,
  });
  const referrals = weeklyReferralProgress(data, now);
  const report = {
    generatedAt: now.toISOString(),
    funnel,
    counts,
    responseRates: {
      overall: rate(
        apps.filter((app) => OUTCOME_STATES.includes(app.state)).length,
        applied.length,
      ),
      bySource: responseRateBySource,
      byLane: responseRateByLane,
      byResume: responseRateByResume,
      byScoreBand: responseRateByScoreBand,
      byCompanySize: responseRateByCompanySize,
      byDay: responseRateByDay,
      byTime: responseRateByTime,
      byTemplate: responseRateByTemplate,
    },
    topSuggestions: suggestions.slice(0, 3),
    referrals,
    stale,
    tuner,
    estimated: true,
    note: "Rates use your stored applications and outreach events.",
  };
  return report;
}

/** Suggest threshold/cap changes only after >= 30 resolved applications. */
export function thresholdTuner({ data = {}, now: _now = new Date() } = {}) {
  const threshold = Number(data.settings?.scoreThreshold ?? 60);
  const cap = Number(data.settings?.dailyApplyCap ?? 15);
  const resolved = (data.applications || []).filter((app) =>
    RESOLVED_STATES.includes(app.state),
  );
  const base = {
    resolvedCount: resolved.length,
    minimumSample: THRESHOLD_SAMPLE_MIN,
    currentThreshold: threshold,
    currentCap: cap,
    ready: resolved.length >= THRESHOLD_SAMPLE_MIN,
    proposal: null,
    evidence: [],
  };
  if (!base.ready) return base;
  const withScore = resolved.map((app) => ({
    app,
    score: Number(
      app.job?.score ??
        (data.jobs || []).find((job) => job.id === app.jobId)?.score ??
        0,
    ),
    success: OUTCOME_STATES.includes(app.state),
  }));
  const high = withScore.filter((item) => item.score >= threshold);
  const low = withScore.filter((item) => item.score < threshold);
  const highSuccess = high.filter((item) => item.success).length;
  const lowSuccess = low.filter((item) => item.success).length;
  const highRate = rate(highSuccess, high.length);
  const lowRate = rate(lowSuccess, low.length);
  base.evidence.push(
    `${resolved.length} resolved applications: ${highRate}% response at score >= ${threshold} (${high.length} apps) vs ${lowRate}% below ${threshold} (${low.length} apps).`,
  );
  if (low.length >= 8 && lowRate <= highRate / 2 && high.length >= 5) {
    base.proposal = {
      field: "scoreThreshold",
      from: threshold,
      to: Math.min(95, threshold + 10),
      reason: `Applications below score ${threshold} reply much less often (${lowRate}% vs ${highRate}%).`,
    };
  } else if (
    high.length >= 10 &&
    highRate < 5 &&
    low.length >= 5 &&
    base.suggestionOnly !== false
  ) {
    base.proposal = {
      field: "dailyApplyCap",
      from: cap,
      to: Math.max(5, cap - 5),
      reason: `Response rate at score >= ${threshold} is only ${highRate}% across ${high.length} applications. Send fewer, better applications.`,
    };
  }
  return base;
}

/** Owner accepts or ignores a tuner proposal. Never auto-changes settings. */
export function applyTunerDecision({
  data = {},
  decision = "ignore",
  now = new Date(),
} = {}) {
  const report = thresholdTuner({ data, now });
  if (!report.proposal)
    return { changed: false, reason: "No proposal available." };
  if (!data.settings) data.settings = {};
  if (decision === "accept") {
    data.settings[report.proposal.field] = report.proposal.to;
    return {
      changed: true,
      field: report.proposal.field,
      value: report.proposal.to,
    };
  }
  return { changed: false, ignored: true };
}

function pickWeights(group = {}, _key = "resume") {
  const best = Object.entries(group)
    .filter(([, value]) => value.applied >= 3)
    .sort((a, b) => b[1].responseRate - a[1].responseRate)[0];
  return best ? { key: best[0], value: best[1] } : null;
}

/**
 * Resume and template win-rate tie-breakers. Off by default: return a tie
 * breaker only when settings.winRateTiebreaker is true.
 */
export function winRateTiebreaker(data = {}) {
  if (!data.settings?.winRateTiebreaker)
    return { enabled: false, resume: null, template: null };
  const report = weeklyReport({ data, now: new Date() });
  return {
    enabled: true,
    resume: pickWeights(report.responseRates.byResume, "resumeId"),
    template: pickWeights(report.responseRates.byTemplate, "template"),
    note: "Use only to break ties between similar jobs or templates.",
  };
}

function buildSuggestions({
  data,
  applied,
  resolved,
  responseRateBySource,
  responseRateByResume,
  responseRateByScoreBand,
  stale,
  tuner,
}) {
  const suggestions = [];
  if (tuner.ready && tuner.proposal)
    suggestions.push({
      kind: "threshold",
      text: `${tuner.proposal.reason} Consider changing ${tuner.proposal.field} from ${tuner.proposal.from} to ${tuner.proposal.to}.`,
    });
  if (stale.length)
    suggestions.push({
      kind: "stale",
      text: `${stale.length} application${stale.length === 1 ? "" : "s"} had no news for ${STALE_DAYS}+ days. Send a follow-up or close them.`,
    });
  const bestDay = Object.entries(
    (applied || []).reduce((acc, app) => {
      const day = dayKey(app.submittedAt || app.createdAt);
      acc[day] = (acc[day] || 0) + 1;
      return acc;
    }, {}),
  ).sort((a, b) => b[1] - a[1])[0];
  if (bestDay && bestDay[1] >= 5)
    suggestions.push({
      kind: "timing",
      text: `Most of your applications went out on ${bestDay[0]} (${bestDay[1]}). Spread sends earlier in the week if that day is crowded.`,
    });
  const weakResume = Object.entries(responseRateByResume || {}).find(
    ([, value]) => value.applied >= 5 && value.responseRate === 0,
  );
  if (weakResume)
    suggestions.push({
      kind: "resume",
      text: `Resume "${weakResume[0]}" has 0% response across ${weakResume[1].applied} applications. Retire or revise it.`,
    });
  const bestSource = Object.entries(responseRateBySource || {})
    .filter(([, value]) => value.applied >= 3)
    .sort((a, b) => b[1].responseRate - a[1].responseRate)[0];
  if (bestSource)
    suggestions.push({
      kind: "source",
      text: `Apply more through ${bestSource[0]}: ${bestSource[1].responseRate}% response rate across ${bestSource[1].applied} applications.`,
    });
  if (
    responseRateByScoreBand &&
    (responseRateByScoreBand["<60"]?.applied || 0) >= 5
  )
    suggestions.push({
      kind: "threshold_low",
      text: `You sent ${responseRateByScoreBand["<60"].applied} applications below score 60. Raise the threshold or review the score reasons.`,
    });
  const referrals = weeklyReferralProgress(data);
  if (!referrals.onTrack)
    suggestions.push({
      kind: "referral",
      text: `Referral goal: ${referrals.sent}/${referrals.goal} messages sent this week. ${referrals.remaining} to go.`,
    });
  return suggestions;
}

export function weeklyReportText(report) {
  const lines = [
    "Northstar weekly report",
    "",
    "Funnel:",
    ...report.funnel.map(
      (row) => `- ${row.stage}: ${row.count} (${row.conversionFromPrevious}%)`,
    ),
    "",
    `Overall response rate: ${report.responseRates.overall}%`,
    `Referral goal: ${report.referrals.sent}/${report.referrals.goal}`,
    "",
    "Top suggestions:",
    ...(report.topSuggestions.length
      ? report.topSuggestions.map((item, index) => `${index + 1}. ${item.text}`)
      : ["No suggestions yet. Add more applications first."]),
  ];
  return lines.join("\n");
}
