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
    applyMode: "dry-run",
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
  assert.equal(workspace.snapshot().applications[0].state, "prepared_dry_run");
});

test("dry-run apply marks ready without submitting; live requires approval and adapter", async () => {
  const data = structuredClone(baseData);
  data.applications = [
    {
      id: "app-1",
      jobId: "job-1",
      adapter: "greenhouse",
      state: "prepared_dry_run",
      dryRun: true,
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
  const handlers = createApplyHandlers({ workspace });
  const result = await handlers.apply({});
  assert.equal(result.summary.applied, 1);
  assert.equal(workspace.snapshot().applications[0].state, "dry_run_ready");
  assert.ok(workspace.snapshot().applications[0].fields.every((f) => f.source));

  // Approved job, live mode, live runner injected: submits once and is audited.
  const liveData = structuredClone(baseData);
  liveData.settings.applyMode = "live";
  liveData.applications = [
    {
      id: "app-2",
      jobId: "job-1",
      adapter: "greenhouse",
      state: "prepared",
      dryRun: false,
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
  const liveWorkspace = workspaceWith(liveData);
  const submitted = [];
  const liveHandlers = createApplyHandlers({
    workspace: liveWorkspace,
    liveSubmit: async ({ app }) => {
      submitted.push(app.id);
      return { ok: true, screenshot: "data/screenshots/app-2.png" };
    },
  });
  const applied = await liveHandlers.apply({});
  assert.equal(applied.summary.applied, 1);
  assert.deepEqual(submitted, ["app-2"]);
  const after = liveWorkspace.snapshot();
  assert.equal(after.applications[0].state, "submitted");
  assert.ok(
    after.auditLog.some((entry) => entry.action === "application_submitted"),
  );
  // Duplicate company+role within 30 days is blocked now.
  const again = structuredClone(after);
  again.applications.push({
    id: "app-3",
    jobId: "job-1",
    adapter: "greenhouse",
    state: "prepared",
    dryRun: false,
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
  assert.equal(blocked.summary.results[0].outcome, "blocked");
});
