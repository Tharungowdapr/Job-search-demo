import test from "node:test";
import assert from "node:assert/strict";
import { createApplyHandlers } from "../apply/runner.mjs";

function workspaceWith(data) {
  let current = structuredClone(data);
  return {
    async read() {
      return structuredClone(current);
    },
    async write(next) {
      current = structuredClone(next);
    },
    snapshot() {
      return current;
    },
  };
}

const baseData = {
  settings: {
    autoSubmitApproved: true,
    applyMode: "live",
    featureFlags: {},
  },
  profile: {
    fullname: "Jane Doe",
    email: "jane@example.com",
    phone: "9999999999",
  },
  jobs: [
    {
      id: "job-1",
      title: "Backend Engineer",
      company: "Acme",
      status: "approved",
      url: "https://boards.greenhouse.io/acme/jobs/123",
    },
  ],
  applications: [],
  answerBank: [],
};

test("dry-run prepare fills known fields, asks help for unknown ones, reuses saved answer", async () => {
  const workspace = workspaceWith(baseData);
  const handlers = createApplyHandlers({ workspace });
  const first = await handlers.prepare({ payload: {} });
  assert.ok(first.needsHelp);
  assert.match(first.needsHelp.question, /Why do you want this role/);
  const data = workspace.snapshot();
  const app = data.applications[0];
  assert.equal(app.state, "needs_help");
  assert.equal(app.adapter, "greenhouse");
  assert.equal(app.unknownFields.length, 1);
  assert.equal(
    app.fields.find((f) => f.label === "Full name").value,
    "Jane Doe",
  );
  assert.ok(app.fields.every((f) => f.source !== "invented"));
  assert.ok(
    data.auditLog.some((entry) => entry.action === "application_prepared"),
  );

  const resumed = await handlers.prepare({
    payload: {
      question: first.needsHelp.question,
      answer: "I build reliable backend APIs.",
    },
  });
  assert.equal(resumed.summary.resumed, app.id);
  assert.equal(workspace.snapshot().answerBank.length, 1);
  assert.equal(workspace.snapshot().applications[0].state, "prepared");
});

test("background apply will not submit without a reviewed application packet", async () => {
  const data = structuredClone(baseData);
  data.applications = [
    {
      id: "app-1",
      jobId: "job-1",
      adapter: "greenhouse",
      state: "prepared",
      attempts: 0,
      fields: [
        {
          label: "Full name",
          required: true,
          value: "Jane Doe",
          source: "profile",
        },
      ],
    },
  ];
  const workspace = workspaceWith(data);
  const submitted = [];
  const handlers = createApplyHandlers({
    workspace,
    liveSubmit: async ({ app }) => {
      submitted.push(app.id);
      return { ok: true, screenshot: "data/screenshots/app-1.png" };
    },
  });
  const result = await handlers.apply({});
  assert.equal(result.summary.applied, 0);
  assert.deepEqual(submitted, []);
  assert.equal(workspace.snapshot().applications[0].state, "prepared");
  assert.equal(result.summary.skipped, "nothing-ready");

  // Unreviewed prepared records are never claimed by the submit worker.
  const again = structuredClone(workspace.snapshot());
  again.applications.push({
    id: "app-3",
    jobId: "job-1",
    adapter: "greenhouse",
    state: "prepared",
    attempts: 0,
    fields: [
      {
        label: "Full name",
        required: true,
        value: "Jane Doe",
        source: "profile",
      },
    ],
  });
  again.applications.push({
    id: "app-3",
    jobId: "job-1",
    adapter: "greenhouse",
    state: "prepared",
    attempts: 0,
    fields: [
      {
        label: "Full name",
        required: true,
        value: "Jane Doe",
        source: "profile",
      },
    ],
  });
  const blockedWorkspace = workspaceWith(again);
  const blockedHandlers = createApplyHandlers({
    workspace: blockedWorkspace,
    liveSubmit: async () => {
      throw new Error("must not submit duplicate");
    },
  });
  const blocked = await blockedHandlers.apply({});
  assert.equal(blocked.summary.skipped, "nothing-ready");
});
