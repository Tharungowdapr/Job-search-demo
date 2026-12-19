// Adapted from career-ops (https://github.com/career-ops-hq/career-ops, MIT, Copyright (c) Santiago Fernandez de Valderrama) and ai-job-search (https://github.com/ai-job-search-dev/ai-job-search, MIT, Copyright (c) Mads Lorentzen and contributors). See NOTICE.md and docs/ATTRIBUTION.md.

export function normalizeFunnelStage(state = "") {
  const value = String(state).toLowerCase();
  if (["new", "saved", "queued"].includes(value)) return "saved";
  if (["applied", "submitted"].includes(value)) return "applied";
  if (["received", "acknowledged"].includes(value)) return "received";
  if (["assessment", "oa", "test"].includes(value)) return "assessment";
  if (["interview", "interviewing"].includes(value)) return "interview";
  if (["offer", "offered"].includes(value)) return "offer";
  if (["rejected", "declined", "closed", "withdrawn"].includes(value))
    return "closed";
  return "saved";
}

export function dedupeTracker(applications = []) {
  const seen = new Map();
  const duplicates = [];
  for (const app of applications) {
    const key = `${String(app.company || "").toLowerCase()}|${String(app.role || app.title || "").toLowerCase()}`;
    if (seen.has(key))
      duplicates.push({ keep: seen.get(key).id, duplicate: app.id, key });
    else seen.set(key, app);
  }
  return { unique: [...seen.values()], duplicates };
}

/** Follow-up cadence calculator + reminders. */
export function followUpCadence({
  applications = [],
  settings = {},
  now = new Date(),
} = {}) {
  const cadenceDays = Array.isArray(settings.followUpDays)
    ? settings.followUpDays
    : [7, 14];
  const reminders = [];
  for (const app of applications) {
    if (!app.appliedAt) continue;
    const stage = normalizeFunnelStage(app.state);
    if (!["applied", "received"].includes(stage)) continue;
    const applied = new Date(app.appliedAt);
    const days = Math.floor((now - applied) / 86_400_000);
    const sent = Number(app.followUpsSent || 0);
    const due = cadenceDays[sent];
    if (due === undefined) continue;
    if (days >= due)
      reminders.push({
        applicationId: app.id,
        company: app.company || "",
        role: app.role || app.title || "",
        daysSinceApplied: days,
        followUpNumber: sent + 1,
        dueOn: new Date(applied.getTime() + due * 86_400_000).toISOString(),
        status: "due",
      });
  }
  return reminders;
}

export function closeStale({
  applications = [],
  staleDays = 45,
  now = new Date(),
} = {}) {
  const closed = [];
  for (const app of applications) {
    if (!app.appliedAt) continue;
    const stage = normalizeFunnelStage(app.state);
    if (!["applied", "received", "assessment", "interview"].includes(stage))
      continue;
    const days = Math.floor((now - new Date(app.appliedAt)) / 86_400_000);
    if (days >= staleDays) {
      app.previousState = app.state;
      app.state = "closed";
      app.closedReason = `stale_${staleDays}_days`;
      app.closedAt = now.toISOString();
      closed.push(app);
    }
  }
  return closed;
}

export function trackerStats({ applications = [], now = new Date() } = {}) {
  const funnel = {};
  const bySource = {};
  const rejectionLatencies = [];
  for (const app of applications) {
    const stage = normalizeFunnelStage(app.state);
    funnel[stage] = (funnel[stage] || 0) + 1;
    const source = app.source || app.job?.source || "unknown";
    bySource[source] = bySource[source] || { total: 0, positive: 0 };
    bySource[source].total += 1;
    if (["received", "assessment", "interview", "offer"].includes(stage))
      bySource[source].positive += 1;
    if (stage === "closed" && app.appliedAt && app.closedAt) {
      rejectionLatencies.push(
        Math.max(
          0,
          Math.round(
            (new Date(app.closedAt) - new Date(app.appliedAt)) / 86_400_000,
          ),
        ),
      );
    }
  }
  const applied = applications.filter((app) => app.appliedAt);
  const avgPerWeek = applied.length
    ? Number(
        (
          applied.length /
          Math.max(
            1,
            (now -
              new Date(
                Math.min(...applied.map((app) => new Date(app.appliedAt))),
              )) /
              (7 * 86_400_000),
          )
        ).toFixed(2),
      )
    : 0;
  return {
    funnel,
    bySource: Object.fromEntries(
      Object.entries(bySource).map(([key, value]) => [
        key,
        {
          ...value,
          rate: value.total
            ? Math.round((value.positive / value.total) * 100)
            : 0,
        },
      ]),
    ),
    velocity: { applied: applied.length, avgPerWeek },
    rejectionLatencyDays: rejectionLatencies.length
      ? Math.round(
          rejectionLatencies.reduce((a, b) => a + b, 0) /
            rejectionLatencies.length,
        )
      : null,
    generatedAt: now.toISOString(),
  };
}

export function analyzePatterns({ applications = [], jobs = [] } = {}) {
  const jobById = new Map(jobs.map((job) => [job.id, job]));
  const groups = {
    source: {},
    ats: {},
    resume: {},
    scoreBand: {},
    companySize: {},
  };
  const bump = (bucket, key, positive) => {
    groups[bucket][key] = groups[bucket][key] || { total: 0, positive: 0 };
    groups[bucket][key].total += 1;
    if (positive) groups[bucket][key].positive += 1;
  };
  for (const app of applications) {
    const job = jobById.get(app.jobId) || app.job || {};
    const stage = normalizeFunnelStage(app.state);
    const positive = ["received", "assessment", "interview", "offer"].includes(
      stage,
    );
    const score = Number(app.score ?? job.score ?? 0);
    bump("source", app.source || job.source || "unknown", positive);
    bump("ats", job.ats || job.provider || "unknown", positive);
    bump(
      "resume",
      app.resumeFamily || app.resumeVariant || "default",
      positive,
    );
    bump(
      "scoreBand",
      score >= 80 ? "80-100" : score >= 60 ? "60-79" : "<60",
      positive,
    );
    bump(
      "companySize",
      app.companySize || job.companySize || "unknown",
      positive,
    );
  }
  const result = {};
  for (const [bucket, values] of Object.entries(groups))
    result[bucket] = Object.entries(values).map(([key, value]) => ({
      key,
      ...value,
      rate: value.total ? Math.round((value.positive / value.total) * 100) : 0,
    }));
  return result;
}

export function weeklyDigest({ data = {}, now = new Date() } = {}) {
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
  const applications = data.applications || [];
  const jobs = data.jobs || [];
  const newJobs = jobs.filter(
    (job) => job.firstSeenAt && new Date(job.firstSeenAt) >= weekAgo,
  ).length;
  const applied = applications.filter(
    (app) => app.appliedAt && new Date(app.appliedAt) >= weekAgo,
  ).length;
  const replies = (data.replyProposals || []).filter(
    (item) => item.createdAt && new Date(item.createdAt) >= weekAgo,
  ).length;
  const interviews = applications.filter(
    (app) => normalizeFunnelStage(app.state) === "interview",
  ).length;
  const dueFollowUps = followUpCadence({ applications, now }).length;
  const stats = trackerStats({ applications, now });
  return {
    generatedAt: now.toISOString(),
    periodStart: weekAgo.toISOString(),
    newJobs,
    applied,
    replies,
    interviews,
    dueFollowUps,
    funnel: stats.funnel,
    bySource: stats.bySource,
    patterns: analyzePatterns({ applications, jobs }),
  };
}

export function renderWeeklyHtml(digest = {}) {
  const esc = (value) =>
    String(value ?? "").replace(
      /[&<>"]/g,
      (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch],
    );
  const funnelRows = Object.entries(digest.funnel || {})
    .map(
      ([stage, count]) =>
        `<tr><td>${esc(stage)}</td><td>${esc(count)}</td></tr>`,
    )
    .join("");
  const sourceRows = Object.entries(digest.bySource || {})
    .map(
      ([source, value]) =>
        `<tr><td>${esc(source)}</td><td>${esc(value.total)}</td><td>${esc(value.rate)}%</td></tr>`,
    )
    .join("");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Northstar weekly digest</title>
<style>body{font-family:system-ui,sans-serif;max-width:760px;margin:2rem auto;padding:0 1rem;color:#1c2430}table{border-collapse:collapse;width:100%;margin:1rem 0}td,th{border:1px solid #d5dbe3;padding:.4rem .6rem;text-align:left}h1{font-size:1.4rem}.cards{display:flex;gap:1rem;flex-wrap:wrap}.card{border:1px solid #d5dbe3;border-radius:8px;padding:.8rem 1rem;min-width:120px}</style>
</head><body>
<h1>Northstar weekly digest</h1>
<p>Generated ${esc(digest.generatedAt)} (UTC). Times shown in Asia/Kolkata in the app.</p>
<div class="cards"><div class="card"><strong>${esc(digest.newJobs)}</strong><br>new jobs</div><div class="card"><strong>${esc(digest.applied)}</strong><br>applied</div><div class="card"><strong>${esc(digest.replies)}</strong><br>replies</div><div class="card"><strong>${esc(digest.interviews)}</strong><br>interviews</div><div class="card"><strong>${esc(digest.dueFollowUps)}</strong><br>follow-ups due</div></div>
<h2>Funnel</h2><table><tr><th>Stage</th><th>Count</th></tr>${funnelRows}</table>
<h2>By source</h2><table><tr><th>Source</th><th>Total</th><th>Positive rate</th></tr>${sourceRows}</table>
<p>Advisory only. No messages are sent automatically.</p>
</body></html>`;
}

/** Parse LinkedIn Connections.csv (skips the "Notes:" preamble). */
