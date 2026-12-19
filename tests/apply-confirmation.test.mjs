import test from "node:test";
import assert from "node:assert/strict";
import { createApplyHandlers } from "../apply/runner.mjs";

function makeWorkspace(data) {
  return {
    read: async () => JSON.parse(JSON.stringify(data)),
    write: async (next) => Object.assign(data, next),
  };
}

test("test mode never calls live submit", async () => {
  const job = {
    id: "job-1",
    title: "ML Engineer",
    company: "Acme",
    url: "https://boards.greenhouse.io/acme/jobs/1",
    status: "approved",
  };
  const data = {
    jobs: [job],
    applications: [
      {
        id: "app-1",
        jobId: "job-1",
        state: "prepared",
        adapter: "greenhouse",
        fields: [],
      },
    ],
    settings: { applyMode: "test" },
  };
  let called = 0;
  const handlers = createApplyHandlers({
    workspace: makeWorkspace(data),
    liveSubmit: async () => {
      called += 1;
      return { ok: true };
    },
  });
  const result = await handlers.apply({});
  assert.equal(result.summary.skipped, "test-mode");
  assert.equal(called, 0);
  assert.equal(data.applications[0].state, "prepared");
});

test("demo jobs can never reach a live submit", async () => {
  const data = {
    jobs: [
      {
        id: "demo-1",
        title: "Sample Job",
        company: "Demo",
        url: "https://boards.greenhouse.io/demo/jobs/1",
        status: "approved",
        demo: true,
      },
    ],
    applications: [
      {
        id: "app-1",
        jobId: "demo-1",
        state: "prepared",
        adapter: "greenhouse",
        fields: [],
      },
    ],
    settings: { applyMode: "live", autoSubmitApproved: true },
  };
  let called = 0;
  const handlers = createApplyHandlers({
    workspace: makeWorkspace(data),
    liveSubmit: async () => {
      called += 1;
      return { ok: true };
    },
  });
  await handlers.apply({});
  assert.equal(called, 0);
  assert.notEqual(data.applications[0].state, "submitted");
});

test("live mode still waits for a reviewed employer form before submitting", async () => {
  const job = {
    id: "job-1",
    title: "ML Engineer",
    company: "Acme",
    url: "https://boards.greenhouse.io/acme/jobs/1",
    status: "approved",
  };
  const data = {
    jobs: [job],
    applications: [
      {
        id: "app-1",
        jobId: "job-1",
        state: "prepared",
        adapter: "greenhouse",
        fields: [],
      },
    ],
    settings: { applyMode: "live", autoSubmitApproved: true },
  };
  const notifications = [];
  const handlers = createApplyHandlers({
    workspace: makeWorkspace(data),
    liveSubmit: async () => ({
      ok: true,
      evidence: { confirmationText: "Thank you for applying" },
    }),
    notify: async (payload) => notifications.push(payload),
  });
  await handlers.apply({});
  assert.equal(data.applications[0].state, "prepared");
  assert.equal(data.applications[0].submittedAt, undefined);
  assert.equal(notifications.length, 0);
});

test("background apply cannot send any selected jobs without final form review", async () => {
  const jobA = {
    id: "job-1",
    title: "Backend Engineer",
    company: "Acme",
    url: "https://boards.greenhouse.io/acme/jobs/1",
    status: "approved",
  };
  const jobB = {
    id: "job-2",
    title: "ML Engineer",
    company: "Beta",
    url: "https://boards.greenhouse.io/beta/jobs/2",
    status: "approved",
  };
  const data = {
    jobs: [jobA, jobB],
    applications: [
      {
        id: "app-1",
        jobId: "job-1",
        state: "prepared",
        adapter: "greenhouse",
        fields: [],
      },
      {
        id: "app-2",
        jobId: "job-2",
        state: "prepared",
        adapter: "greenhouse",
        fields: [],
      },
    ],
    settings: { applyMode: "live", autoSubmitApproved: true },
  };
  const submitted = [];
  const handlers = createApplyHandlers({
    workspace: makeWorkspace(data),
    liveSubmit: async ({ app }) => {
      submitted.push(app.id);
      return { ok: true };
    },
  });
  await handlers.apply({ payload: { jobIds: ["job-1"] } });
  assert.deepEqual(submitted, []);
  assert.equal(data.applications[0].state, "prepared");
  assert.equal(data.applications[1].state, "prepared");
  assert.equal(data.jobs[0].status, "approved");
  assert.equal(data.jobs[1].status, "approved");
});
