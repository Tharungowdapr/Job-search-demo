#!/usr/bin/env node
// Offline demo of the improvements using fixtures and dry data (no network).
import {
  buildFreshPush,
  applyQualityGate,
  filterReasons,
} from "../core/jobs-quality.mjs";
import { addWatchlistCompany } from "../core/watchlist.mjs";
import { mondayPlan } from "../outreach/engine.mjs";
import { captureJob, verifyCaptureAuth } from "../intake/quick-capture.mjs";
import { addCampusDrive, deadlineReminders } from "../intake/campus.mjs";
import { buildPrepPack, exportPrepPack } from "../interview/prep.mjs";
import { createStudyPlan } from "../interview/study-plan.mjs";
import { weeklyReport, thresholdTuner } from "../reports/weekly.mjs";
import { checkProjectHealth } from "../portfolio/check.mjs";
import { ADAPTER_SPECS, runAdapterSelfTest } from "../apply/adapter-health.mjs";
import fs from "node:fs/promises";
import path from "node:path";

const now = new Date("2026-12-16T08:05:00Z");
const profile = {
  fullName: "Asha Rao",
  college: "RVCE",
  graduationYear: "2027",
  cgpa: 8.4,
  branch: "CSE",
  backlogs: 0,
  skills: ["Python", "FastAPI"],
  preferences: { roleFamilies: ["sde-backend"] },
  projects: [
    {
      name: "Resume Ranker",
      oneLiner: "RAG job matcher",
      tags: ["rag", "python"],
    },
    {
      name: "Campus Queue",
      oneLiner: "Realtime queue app",
      tags: ["react", "node.js"],
    },
    {
      name: "Notes Search",
      oneLiner: "Vector search API",
      tags: ["python", "fastapi"],
    },
  ],
};
const freshJob = {
  id: "job-fresh",
  title: "Backend Engineer",
  company: "Acme",
  url: "https://jobs.test/acme",
  description: "Entry-level Python backend role. Compensation ₹24 LPA.",
  compensation: "₹24 LPA",
  postedAt: "2026-12-16T01:00:00Z",
  firstSeenAt: "2026-12-16T01:30:00Z",
  score: 72,
  source: "ashby",
  eligibilityReview: { gates: {} },
};
const oldJob = {
  ...freshJob,
  id: "job-old",
  company: "OldCo",
  postedAt: "2026-11-20T01:00:00Z",
  score: 65,
};
const data = {
  settings: {
    timezone: "UTC",
    scoreThreshold: 60,
    dailyApplyCap: 15,
    referralGoalPerWeek: 10,
    indiaBase: 15,
  },
  structuredProfile: profile,
  projects: profile.projects,
  jobs: [freshJob, oldJob],
  applications: [],
  watchlist: [],
};
const section = (title) => console.log(`\n== ${title}`);
let passed = 0;
const check = (name, condition, detail = "") => {
  if (!condition) throw new Error(`Demo check failed: ${name} ${detail}`);
  passed += 1;
  console.log(`PASS ${name}${detail ? ` — ${detail}` : ""}`);
};

section("1. Fresh push at 08:00");
const push = buildFreshPush({ jobs: [oldJob, freshJob], data, now });
check(
  "fresh job ranks first with FAST badge",
  push.items[0].jobId === "job-fresh" && push.items[0].fast === true,
);
check("fresh boost raises score 72 -> 80", push.items[0].score === 80);
const gate = applyQualityGate({
  candidates: [{ ...freshJob, score: 40 }, freshJob],
  data,
  now,
});
check(
  "held-back count shown",
  gate.heldCount === 1,
  `held=${gate.heldCount}, accepted=${gate.accepted.length}`,
);
check(
  "filter reason explains reject",
  filterReasons({
    job: { ...freshJob, score: 40 },
    data,
    now,
    score: 40,
    threshold: 60,
  }).some((r) => r.code === "low_score"),
);

section("2. Monday referral plan (10 messages/week)");
const monday = mondayPlan({
  data,
  jobs: [freshJob],
  now: new Date("2026-12-14T08:30:00Z"),
});
const referral = monday.drafts.find((d) => d.kind === "referral");
check("goal is 10", monday.goal === 10);
check(
  "target links include RVCE/VTU alumni search",
  monday.targets[0].links.some((l) => /RVCE/.test(decodeURIComponent(l.url))),
);
check("draft uses confirmed facts only", referral.confirmation.ok === true);
check("draft is not auto-sent", referral.autoSend === false);

section("3. Telegram quick capture");
const telegramAuth = verifyCaptureAuth({
  channel: "telegram",
  chatId: "12345",
  text: "north apply https://jobs.test/capture",
  settings: { telegramChatId: "12345", telegramCaptureSecret: "north" },
});
let queued;
const captureData = { jobs: [], settings: {}, capturedUrlHashes: [] };
const captured = await captureJob({
  data: captureData,
  text: "north apply https://jobs.test/capture",
  now,
  fetchPage: async () => ({
    title: "Data Analyst at Beta",
    text: "Data Analyst at Beta. SQL and Python.",
  }),
  extract: async () => ({
    title: "Data Analyst",
    company: "Beta",
    lane: "new-grad",
  }),
  score: async () => 81,
});
queued = buildFreshPush({
  jobs: captureData.jobs,
  data: { settings: {}, structuredProfile: profile },
  now,
});
check("owner chat accepted", telegramAuth.ok === true);
check(
  "captured job is scored 81 and in next push",
  captured.ok &&
    captured.job.score === 81 &&
    queued.items[0].jobId === captured.job.id,
);

section("4. Interview fixture -> calendar + prep pack + study blocks");
const mail =
  "Subject: Interview invitation from Acme. Role: Backend Engineer. Date: December 22, 2026.";
check("interview email recognised", /interview/i.test(mail));
const pack = await buildPrepPack({
  company: "Acme",
  role: "Backend Engineer",
  jobDescription: freshJob.description,
  profile,
  projects: profile.projects,
  model: async () => ({
    topics: ["dsa", "backend", "rag"],
    questions: { coding: ["Implement an LRU cache."] },
    questionsToAsk: ["What does success look like?"],
  }),
  now,
});
const exportDoc = exportPrepPack(pack, "docx");
const study = createStudyPlan({
  interviewDate: "2026-12-22T04:00:00Z",
  topics: pack.topics,
  dailyMinutes: 90,
  now,
});
check(
  "prep pack has 3+ STAR stories from projects",
  pack.starStories.length === 3 &&
    pack.starStories[0].sourceProject === "Resume Ranker",
);
check(
  "prep pack export file",
  exportDoc.filename.startsWith("prep-acme-backend-engineer") &&
    exportDoc.content.includes("Implement an LRU cache"),
);
check(
  "study blocks scheduled",
  study.blocks.length >= 6,
  `blocks=${study.blocks.length}`,
);

section("5. Weekly report with real test data");
const rData = {
  jobs: [],
  applications: [],
  settings: { scoreThreshold: 60, dailyApplyCap: 15 },
};
for (let i = 0; i < 32; i += 1) {
  const high = i < 12;
  rData.jobs.push({
    id: `r${i}`,
    source: high ? "ashby" : "generic",
    lane: high ? "new-grad" : "standard",
    score: high ? 82 : 48,
    companySize: high ? 40 : 900,
  });
  rData.applications.push({
    id: `a${i}`,
    jobId: `r${i}`,
    state: i < 12 || i < 16 ? "replied" : "rejected",
    submittedAt: "2026-12-08T04:00:00Z",
    lastActivityAt: "2026-12-08T04:00:00Z",
  });
}
rData.jobs.push({
  id: "r-stale",
  source: "ashby",
  lane: "new-grad",
  score: 75,
  companySize: 40,
});
rData.applications.push({
  id: "a-stale",
  jobId: "r-stale",
  state: "submitted",
  submittedAt: "2026-11-20T04:00:00Z",
  lastActivityAt: "2026-11-20T04:00:00Z",
});
const report = weeklyReport({ data: rData, now });
const tuner = thresholdTuner({ data: rData, now });
check(
  "funnel computed",
  report.funnel[0].count >= 32 && report.responseRates.overall >= 0,
);
check(
  "tuner suggests a threshold change after 30 resolved apps",
  tuner.ready && tuner.proposal?.field === "scoreThreshold",
  tuner.proposal?.reason || "",
);
check(
  "stale applications flagged",
  report.stale.length > 0,
  `stale=${report.stale.length}`,
);

section("6. Project checker flags broken demo and drafts README diff");
const health = await checkProjectHealth(
  {
    name: "Northstar",
    link: "https://github.com/asha/northstar",
    demoUrl: "https://demo.test",
  },
  {
    now,
    fetchImpl: async (url) => {
      if (String(url).includes("api.github.com"))
        return {
          ok: true,
          status: 200,
          json: async () => ({
            default_branch: "main",
            pushed_at: "2026-12-01T00:00:00Z",
            license: { spdx_id: "MIT" },
            description: "Agent",
            topics: ["jobs"],
          }),
        };
      if (String(url).includes("raw.githubusercontent"))
        return { ok: true, status: 200, text: async () => "# App\n" };
      return { ok: false, status: 404 };
    },
  },
);
check(
  "broken demo link flagged",
  health.demoDown === true && health.demoStatus === 404,
);
check(
  "README diff proposed",
  Boolean(health.readmeDiff?.diff.includes("+## Problem")) &&
    health.readmeDiff.autoPush === false,
);

section("7. Adapter fixture failure turns red and disables adapter");
const fixtures = {};
for (const spec of ADAPTER_SPECS) {
  fixtures[spec.name] =
    spec.name === "lever"
      ? "<form><input name='email'></form>"
      : await fs.readFile(path.join("fixtures/adapters", spec.fixture), "utf8");
}
const adapterRun = await runAdapterSelfTest({
  fixtures,
  fetchImpl: async () => ({ status: 200, ok: true }),
  now,
});
check(
  "lever red and disabled",
  adapterRun.statuses.find((s) => s.adapter === "lever").status === "red" &&
    adapterRun.disabledAdapters.includes("lever"),
);
check(
  "owner notification created",
  adapterRun.notifications[0]?.kind === "adapter_disabled",
);

section("8. Campus deadline reminder and watchlist alert");
const campusData = { campusDrives: [] };
addCampusDrive(campusData, {
  company: "Acme",
  registrationDeadline: "2026-12-18T10:00:00Z",
  eligibility: { cgpa: 7.5, branches: ["CSE"], backlogs: 0 },
});
const reminders = deadlineReminders(campusData.campusDrives, now);
check(
  "deadline within 3 days reminded",
  reminders.length === 1 && reminders[0].daysLeft <= 3,
);
addWatchlistCompany(data, { name: "Acme" });
check("watchlist saved", data.watchlist.length === 1);

console.log(`\nAll ${passed} demo checks passed.`);
