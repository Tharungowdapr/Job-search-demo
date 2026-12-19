import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { saveResume } from "../resume-store.mjs";
import { handleApplications } from "../routes/applications.mjs";
import {
  APPLICATION_STATES as S,
  createApplication,
  editApplication,
  transitionApplication,
} from "../workflow.mjs";

async function testWorkspace(t) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "northstar-phase4-"));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  const resume = await saveResume({
    bytes: Buffer.from("%PDF-1.4 phase4 fixture"),
    filename: "resume.pdf",
    dataDirectory: dataDir,
  });
  const job = {
    id: "job-1",
    title: "Graduate Backend Engineer",
    company: "Acme",
    url: "https://boards.greenhouse.io/acme/jobs/1",
    applyUrl: "https://boards.greenhouse.io/acme/jobs/1",
    status: "approved",
    eligibilityReview: { decision: "pass", summary: "eligible" },
  };
  let current = {
    jobs: [job],
    applications: [],
    profile: { fullname: "Jane Doe", activeResumeId: resume.id },
    settings: {},
  };
  const ctx = {
    DATA_DIR: dataDir,
    applicationBusy: new Set(),
    send(res, status, body) {
      res.status = status;
      res.body = body;
      return true;
    },
    readJson: async () => ({}),
    readState: async () => structuredClone(current),
    writeState: async (next) => {
      current = structuredClone(next);
    },
    recoverInterruptedSubmissions: async (data) => data,
  };
  return {
    ctx,
    dataDir,
    resume,
    job,
    current: () => current,
    setCurrent: (data) => {
      current = data;
    },
  };
}

test("job approval preparation reuses its draft and captures the actual form without submitting", async (t) => {
  const workspace = await testWorkspace(t);
  const prior = {
    id: "app-draft",
    jobId: "job-1",
    state: "prepared",
    fields: [{ label: "Synthetic field" }],
  };
  workspace.setCurrent({ ...workspace.current(), applications: [prior] });
  let submitCount = 0;
  const route = {
    ...workspace.ctx,
    readJson: async () => ({ jobId: "job-1" }),
    hasApplicationSession: () => false,
    prepareApplicationForm: async ({ job, resume }) => {
      assert.equal(job.url, "https://boards.greenhouse.io/acme/jobs/1");
      assert.equal(resume.id, workspace.resume.id);
      return {
        sessionId: "form-session",
        ats: "greenhouse",
        pageUrl: job.url,
        title: "Apply to Acme",
        fields: [
          {
            frameIndex: 0,
            index: 0,
            label: "Full name",
            type: "text",
            required: true,
            value: "Jane Doe",
            source: "profile",
          },
        ],
        unresolvedRequired: [],
        humanBarriers: [],
        formDetected: true,
        filledCount: 1,
        message: "form ready",
      };
    },
    submitApplicationForm: async () => {
      submitCount += 1;
      return { observedSuccess: true, evidence: {} };
    },
  };
  const res = {};
  await handleApplications(
    route,
    { method: "POST" },
    res,
    new URL("http://localhost/api/applications/prepare"),
  );
  assert.equal(res.status, 201);
  assert.equal(workspace.current().applications.length, 1);
  const app = workspace.current().applications[0];
  assert.equal(app.id, prior.id);
  assert.equal(app.state, S.AWAITING_USER_REVIEW);
  assert.equal(app.resumeId, workspace.resume.id);
  assert.equal(app.fields[0].label, "Full name");
  assert.equal(app.finalReview, null);
  assert.equal(submitCount, 0);
});

function reviewedApplication(resumeId, job, profile) {
  let app = createApplication({
    id: "11111111-1111-4111-8111-111111111111",
    jobId: job.id,
  });
  app = transitionApplication(app, S.ELIGIBLE);
  app = transitionApplication(app, S.SELECTED);
  app = transitionApplication(app, S.PREPARING);
  app = editApplication(app, {
    requiredAnswers: [
      { label: "Full name", required: true, value: "Jane Doe" },
    ],
    unresolvedRequired: [],
  });
  app = transitionApplication(app, S.FILLED);
  app = transitionApplication(app, S.AWAITING_USER_REVIEW);
  return {
    ...app,
    sessionId: "form-session",
    ats: "greenhouse",
    resumeId,
    formDetected: true,
    fields: [
      {
        frameIndex: 0,
        index: 0,
        label: "Full name",
        type: "text",
        required: true,
        value: "Jane Doe",
        source: "profile",
      },
    ],
    unresolvedRequired: [],
    pageUrl: job.url,
    reviewedJob: {
      title: job.title,
      company: job.company,
      url: job.url,
      applyUrl: job.applyUrl,
    },
    reviewedProfileDigest: createHash("sha256")
      .update(JSON.stringify({ profile, structuredProfile: {} }))
      .digest("hex"),
  };
}

test("an application only submits after explicit, current-version review and stores confirmation evidence", async (t) => {
  const workspace = await testWorkspace(t);
  const initial = workspace.current();
  initial.applications = [
    reviewedApplication(workspace.resume.id, workspace.job, initial.profile),
  ];
  workspace.setCurrent(initial);
  let submitCount = 0;
  const route = {
    ...workspace.ctx,
    readJson: async (_req, _limit) => ({
      confirmedByUser: true,
      revision: workspace.current().applications[0].revision,
    }),
    hasApplicationSession: () => true,
    refreshApplicationForm: async () => ({
      fields: workspace.current().applications[0].fields,
      unresolvedRequired: [],
      humanBarriers: [],
      filledCount: 1,
      pageUrl: workspace.job.url,
    }),
    submitApplicationForm: async () => {
      submitCount += 1;
      return {
        observedSuccess: true,
        evidence: {
          source: "fixture",
          confirmationText: "Application received",
        },
      };
    },
  };
  const res = {};
  await handleApplications(
    route,
    { method: "POST" },
    res,
    new URL(
      "http://localhost/api/applications/11111111-1111-4111-8111-111111111111/approve-submit",
    ),
  );
  assert.equal(res.status, 200);
  assert.equal(submitCount, 1);
  assert.equal(workspace.current().applications[0].state, S.SUBMITTED);
  assert.equal(
    workspace.current().applications[0].submissionEvidence.confirmationText,
    "Application received",
  );
  assert.equal(workspace.current().jobs[0].status, "applied");
});

test("an absent checkbox confirmation does not activate the employer submit control", async (t) => {
  const workspace = await testWorkspace(t);
  const initial = workspace.current();
  initial.applications = [
    reviewedApplication(workspace.resume.id, workspace.job, initial.profile),
  ];
  workspace.setCurrent(initial);
  let submitCount = 0;
  const route = {
    ...workspace.ctx,
    readJson: async () => ({
      confirmedByUser: false,
      revision: workspace.current().applications[0].revision,
    }),
    submitApplicationForm: async () => {
      submitCount += 1;
      return { observedSuccess: true, evidence: {} };
    },
  };
  const res = {};
  await handleApplications(
    route,
    { method: "POST" },
    res,
    new URL(
      "http://localhost/api/applications/11111111-1111-4111-8111-111111111111/approve-submit",
    ),
  );
  assert.equal(res.status, 400);
  assert.equal(submitCount, 0);
});
