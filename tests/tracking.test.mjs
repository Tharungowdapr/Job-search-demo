import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  analyzePatterns,
  approveReplyProposal,
  classifyReply,
  classifyReplyWithFallback,
  closeStale,
  companyRedFlags,
  dedupeTracker,
  draftOutreach,
  evaluatePractice,
  followUpCadence,
  gambitLane,
  interviewDebrief,
  interviewPrepPlan,
  matchConnections,
  matchReplyToApplication,
  negotiationDraft,
  normalizeFunnelStage,
  parseLinkedInCsv,
  processReplyBatch,
  renderWeeklyHtml,
  salaryGap,
  totalComp,
  trackerStats,
  upskillHeatmap,
  walkOfferClauses,
  weeklyDigest,
} from "../core/tracking.mjs";

const emails = JSON.parse(
  fs.readFileSync("tests/fixtures/gmail-replies.json", "utf8"),
);
const applications = [
  {
    id: "a1",
    company: "Acme",
    role: "Backend Engineer",
    state: "applied",
    appliedAt: "2026-12-01T00:00:00Z",
    source: "greenhouse",
    resumeFamily: "sde-backend",
    score: 85,
  },
  {
    id: "a2",
    company: "Beta",
    role: "Data Analyst",
    state: "applied",
    appliedAt: "2026-12-05T00:00:00Z",
    source: "lever",
    resumeFamily: "data-analytics",
    score: 55,
  },
  {
    id: "a3",
    company: "Gamma",
    role: "ML Engineer",
    state: "interview",
    appliedAt: "2026-11-20T00:00:00Z",
    source: "ashby",
    resumeFamily: "ml-engineer",
    score: 78,
  },
];

test("Gmail fixture batch classifies >=90% correctly and proposals need approval", async () => {
  let correct = 0;
  for (const email of emails) {
    const result = classifyReply(email);
    if (result.category === email.expected) correct += 1;
  }
  assert.ok(
    correct / emails.length >= 0.9,
    `classified ${correct}/${emails.length}`,
  );

  const data = { applications: applications.map((app) => ({ ...app })) };
  const batch = await processReplyBatch({
    emails,
    applications: data.applications,
    data,
    now: new Date("2026-12-16T10:00:00Z"),
  });
  assert.equal(batch.total, 20);
  assert.ok(batch.proposals.length > 0);
  assert.ok(
    batch.proposals.every((proposal) => proposal.status === "pending_approval"),
  );
  assert.ok(
    batch.proposals.every((proposal) => proposal.from && proposal.subject),
  );
  // Nothing changed before approval.
  assert.equal(
    data.applications.find((app) => app.id === "a1").state,
    "applied",
  );
  const interviewProposal = batch.proposals.find(
    (proposal) =>
      proposal.category === "interview" && proposal.applicationId === "a1",
  );
  assert.ok(interviewProposal);
  const approved = approveReplyProposal({
    data,
    proposalId: interviewProposal.id,
    approve: true,
  });
  assert.equal(approved.ok, true);
  assert.equal(
    data.applications.find((app) => app.id === "a1").state,
    "interview",
  );
  // Offer/rejection are never auto-applied even with the setting on.
  const autoData = { applications: applications.map((app) => ({ ...app })) };
  const auto = await processReplyBatch({
    emails: emails.filter((email) =>
      ["offer", "rejection"].includes(email.expected),
    ),
    applications: autoData.applications,
    data: autoData,
    autoApplyHighConfidence: true,
  });
  assert.ok(
    auto.proposals.every((proposal) => proposal.status === "pending_approval"),
  );
  assert.ok(
    autoData.applications.every(
      (app) => app.state !== "offer" && app.state !== "rejected",
    ),
  );
  // Ambiguous matches stay unmatched.
  const ambiguous = matchReplyToApplication(
    { subject: "Acme and Beta update", body: "Acme Beta" },
    applications,
  );
  assert.equal(ambiguous.application, null);
  assert.equal(ambiguous.ambiguous, true);
  const fallback = await classifyReplyWithFallback(
    { subject: "Hello", body: "Random text" },
    {
      modelCall: async () =>
        JSON.stringify({ category: "recruiter_outreach", confidence: 0.7 }),
    },
  );
  assert.equal(fallback.category, "recruiter_outreach");
  assert.equal(fallback.method, "local_llm");
});

test("follow-up cadence, close-stale, funnel normalization, dedupe and stats", () => {
  const now = new Date("2026-12-16T10:00:00Z");
  const apps = [
    {
      id: "a1",
      company: "Acme",
      role: "Backend Engineer",
      state: "applied",
      appliedAt: "2026-12-01T00:00:00Z",
    },
    {
      id: "a2",
      company: "Beta",
      role: "Data Analyst",
      state: "applied",
      appliedAt: "2026-10-01T00:00:00Z",
    },
    {
      id: "a3",
      company: "Acme",
      role: "Backend Engineer",
      state: "applied",
      appliedAt: "2026-12-02T00:00:00Z",
    },
  ];
  const reminders = followUpCadence({
    applications: apps,
    settings: { followUpDays: [7, 14] },
    now,
  });
  assert.ok(
    reminders.some(
      (item) => item.applicationId === "a1" && item.followUpNumber === 1,
    ),
  );
  assert.ok(
    reminders.some(
      (item) => item.applicationId === "a2" && item.followUpNumber === 1,
    ),
  );
  const closed = closeStale({ applications: apps, staleDays: 45, now });
  assert.ok(closed.some((app) => app.id === "a2" && app.state === "closed"));
  assert.equal(normalizeFunnelStage("OA"), "assessment");
  assert.equal(normalizeFunnelStage("submitted"), "applied");
  const deduped = dedupeTracker(apps);
  assert.equal(deduped.duplicates.length, 1);
  assert.equal(deduped.unique.length, 2);
  const stats = trackerStats({ applications: applications, now });
  assert.equal(stats.funnel.applied, 2);
  assert.ok(stats.bySource.greenhouse.total >= 1);
  assert.ok(stats.velocity.applied >= 3);
});

test("pattern analysis, weekly digest and offline HTML report", () => {
  const jobs = [
    {
      id: "j1",
      source: "greenhouse",
      ats: "greenhouse",
      score: 85,
      companySize: "startup",
    },
    { id: "j2", source: "lever", ats: "lever", score: 55, companySize: "mid" },
  ];
  const apps = [
    {
      id: "a1",
      jobId: "j1",
      state: "interview",
      source: "greenhouse",
      resumeFamily: "sde-backend",
      companySize: "startup",
    },
    {
      id: "a2",
      jobId: "j2",
      state: "rejected",
      source: "lever",
      resumeFamily: "data-analytics",
      companySize: "mid",
    },
  ];
  const patterns = analyzePatterns({ applications: apps, jobs });
  assert.ok(
    patterns.source.some((row) => row.key === "greenhouse" && row.rate === 100),
  );
  assert.ok(patterns.ats.some((row) => row.key === "lever"));
  assert.ok(patterns.scoreBand.some((row) => row.key === "80-100"));
  const digest = weeklyDigest({
    data: {
      applications: apps,
      jobs: [{ ...jobs[0], firstSeenAt: "2026-12-15T00:00:00Z" }],
      replyProposals: [{ createdAt: "2026-12-15T00:00:00Z" }],
    },
    now: new Date("2026-12-16T10:00:00Z"),
  });
  assert.equal(digest.newJobs, 1);
  assert.equal(digest.replies, 1);
  const html = renderWeeklyHtml(digest);
  assert.match(html, /<!doctype html>/);
  assert.match(html, /Northstar weekly digest/);
  assert.match(html, /Asia\/Kolkata/);
});

test("LinkedIn Connections.csv import shows warm contacts for two target companies without messaging", () => {
  const csv = fs.readFileSync("tests/fixtures/connections.csv", "utf8");
  const connections = parseLinkedInCsv(csv);
  assert.equal(connections.length, 4);
  assert.equal(connections[0].firstName, "Priya");
  const matches = matchConnections({
    connections,
    companies: ["Acme", "Beta"],
    jobs: [{ company: "Acme" }],
  });
  assert.equal(matches.length, 2);
  const acme = matches.find((item) => item.company === "Acme");
  assert.equal(acme.count, 2);
  assert.equal(acme.message, "You know 2 people at Acme");
  assert.equal(acme.autoMessage, false);
  const beta = matches.find((item) => item.company === "Beta");
  assert.equal(beta.count, 1);
  assert.ok(acme.people.some((person) => person.name === "Priya Sharma"));
});

test("outreach drafts, gambit lane, interview suite, offer tools and upskill heatmap", () => {
  const profile = {
    name: "Asha Rao",
    skills: ["Python", "FastAPI", "SQL"],
    experience: [{ company: "Acme Labs", title: "Intern" }],
  };
  const job = {
    title: "Backend Engineer",
    company: "Acme",
    description: "Python FastAPI SQL Docker",
  };
  for (const kind of ["referral", "recruiter", "founder", "follow_up"]) {
    const draft = draftOutreach({
      kind,
      contact: { name: "Priya" },
      job,
      profile,
    });
    assert.equal(draft.draftOnly, true);
    assert.equal(draft.sent, false);
    assert.equal(draft.requiresApproval, true);
    assert.match(draft.body, /Priya/);
  }
  const gambit = gambitLane({
    company: "Acme",
    role: "Backend Engineer",
    publicPages: [
      {
        url: "https://acme.test/blog",
        text: "We need to scale our API platform.",
      },
    ],
    profile,
  });
  assert.equal(gambit.draftOnly, true);
  assert.equal(gambit.evidence.length, 1);
  assert.match(gambit.pitch, /scale our API platform/);
  assert.match(gambit.coverLetter, /https:\/\/acme\.test\/blog/);

  const plan = interviewPrepPlan({
    stage: "technical",
    job,
    profile,
    now: new Date("2026-12-16T10:00:00Z"),
  });
  assert.equal(plan.plan.length, 3);
  assert.equal(plan.totalMinutes, 135);
  const practice = evaluatePractice({
    question: "Tell me about a project",
    answer:
      "I built a Python API with FastAPI and SQL for a log parser and cut parse time by 40 percent.",
    job,
    profile,
  });
  assert.ok(practice.score > 50);
  assert.ok(practice.matchedSkills.includes("Python"));
  const debrief = interviewDebrief({
    interview: { id: "i1", stage: "technical" },
    notes: "Went well, next round scheduled.",
  });
  assert.match(debrief.nextStep, /thank-you/);
  const flags = companyRedFlags({
    company: "Acme",
    publicSources: ["News: layoffs announced", "Employees mention burnout"],
  });
  assert.ok(flags.flags.some((flag) => flag.type === "layoffs"));
  assert.equal(flags.advisoryOnly, true);

  const clauses = walkOfferClauses({
    offerText:
      "Base salary 12 LPA, joining bonus 1 LPA, probation 6 months, bond 1 year, notice period 60 days.",
  });
  assert.match(clauses.disclaimer, /Not legal advice/);
  assert.ok(clauses.clauses.find((clause) => clause.name === "bond").present);
  assert.ok(clauses.missing.includes("equity"));
  assert.equal(salaryGap({ offerCtc: 12, floor: 15 }).status, "below_floor");
  assert.equal(
    totalComp({ base: 12, bonus: 1, equity: 2, joiningBonus: 1 }).total,
    16,
  );
  const negotiation = negotiationDraft({
    company: "Acme",
    role: "Backend Engineer",
    offer: { base: 12 },
    target: 15,
    profile,
  });
  assert.equal(negotiation.draftOnly, true);
  assert.match(negotiation.body, /INR 15/);
  assert.match(negotiation.body, /INR 12/);

  const jobs = Array.from({ length: 10 }, () => ({
    title: "Backend Engineer",
    description: "Python FastAPI Docker Kubernetes AWS",
  }));
  const heat = upskillHeatmap({ jobs, profile });
  assert.ok(
    heat.heatmap.find((item) => item.skill === "python" && item.have === true),
  );
  assert.ok(
    heat.heatmap.find(
      (item) => item.skill === "kubernetes" && item.gap === true,
    ),
  );
  assert.ok(heat.studyPlan.length >= 1);
  assert.ok(heat.studyPlan[0].blocks.length === 3);
});
