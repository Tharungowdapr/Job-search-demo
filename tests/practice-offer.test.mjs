import test from "node:test";
import assert from "node:assert/strict";
import { questionsFor } from "../interview/questions.mjs";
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
  await handlePrepare(
    ctx,
    { method },
    {},
    new URL(`http://127.0.0.1:8765${urlPath}`),
  );
  return ctx.out;
}

test("question bank returns questions per round and difficulty and excludes asked ones", () => {
  const first = questionsFor({ round: "coding", difficulty: "medium", count: 2 });
  assert.equal(first.length, 2);
  const next = questionsFor({
    round: "coding",
    difficulty: "medium",
    count: 2,
    exclude: first,
  });
  assert.equal(next.some((question) => first.includes(question)), false);
  const hard = questionsFor({ round: "system_ml", difficulty: "hard", count: 1 });
  assert.equal(hard.length, 1);
});

test("GET /api/practice/questions lists rounds, rubric and saved summary", async () => {
  const ctx = makeCtx({ mockInterviews: [] });
  const res = await call(ctx, "/api/practice/questions?round=hr&difficulty=easy", "GET");
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.rounds, ["recruiter", "coding", "system_ml", "hr"]);
  assert.equal(res.body.questions.length, 3);
  assert.equal(res.body.rubric.length, 4);
  assert.equal(res.body.summary.sessions, 0);
});

test("practice start -> answer scores the answer and stores the session", async () => {
  const ctx = makeCtx({ auditLog: [], mockInterviews: [] });
  const started = await call(ctx, "/api/practice/start", "POST", {
    role: "Backend Engineer",
    round: "coding",
    difficulty: "medium",
  });
  assert.equal(started.status, 200);
  assert.ok(started.body.sessionId);
  assert.ok(started.body.question.length > 10);
  const answered = await call(ctx, "/api/practice/answer", "POST", {
    sessionId: started.body.sessionId,
    answer:
      "I would use a hash map. For example I built a tracker with an array loop, O(n) time, and mention edge cases like an empty input and a test for duplicates.",
  });
  assert.equal(answered.status, 200);
  assert.ok(answered.body.record.total > 0);
  assert.equal(answered.body.summary.answers, 1);
  assert.equal(answered.body.session.answers.length, 1);
  assert.ok(answered.body.session.nextReaskAt);
  const summary = await call(ctx, "/api/practice/summary", "GET");
  assert.equal(summary.body.sessions.length, 1);
  assert.equal(summary.body.sessions[0].answers, 1);
});

test("practice answer validates input", async () => {
  const ctx = makeCtx({ mockInterviews: [] });
  const missing = await call(ctx, "/api/practice/answer", "POST", {
    sessionId: "mock-missing",
    answer: "some answer text",
  });
  assert.equal(missing.status, 404);
  const started = await call(ctx, "/api/practice/start", "POST", { round: "hr" });
  const short = await call(ctx, "/api/practice/answer", "POST", {
    sessionId: started.body.sessionId,
    answer: "ok",
  });
  assert.equal(short.status, 400);
});

test("offers parse, compare and draft negotiation notes", async () => {
  const ctx = makeCtx({
    auditLog: [],
    structuredProfile: { fullName: "Asha Rao", skills: ["Python"], projects: [] },
  });
  const parsed = await call(ctx, "/api/offers/parse", "POST", {
    company: "Acme",
    body: "We are happy to offer you the Backend Engineer role at Acme. CTC 12 LPA. Joining date: 2027-01-10. Deadline: 2026-12-25.",
  });
  assert.equal(parsed.status, 200);
  const firstOfferId = parsed.body.offer.id;
  assert.equal(parsed.body.offer.company, "Acme");
  assert.equal(parsed.body.offer.ctcAnnualInr > 0, true);
  assert.ok(parsed.body.offer.deadline);
  const second = await call(ctx, "/api/offers/parse", "POST", {
    company: "Beta",
    body: "Offer for Beta. CTC 18 LPA. Joining date: 2027-02-01. Deadline: 2026-12-30.",
  });
  assert.equal(second.status, 200);
  const secondOfferId = second.body.offer.id;
  assert.equal(second.body.offers.length, 2);
  const compared = await call(ctx, "/api/offers/compare", "POST", {});
  assert.equal(compared.status, 200);
  assert.equal(compared.body.ranked.length, 2);
  assert.equal(compared.body.winner.company, "Beta");
  const note = await call(ctx, "/api/offers/negotiation", "POST", {
    offerId: firstOfferId,
  });
  assert.equal(note.status, 200);
  assert.equal(note.body.autoSend, false);
  assert.match(note.body.body, /another offer/);
  const removed = await call(ctx, "/api/offers/remove", "POST", {
    id: secondOfferId,
  });
  assert.equal(removed.status, 200);
  assert.equal(removed.body.offers.length, 1);
});

test("offer parse rejects empty text", async () => {
  const ctx = makeCtx({ offers: [] });
  const res = await call(ctx, "/api/offers/parse", "POST", { body: "hi" });
  assert.equal(res.status, 400);
});
