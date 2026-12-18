import test from "node:test";
import assert from "node:assert/strict";
import {
  aggregateRoleSkills,
  computeGaps,
  buildStudyPlan,
  listInterviews,
  canonicalRoleFamily,
  roleFamiliesFor,
} from "../core/prepare.mjs";

const jobs = Array.from({ length: 4 }, (_, i) => ({
  id: `j${i}`,
  title: "Machine Learning Engineer",
  description: i < 3 ? "Python and pytorch. SQL is a plus. docker." : "Python only.",
  firstSeenAt: new Date().toISOString(),
  status: "new",
}));

test("aggregation counts skill demand from job descriptions and labels sources", () => {
  const out = aggregateRoleSkills({
    jobs,
    role: "ml-engineer",
    days: 90,
    profile: { skills: ["python"] },
  });
  assert.equal(out.total, 4);
  const python = out.rows.find((r) => r.name === "python");
  const pytorch = out.rows.find((r) => r.name === "pytorch");
  assert.equal(python.count, 4);
  assert.equal(pytorch.count, 3);
  assert.equal(python.level, "Listed");
  assert.equal(pytorch.level, "Missing");
  assert.equal(pytorch.source, "your jobs");
  assert.ok(out.rows.some((r) => r.baseline));
});

test("saved role labels map to families and return skills", () => {
  assert.equal(canonicalRoleFamily("software engineer"), "sde-backend");
  assert.equal(canonicalRoleFamily("aiml engineer"), "ml-engineer");
  assert.equal(canonicalRoleFamily("ml-engineer"), "ml-engineer");
  const out = aggregateRoleSkills({
    jobs: [
      { id: "b1", title: "Backend Engineer", description: "Python and SQL. REST APIs with Docker.", firstSeenAt: new Date().toISOString() },
      { id: "b2", title: "Software Engineer", description: "Python, SQL and Git.", firstSeenAt: new Date().toISOString() },
    ],
    role: "software engineer",
    days: 90,
    profile: { skills: ["python"] },
  });
  assert.equal(out.total, 2);
  assert.ok(out.rows.length > 0, "rows are not empty for a saved role label");
  assert.ok(out.rows.some((r) => r.name === "python" && r.count === 2));
  const families = roleFamiliesFor({
    structuredProfile: { preferences: { roleFamilies: ["aiml engineer", "software engineer"] } },
    jobs: [],
  });
  assert.ok(families.includes("ml-engineer"));
  assert.ok(families.includes("sde-backend"));
});

test("evidence matching marks Proven from project text with a quote", () => {
  const out = aggregateRoleSkills({
    jobs,
    role: "ml-engineer",
    days: 90,
    profile: {
      structuredProfile: {
        skills: ["python"],
        projects: [{ name: "VisionNet", description: "Built a pytorch model for image classification." }],
      },
    },
  });
  const pytorch = out.rows.find((r) => r.name === "pytorch");
  assert.equal(pytorch.level, "Proven");
  assert.match(pytorch.evidence, /VisionNet/);
});

test("gaps are prioritized by demand and never include proven skills", () => {
  const skills = aggregateRoleSkills({
    jobs,
    role: "ml-engineer",
    days: 90,
    profile: {
      skills: ["python"],
      projects: [{ name: "P", description: "pytorch model" }],
    },
  });
  const gaps = computeGaps(skills);
  assert.ok(gaps.length > 0);
  assert.ok(!gaps.some((g) => g.name === "pytorch"));
  const listedGap = gaps.find((g) => g.name === "python");
  assert.ok(listedGap && listedGap.priority > 0, "listed-only skills stay as partial gaps");
  for (let i = 1; i < gaps.length; i += 1)
    assert.ok(gaps[i - 1].priority >= gaps[i].priority);
});

test("study plan respects minutes per day and covers gaps in order", () => {
  const gaps = [
    { name: "a", priority: 10 },
    { name: "b", priority: 9 },
    { name: "c", priority: 8 },
  ];
  const plan = buildStudyPlan({ gaps, minutesPerDay: 45, days: 2, topicsPerDay: 1 });
  assert.equal(plan.minutesPerDay, 45);
  assert.equal(plan.plan.length, 2);
  assert.equal(plan.plan[0].topics[0].name, "a");
  assert.equal(plan.plan[1].topics[0].name, "b");
  assert.equal(plan.covered, 2);
});

test("interviews list merges calendar, application and manual entries, sorted by date", () => {
  const now = new Date("2026-12-18T00:00:00Z");
  const data = {
    calendarEvents: [
      { id: "c1", title: "Technical Interview - Acme", start: "2026-12-20T10:00:00Z" },
      { id: "c2", title: "Team lunch", start: "2026-12-19T10:00:00Z" },
    ],
    applications: [
      { id: "a1", state: "interview", company: "Beta", jobTitle: "ML Engineer", updatedAt: "2026-12-22T09:00:00Z" },
    ],
    interviews: [
      { id: "m1", company: "Gamma", role: "SDE", round: "Assessment", at: "2026-12-19T08:00:00Z" },
    ],
  };
  const list = listInterviews(data, now);
  assert.equal(list.length, 3);
  assert.equal(list[0].company, "Gamma");
  assert.equal(list[1].company, "Acme");
  assert.equal(list[2].company, "Beta");
});
