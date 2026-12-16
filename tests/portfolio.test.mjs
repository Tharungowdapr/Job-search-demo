import test from "node:test";
import assert from "node:assert/strict";
import {
  checkAllProjects,
  checkProjectHealth,
  parseRepoRef,
  projectsForJob,
} from "../portfolio/check.mjs";

function mockFetch({ readme = "", demoStatus = 200, repo = {} } = {}) {
  const calls = [];
  const fetchImpl = async (url, _options = {}) => {
    calls.push(String(url));
    if (String(url).includes("api.github.com/repos/")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          default_branch: "main",
          pushed_at: "2026-12-01T00:00:00Z",
          license: { spdx_id: "MIT" },
          description: "Job search agent",
          topics: ["ai", "jobs"],
          ...repo,
        }),
      };
    }
    if (String(url).includes("raw.githubusercontent.com")) {
      return { ok: true, status: 200, text: async () => readme };
    }
    if (String(url).includes("demo.acme.test")) {
      if (demoStatus === 0) throw new Error("ECONNREFUSED");
      return { ok: demoStatus < 400, status: demoStatus };
    }
    return { ok: false, status: 404, text: async () => "" };
  };
  return { fetchImpl, calls };
}

const project = {
  name: "Northstar",
  link: "https://github.com/asha/northstar",
  demoUrl: "https://demo.acme.test",
  tags: ["python", "rag"],
};

test("project health checker scores a healthy repo and requests public GitHub API", async () => {
  const readme = `# Northstar\n\n## Problem\nJob search is slow.\n\n## Stack\nNode.js and SQLite.\n\n## Run locally\nnpm install && npm start\n\n![screenshot](docs/shot.png)\n\n## Live demo\nhttps://demo.acme.test\n\n[![CI](https://github.com/asha/northstar/actions/workflows/ci.yml/badge.svg)](https://github.com/asha/northstar/actions/workflows/ci.yml)\n`;
  const { fetchImpl, calls } = mockFetch({ readme, demoStatus: 200 });
  const health = await checkProjectHealth(project, {
    fetchImpl,
    now: new Date("2026-12-16T10:00:00Z"),
  });
  assert.equal(health.repo, "asha/northstar");
  assert.equal(health.score, 100, JSON.stringify(health.checks));
  assert.equal(health.demoDown, false);
  assert.deepEqual(health.fixList, []);
  assert.equal(health.readmeDiff, null);
  assert.ok(
    calls.some((url) => url.includes("api.github.com/repos/asha/northstar")),
  );
});

test("project checker flags a broken demo link and proposes a README diff", async () => {
  const { fetchImpl } = mockFetch({
    readme: "# Minimal project\n",
    demoStatus: 404,
  });
  const health = await checkProjectHealth(project, {
    fetchImpl,
    now: new Date("2026-12-16T10:00:00Z"),
  });
  assert.equal(health.demoDown, true);
  assert.equal(health.demoStatus, 404);
  assert.ok(health.fixList.some((item) => /demo link/i.test(item)));
  assert.ok(health.score < 60);
  assert.ok(health.readmeDiff, "expected a README diff proposal");
  assert.equal(health.readmeDiff.autoPush, false);
  assert.match(health.readmeDiff.diff, /--- README\.md/);
  assert.match(health.readmeDiff.diff, /\+## Problem/);
  assert.match(health.readmeDiff.diff, /Screenshots/);
  assert.equal(
    parseRepoRef({ link: "https://github.com/asha/northstar.git" }).repo,
    "northstar",
  );
});

test("daily check alerts when a demo link goes down, but not twice", async () => {
  const { fetchImpl } = mockFetch({ readme: "# App\n", demoStatus: 500 });
  const now = new Date("2026-12-16T10:00:00Z");
  const first = await checkAllProjects([project], { fetchImpl, now });
  assert.equal(first.alerts.length, 1);
  assert.equal(first.alerts[0].kind, "demo_down");
  assert.equal(first.results[0].demoDown, true);
  const second = await checkAllProjects([project], {
    fetchImpl,
    now,
    previous: { Northstar: { demoDown: true } },
  });
  assert.equal(second.alerts.length, 0);
  const recovery = mockFetch({ readme: "# App\n", demoStatus: 200 });
  const third = await checkAllProjects([project], {
    fetchImpl: recovery.fetchImpl,
    now,
    previous: { Northstar: { demoDown: true } },
  });
  assert.equal(third.alerts.length, 0);
  assert.equal(third.results[0].demoDown, false);
});

test("project matching surfaces best 2-3 tagged projects for a job", () => {
  const projects = [
    { name: "A", tags: ["react"] },
    { name: "B", tags: ["python", "rag", "llm"] },
    { name: "C", tags: ["python"] },
    { name: "D", tags: ["java"] },
  ];
  const matched = projectsForJob(
    projects,
    {
      title: "ML Engineer",
      description: "Build RAG with Python and LLM evaluation.",
    },
    3,
  );
  assert.equal(matched[0].name, "B");
  assert.ok(matched[0].matchedTags.includes("rag"));
  assert.ok(matched.length <= 3);
  assert.ok(!matched.some((item) => item.name === "D"));
});
