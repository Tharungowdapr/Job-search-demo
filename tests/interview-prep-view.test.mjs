import test from "node:test";
import assert from "node:assert/strict";
import { handlePrepare } from "../routes/prepare.mjs";

function makeCtx(data) {
  let state = data;
  const out = {};
  const ctx = {
    send: (_res, status, payload) => {
      out.status = status;
      out.body = payload;
      return true;
    },
    readState: async () => state,
    writeState: async (next) => {
      state = next;
    },
    readJson: async () => ctx.input || {},
    input: {},
    out,
    current: () => state,
  };
  return ctx;
}

async function call(ctx, urlPath, method, input) {
  ctx.input = input || {};
  for (const key of Object.keys(ctx.out)) delete ctx.out[key];
  const res = {
    headers: null,
    body: "",
    writeHead(status, headers) {
      this.status = status;
      this.headers = headers;
    },
    end(body) {
      this.body = body || "";
    },
  };
  await handlePrepare(
    ctx,
    { method },
    res,
    new URL(`http://127.0.0.1:8765${urlPath}`),
  );
  return { ...ctx.out, res };
}

function baseData() {
  const at = new Date(Date.now() + 5 * 86400000).toISOString();
  return {
    jobs: [
      {
        id: "job-1",
        title: "Backend Engineer",
        company: "Acme",
        description: "Python FastAPI PostgreSQL backend APIs",
      },
    ],
    structuredProfile: {
      skills: ["Python", "SQL"],
      projects: [
        {
          name: "Job Search Agent",
          description: "Built an API with Python and Playwright for job tracking",
          stack: ["Python", "SQL"],
          bullets: [{ text: "Built REST API with 80% test coverage" }],
        },
      ],
    },
    calendarEvents: [],
    prepareProgress: { doneTopics: [], plan: { days: [] } },
    interviews: [
      { id: "int-1", company: "Acme", role: "Backend Engineer", round: "Technical", at },
    ],
  };
}

test("prep pack returns topics, rounds, STAR stories, study plan and job match", async () => {
  const ctx = makeCtx(baseData());
  const result = await call(ctx, "/api/prepare/interview/int-1/prep", "GET");
  assert.equal(result.status, 200);
  assert.equal(result.body.pack.company, "Acme");
  assert.ok(result.body.pack.topics.length > 0);
  assert.ok(result.body.pack.starStories.length >= 1);
  assert.ok(result.body.plan.blocks.length > 0);
  assert.equal(result.body.coverage.percent >= 0, true);
  assert.equal(result.body.jobId, "job-1");
});

test("prep download serves html, markdown and word content", async () => {
  const ctx = makeCtx(baseData());
  const html = await call(ctx, "/api/prepare/interview/int-1/prep/download?format=html", "GET");
  assert.equal(html.res.status, 200);
  assert.match(html.res.headers["Content-Type"], /text\/html/);
  assert.match(html.res.headers["Content-Disposition"], /attachment; filename="prep-acme-backend-engineer\.html"/);
  assert.match(html.res.body, /<h1>/);
  const md = await call(ctx, "/api/prepare/interview/int-1/prep/download?format=md", "GET");
  assert.match(md.res.headers["Content-Type"], /text\/markdown/);
  const doc = await call(ctx, "/api/prepare/interview/int-1/prep/download?format=docx", "GET");
  assert.match(doc.res.headers["Content-Disposition"], /\.docx"/);
});

test("study blocks go to calendar without becoming interviews again", async () => {
  const ctx = makeCtx(baseData());
  const added = await call(ctx, "/api/prepare/interview/int-1/calendar", "POST", {});
  assert.equal(added.status, 200);
  assert.ok(added.body.added > 0);
  const events = ctx.current().calendarEvents;
  assert.equal(events.length, added.body.added);
  assert.equal(events.every((event) => event.kind === "study"), true);
  const again = await call(ctx, "/api/prepare/interview/int-1/calendar", "POST", {});
  assert.equal(again.body.added, 0);
  assert.equal(ctx.current().calendarEvents.length, events.length);
  const list = await call(ctx, "/api/prepare/interviews", "GET");
  assert.equal(list.body.interviews.filter((item) => String(item.id) === "int-1").length, 1);
  const study = list.body.interviews.filter((item) => item.kind === "study");
  assert.equal(study.length, 0);
});

test("mark prepared stores the timestamp and prep returns it", async () => {
  const ctx = makeCtx(baseData());
  const marked = await call(ctx, "/api/prepare/progress", "POST", {
    preparedInterviewId: "int-1",
  });
  assert.equal(marked.status, 200);
  const prep = await call(ctx, "/api/prepare/interview/int-1/prep", "GET");
  assert.ok(prep.body.preparedAt);
});

test("unknown interview returns 404", async () => {
  const ctx = makeCtx(baseData());
  const result = await call(ctx, "/api/prepare/interview/missing/prep", "GET");
  assert.equal(result.status, 404);
});
