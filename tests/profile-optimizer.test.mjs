import test from "node:test";
import assert from "node:assert/strict";
import { optimizeProfile } from "../core/profile-optimizer.mjs";
import { handlePrepare } from "../routes/prepare.mjs";

test("empty profile gets high-severity fixes", () => {
  const result = optimizeProfile({ structuredProfile: {} });
  const messages = result.issues.map((issue) => issue.message).join(" | ");
  assert.match(messages, /full name/i);
  assert.match(messages, /summary/i);
  assert.match(messages, /link/i);
  assert.match(messages, /project or experience/i);
  assert.equal(result.score < 60, true);
});

test("optimizer finds weak project bullets, unevidenced skills and missing job keywords", () => {
  const result = optimizeProfile({
    structuredProfile: {
      identity: { fullName: "Asha Rao", email: "a@x.com", phone: "+91 1" },
      summary: "Final year AI student building backend services in Python.",
      links: { linkedin: "https://linkedin.com/in/asha" },
      skills: [{ name: "Python" }, { name: "Kubernetes" }],
      projects: [
        {
          name: "Tracker",
          stack: ["Python"],
          bullets: [{ text: "Built a job tracking app" }],
        },
      ],
    },
    jobs: [
      {
        title: "Backend Engineer",
        description: "Python, Docker and Kubernetes services",
      },
      {
        title: "ML Engineer",
        description: "Python and Docker for model serving",
      },
    ],
  });
  assert.deepEqual(result.unevidencedSkills, ["Kubernetes"]);
  const messages = result.issues.map((issue) => issue.message).join(" | ");
  assert.match(messages, /Tracker/);
  assert.match(messages, /no numbers/i);
  assert.match(messages, /no link/i);
  assert.ok(result.missingKeywords.some((item) => item.name === "docker"));
  assert.equal(result.keywordCoverage.total > 0, true);
  assert.equal(result.keywordCoverage.percent < 100, true);
});

test("complete profile scores high with no high-severity issues", () => {
  const result = optimizeProfile({
    structuredProfile: {
      identity: { fullName: "Asha Rao", email: "a@x.com", phone: "+91 1" },
      summary:
        "Final year AI student building Python backend services and job matching tools.",
      links: { linkedin: "https://linkedin.com/in/asha", github: "https://github.com/asha" },
      skills: [{ name: "Python" }, { name: "SQL" }],
      projects: [
        {
          name: "Tracker",
          stack: ["Python", "SQL"],
          links: ["https://github.com/asha/tracker"],
          bullets: [{ text: "Built a Python job tracker that cut search time by 60%" }],
        },
      ],
    },
    jobs: [{ title: "Backend Engineer", description: "Python and SQL" }],
  });
  assert.equal(result.issues.filter((issue) => issue.severity === "high").length, 0);
  assert.equal(result.score >= 80, true);
  assert.equal(result.keywordCoverage.percent, 100);
});

test("GET /api/profile/optimize returns the optimizer report", async () => {
  let body = null;
  const ctx = {
    send: (_res, status, payload) => {
      body = { status, payload };
      return true;
    },
    readState: async () => ({
      structuredProfile: { identity: { fullName: "Asha" } },
      jobs: [],
    }),
  };
  const handled = await handlePrepare(
    ctx,
    { method: "GET" },
    {},
    new URL("http://127.0.0.1:8765/api/profile/optimize"),
  );
  assert.equal(handled, true);
  assert.equal(body.status, 200);
  assert.equal(typeof body.payload.score, "number");
  assert.ok(Array.isArray(body.payload.issues));
});
