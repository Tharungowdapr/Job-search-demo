import test from "node:test";
import assert from "node:assert/strict";
import {
  applyTunerDecision,
  thresholdTuner,
  weeklyReport,
  weeklyReportText,
  winRateTiebreaker,
} from "../reports/weekly.mjs";

function fixtureApplications() {
  const jobs = [];
  const applications = [];
  for (let i = 0; i < 12; i += 1) {
    jobs.push({
      id: `high-${i}`,
      title: "Backend Engineer",
      company: `HighCo ${i}`,
      source: "ashby",
      lane: "new-grad",
      score: 82,
      companySize: 40,
    });
    applications.push({
      id: `a-high-${i}`,
      jobId: `high-${i}`,
      state: i < 6 ? "interview" : i < 9 ? "replied" : "submitted",
      resumeId: "resume-backend",
      submittedAt: "2026-12-08T04:00:00Z",
    });
  }
  for (let i = 0; i < 20; i += 1) {
    jobs.push({
      id: `low-${i}`,
      title: "Generic Engineer",
      company: `LowCo ${i}`,
      source: "generic",
      lane: "standard",
      score: 48,
      companySize: 800,
    });
    applications.push({
      id: `a-low-${i}`,
      jobId: `low-${i}`,
      state: i < 4 ? "rejected" : i < 10 ? "submitted" : "rejected",
      resumeId: "resume-old",
      submittedAt: "2026-11-01T16:00:00Z",
    });
  }
  return { jobs, applications };
}

test("weekly report aggregates funnel and rates by source, lane, resume, score, size, time", () => {
  const now = new Date("2026-12-16T10:00:00Z");
  const fixture = fixtureApplications();
  const data = {
    ...fixture,
    settings: { scoreThreshold: 60, dailyApplyCap: 15 },
    outreachEvents: [
      {
        type: "sent",
        template: "referral",
        channel: "gmail_draft",
        sentAt: "2026-12-15T08:00:00Z",
      },
      {
        type: "replied",
        template: "referral",
        channel: "gmail_draft",
        sentAt: "2026-12-15T12:00:00Z",
      },
    ],
  };
  const report = weeklyReport({ data, now });
  const funnel = Object.fromEntries(
    report.funnel.map((row) => [row.stage, row.count]),
  );
  assert.equal(funnel.found, 32);
  assert.equal(funnel.approved, 32);
  assert.equal(funnel.applied, 18);
  assert.equal(funnel.replied, 9);
  assert.equal(funnel.interview, 6);
  assert.equal(funnel.offer, 0);
  assert.equal(report.responseRates.bySource.ashby.responseRate, 75);
  assert.equal(report.responseRates.bySource.generic.responseRate, 0);
  assert.equal(report.responseRates.byLane["new-grad"].applied, 12);
  assert.equal(
    report.responseRates.byResume["resume-backend"].responseRate,
    75,
  );
  assert.equal(report.responseRates.byResume["resume-old"].responseRate, 0);
  assert.equal(report.responseRates.byScoreBand["80-100"].applied, 12);
  assert.equal(report.responseRates.byScoreBand["<60"].applied, 6);
  assert.equal(report.responseRates.byCompanySize["startup (<50)"].applied, 12);
  assert.equal(report.responseRates.byCompanySize["large (500+)"].applied, 6);
  assert.equal(report.responseRates.byDay.Tue.applied, 12);
  assert.equal(report.responseRates.byTime.morning.applied, 12);
  assert.equal(report.responseRates.byTime.afternoon.applied, 6);
  assert.equal(report.responseRates.byTemplate.referral.applied, 2);
  assert.equal(report.responseRates.byTemplate.referral.responseRate, 50);
  assert.equal(report.referrals.sent, 2);
  assert.ok(
    report.topSuggestions.length >= 1 && report.topSuggestions.length <= 3,
  );
  assert.ok(report.stale.length >= 1);
  assert.ok(report.stale.every((item) => item.daysSince > 14));
  const text = weeklyReportText(report);
  assert.match(text, /Funnel:/);
  assert.match(text, /Top suggestions:/);
});

test("threshold tuner requires 30 resolved apps and proposes a change with evidence", () => {
  const now = new Date("2026-12-16T10:00:00Z");
  const fixture = fixtureApplications();
  // Mark all as resolved for the sample size.
  fixture.applications.forEach((app) => {
    app.state =
      app.state === "submitted" || app.state === "rejected"
        ? "rejected"
        : "replied";
  });
  const data = {
    ...fixture,
    settings: { scoreThreshold: 60, dailyApplyCap: 15 },
  };
  const resolvedCount = fixture.applications.length;
  assert.equal(resolvedCount, 32);
  const tuner = thresholdTuner({ data, now });
  assert.equal(tuner.ready, true);
  assert.ok(tuner.proposal);
  assert.equal(tuner.proposal.field, "scoreThreshold");
  assert.equal(tuner.proposal.from, 60);
  assert.equal(tuner.proposal.to, 70);
  assert.match(tuner.evidence[0], /32 resolved applications/);
  const report = weeklyReport({ data, now });
  assert.ok(report.topSuggestions.some((item) => item.kind === "threshold"));
  assert.match(
    report.topSuggestions[0].text,
    /Consider changing scoreThreshold from 60 to 70/,
  );

  // Decisions never auto-change: ignore leaves settings alone, accept applies.
  const ignored = applyTunerDecision({ data, decision: "ignore", now });
  assert.equal(ignored.changed, false);
  assert.equal(data.settings.scoreThreshold, 60);
  const accepted = applyTunerDecision({ data, decision: "accept", now });
  assert.equal(accepted.changed, true);
  assert.equal(data.settings.scoreThreshold, 70);

  // Under 30 resolved -> not ready, no proposal.
  const small = {
    jobs: fixture.jobs.slice(0, 5),
    applications: fixture.applications.slice(0, 5),
    settings: {},
  };
  const early = thresholdTuner({ data: small, now });
  assert.equal(early.ready, false);
  assert.equal(early.proposal, null);
});

test("win-rate tie-breaker is off by default and uses best resume when enabled", () => {
  const fixture = fixtureApplications();
  const data = { ...fixture, settings: { scoreThreshold: 60 } };
  assert.equal(winRateTiebreaker(data).enabled, false);
  data.settings.winRateTiebreaker = true;
  const tie = winRateTiebreaker(data);
  assert.equal(tie.enabled, true);
  assert.equal(tie.resume.key, "resume-backend");
  assert.equal(tie.resume.value.responseRate, 75);
});
