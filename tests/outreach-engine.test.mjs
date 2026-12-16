import test from "node:test";
import assert from "node:assert/strict";
import {
  addContact,
  draftOutreach,
  logOutreachEvent,
  matchProjectsToJob,
  mondayPlan,
  outreachAnalytics,
  referralGoal,
  startupLane,
  targetBuilder,
  updateContact,
  validateDraftFacts,
  warmNudges,
  weeklyReferralProgress,
} from "../outreach/engine.mjs";

const profile = {
  fullName: "Asha Rao",
  college: "RVCE",
  graduationYear: "2027",
  yearsExperience: 0,
  skills: ["Python", "FastAPI", "PostgreSQL"],
  projects: [
    {
      name: "Resume Ranker",
      oneLiner: "RAG pipeline for job matching",
      tags: ["rag", "python"],
    },
    {
      name: "Campus Queue",
      oneLiner: "Realtime queue app",
      tags: ["react", "node.js"],
    },
  ],
};
const projects = profile.projects;
const job = {
  id: "job-1",
  company: "Acme",
  title: "Backend Engineer",
  description: "Python FastAPI backend with RAG search.",
  url: "https://acme.test/job",
  score: 82,
};

test("draft generator uses confirmed facts and rejects fabricated claims", () => {
  const draft = draftOutreach({
    kind: "referral",
    variant: "A",
    job,
    contact: { name: "Rohan" },
    profile,
    projects,
  });
  assert.equal(
    draft.confirmation.ok,
    true,
    draft.confirmation.issues.join("; "),
  );
  assert.match(draft.body, /Asha Rao/);
  assert.match(draft.body, /Python/);
  assert.match(draft.body, /Resume Ranker/);
  assert.match(draft.body, /Rohan/);
  assert.ok(draft.words <= 90);
  assert.equal(draft.autoSend, false);
  const b = draftOutreach({
    kind: "referral",
    variant: "B",
    job,
    contact: { name: "Rohan" },
    profile,
    projects,
  });
  assert.notEqual(draft.subject, b.subject);
  assert.equal(b.variant, "B");

  // Fabricated skill must be rejected.
  const fabricated = validateDraftFacts(
    "I led a team and use Kubernetes daily at Google.",
    profile,
    projects,
  );
  assert.equal(fabricated.ok, false);
  assert.ok(fabricated.issues.some((issue) => /Kubernetes/i.test(issue)));
  const fabricatedYears = validateDraftFacts(
    "I have 6 years of experience in backend work.",
    profile,
    projects,
  );
  assert.equal(fabricatedYears.ok, false);
  assert.ok(
    fabricatedYears.issues.some((issue) => /years of experience/i.test(issue)),
  );
});

test("all template kinds render without fabricated claims", () => {
  for (const kind of [
    "referral",
    "recruiter",
    "founder",
    "thank_you",
    "follow_up",
  ]) {
    const draft = draftOutreach({
      kind,
      job,
      contact: { name: "Sam" },
      profile,
      projects,
    });
    assert.ok(draft.subject.length > 0);
    assert.ok(draft.body.length > 0);
    assert.equal(
      draft.confirmation.ok,
      true,
      `${kind}: ${draft.confirmation.issues}`,
    );
  }
});

test("project matching picks the best two projects by JD tags", () => {
  const matched = matchProjectsToJob(
    [
      { name: "A", tags: ["react"] },
      { name: "B", tags: ["python", "fastapi", "postgresql"] },
      { name: "C", tags: ["python"] },
    ],
    { title: "Backend", description: "Python FastAPI and PostgreSQL required" },
    2,
  );
  assert.equal(matched[0].name, "B");
  assert.equal(matched.length, 2);
});

test("target builder gives manual deep links including college and recruiter searches", () => {
  const links = targetBuilder({ job, profile });
  const urls = links.map((link) => link.url).join("\n");
  assert.ok(links.length >= 6);
  assert.ok(input(links).every((link) => link.manualOnly));
  assert.ok(links.some((link) => /RVCE/.test(decodeURIComponent(link.url))));
  assert.ok(links.some((link) => /VTU/.test(decodeURIComponent(link.url))));
  assert.ok(
    links.some((link) =>
      /engineering manager/.test(decodeURIComponent(link.url)),
    ),
  );
  assert.ok(
    links.some((link) => /recruiter/.test(decodeURIComponent(link.url))),
  );
  assert.ok(links.some((link) => link.kind === "github"));
  assert.match(urls, /github\.com/);
});

function input(list) {
  return list;
}

test("weekly goal progress, Monday plan targets and drafts", () => {
  const now = new Date("2026-12-14T02:00:00Z"); // Monday
  const data = {
    settings: { referralGoalPerWeek: 10 },
    structuredProfile: profile,
    projects,
    watchlist: [{ name: "Acme" }],
    jobs: [job],
    jobsForPlan: [job],
  };
  assert.equal(referralGoal(data), 10);
  const plan = mondayPlan({ data, jobs: data.jobsForPlan, now });
  assert.equal(plan.goal, 10);
  assert.equal(plan.targets[0].company, "Acme");
  assert.match(plan.targets[0].reason, /watchlist/);
  assert.ok(plan.drafts.length >= 2);
  assert.equal(plan.drafts[0].confirmation.ok, true);

  const empty = weeklyReferralProgress(data, now);
  assert.equal(empty.sent, 0);
  assert.equal(empty.remaining, 10);
  for (let i = 0; i < 3; i += 1)
    logOutreachEvent(data, {
      kind: "referral",
      template: "referral",
      type: "sent",
      sentAt: "2026-12-15T08:00:00Z",
      channel: "gmail_draft",
    });
  logOutreachEvent(data, {
    kind: "referral",
    template: "referral",
    type: "replied",
    sentAt: "2026-12-15T09:00:00Z",
    channel: "gmail_draft",
  });
  const progress = weeklyReferralProgress(data, now);
  assert.equal(progress.sent, 4);
  assert.equal(progress.replied, 1);
  assert.equal(progress.remaining, 6);
  assert.equal(progress.percent, 40);

  const analytics = outreachAnalytics(data);
  assert.equal(analytics.byTemplate.referral.sent, 4);
  assert.equal(analytics.byTemplate.referral.replied, 1);
  assert.equal(analytics.byTemplate.referral.replyRate, 25);
  assert.equal(analytics.byChannel.gmail_draft.sent, 4);
});

test("contact reminders fire at 7 and 14 days and weekly warm nudges on Monday", () => {
  const now = new Date("2026-12-14T09:00:00Z");
  const data = { contacts: [] };
  const contact = addContact(data, {
    name: "Meera",
    company: "Acme",
    category: "alumni",
    howConnected: "RVCE alumni",
  });
  updateContact(data, contact.id, {
    status: "sent",
    lastContactedAt: "2026-12-01T00:00:00Z",
  });
  assert.equal(contact.reminders.length, 2);
  assert.deepEqual(
    contact.reminders.map((item) => item.days),
    [7, 14],
  );
  const nudges = warmNudges({ data, now: new Date("2026-12-16T09:00:00Z") });
  assert.equal(nudges.tasks.length, 2);
  assert.ok(
    nudges.tasks.every(
      (task) => task.kind === "contact_followup" && task.calendarTask,
    ),
  );
  const weekStart = { sentAt: "2026-12-01T00:00:00Z" };
  const monday = warmNudges({
    data: { ...data, warmNudges: [weekStart] },
    now,
  });
  assert.equal(monday.weekly.kind, "weekly_warm_nudge");
  assert.ok(monday.weekly.categories.includes("placement_cell"));
  const already = warmNudges({
    data: { ...data, warmNudges: [{ sentAt: "2026-12-14T01:00:00Z" }] },
    now,
  });
  assert.equal(already.weekly, null);
});

test("startup lane lists early-stage jobs and tracks outcomes separately", () => {
  const data = {
    watchlist: [{ name: "StealthAI", lane: "startup" }],
    outreachEvents: [
      { id: "e1", lane: "startup", type: "replied", template: "founder" },
      { id: "e2", lane: "standard", type: "sent", template: "referral" },
    ],
  };
  const lane = startupLane({
    data,
    jobs: [
      { id: "s1", company: "StealthAI", lane: "startup" },
      { id: "s2", company: "YC Co", source: "workatastartup" },
      { id: "s3", company: "BigCo", lane: "standard" },
    ],
  });
  assert.deepEqual(
    lane.jobs.map((item) => item.id),
    ["s1", "s2"],
  );
  assert.equal(lane.outcomes.length, 1);
  assert.equal(lane.outcomes[0].id, "e1");
});
