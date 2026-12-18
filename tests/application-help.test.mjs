import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { handleApprovals } from "../routes/approvals.mjs";

function makeCtx(data, dir) {
  let state = data;
  const out = {};
  const ctx = {
    DATA_DIR: dir,
    send: (_res, status, payload) => {
      out.status = status;
      out.body = payload;
      return true;
    },
    readJson: async () => ctx.input || {},
    readState: async () => state,
    writeState: async (next) => {
      state = next;
    },
    input: {},
    out,
    current: () => state,
  };
  return ctx;
}

async function call(ctx, urlPath, method, input) {
  ctx.input = input || {};
  for (const key of Object.keys(ctx.out)) delete ctx.out[key];
  await handleApprovals(
    ctx,
    { method },
    {},
    new URL(`http://127.0.0.1:8765${urlPath}`),
  );
  return ctx.out;
}

function baseData() {
  return {
    settings: { applyMode: "test" },
    profile: { noticePeriod: "30 days" },
    jobs: [
      {
        id: "job-1",
        title: "Backend Engineer",
        company: "Acme",
        url: "https://boards.greenhouse.io/acme/jobs/1",
        applyUrl: "https://boards.greenhouse.io/acme/jobs/1/apply",
      },
    ],
    applications: [
      {
        id: "app-1",
        jobId: "job-1",
        jobTitle: "Backend Engineer",
        company: "Acme",
        adapter: "greenhouse",
        state: "needs_help",
        fields: [
          { label: "Full name", required: true, value: "Jane Doe" },
          { label: "Notice period", required: true, value: "" },
          { label: "Why do you want this role?", required: true, value: "Old text" },
        ],
        unknownFields: ["Notice period"],
        history: [],
      },
    ],
    answerBank: [],
    auditLog: [],
  };
}

test("GET help returns missing-field suggestions with confidence", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "northstar-help-"));
  const ctx = makeCtx(baseData(), dir);
  const res = await call(ctx, "/api/applications/app-1/help", "GET");
  assert.equal(res.status, 200);
  assert.equal(res.body.job.applyUrl, "https://boards.greenhouse.io/acme/jobs/1/apply");
  const suggestion = res.body.suggestions.find((s) => s.label === "Notice period");
  assert.ok(suggestion);
  assert.equal(suggestion.answer, "30 days");
  assert.equal(suggestion.confidence, "medium");
  await fs.rm(dir, { recursive: true, force: true });
});

test("override updates resume, cover letter, matching answers and apply link", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "northstar-help-"));
  const ctx = makeCtx(baseData(), dir);
  const res = await call(ctx, "/api/applications/app-1/help", "POST", {
    action: "override",
    coverLetterText: "Dear Acme team, I build backend APIs.",
    alternativeApplyUrl: "https://acme.example/apply",
  });
  assert.equal(res.status, 200);
  const app = ctx.current().applications[0];
  assert.equal(app.alternativeApplyUrl, "https://acme.example/apply");
  assert.match(app.coverLetter.text, /Dear Acme team/);
  assert.equal(app.coverLetter.source, "owner-override");
  const why = app.fields.find((f) => f.label === "Why do you want this role?");
  assert.match(why.value, /Dear Acme team/);
  assert.equal(why.source, "owner-override");

  const bad = await call(ctx, "/api/applications/app-1/help", "POST", {
    action: "override",
    alternativeApplyUrl: "javascript:alert(1)",
  });
  assert.equal(bad.status, 400);
  await fs.rm(dir, { recursive: true, force: true });
});

test("attachment adds a link and rejects non-http links", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "northstar-help-"));
  const ctx = makeCtx(baseData(), dir);
  const res = await call(ctx, "/api/applications/app-1/help", "POST", {
    action: "attachment",
    name: "Portfolio",
    url: "https://example.com/portfolio",
  });
  assert.equal(res.status, 200);
  assert.equal(ctx.current().applications[0].attachments.length, 1);
  assert.equal(ctx.current().applications[0].attachments[0].name, "Portfolio");
  const bad = await call(ctx, "/api/applications/app-1/help", "POST", {
    action: "attachment",
    name: "Bad",
    url: "file:///etc/passwd",
  });
  assert.equal(bad.status, 400);
  await fs.rm(dir, { recursive: true, force: true });
});

test("answer: remember=false saves the field without touching the answer bank", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "northstar-help-"));
  const ctx = makeCtx(baseData(), dir);
  const res = await call(ctx, "/api/applications/app-1/answer", "POST", {
    label: "Notice period",
    answer: "45 days",
    remember: false,
  });
  assert.equal(res.status, 200);
  assert.equal(ctx.current().applications[0].fields.find((f) => f.label === "Notice period").value, "45 days");
  assert.equal((ctx.current().answerBank || []).length, 0);
  await fs.rm(dir, { recursive: true, force: true });
});
