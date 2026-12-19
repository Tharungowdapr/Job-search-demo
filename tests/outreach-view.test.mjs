import test from "node:test";
import assert from "node:assert/strict";
import { handleIntake } from "../routes/intake.mjs";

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
  await handleIntake(
    ctx,
    { method },
    {},
    new URL(`http://127.0.0.1:8765${urlPath}`),
  );
  return ctx.out;
}

function baseData() {
  return {
    structuredProfile: {
      fullName: "Asha Rao",
      skills: ["Python", "SQL"],
      projects: [
        {
          name: "Job Tracker",
          oneLiner: "Tracks applications with Python",
          stack: ["Python"],
        },
      ],
    },
    jobs: [
      {
        id: "job-1",
        company: "Acme",
        title: "Backend Engineer",
        score: 82,
        url: "https://acme.example/jobs/1",
      },
    ],
    contacts: [
      { id: "c-1", name: "Ravi", company: "Acme", status: "sent", channel: "linkedin" },
    ],
    outreachEvents: [],
    auditLog: [],
  };
}

test("GET outreach plan includes contacts, events and the Monday target list", async () => {
  const ctx = makeCtx(baseData());
  const res = await call(ctx, "/api/outreach/plan", "GET");
  assert.equal(res.status, 200);
  assert.equal(res.body.contacts.length, 1);
  assert.equal(res.body.events.length, 0);
  assert.equal(res.body.plan.targets[0].company, "Acme");
  assert.ok(res.body.plan.targets[0].links.length > 0);
  assert.equal(res.body.progress.goal > 0, true);
});

test("draft -> event -> contact status flow updates plan data", async () => {
  const ctx = makeCtx(baseData());
  const draft = await call(ctx, "/api/outreach/drafts", "POST", {
    kind: "referral",
    variant: "A",
    jobId: "job-1",
    contact: { name: "Ravi" },
  });
  assert.equal(draft.status, 200);
  assert.match(draft.body.subject, /Acme/);
  assert.ok(draft.body.words > 0);
  assert.equal(draft.body.autoSend, false);
  assert.equal(draft.body.confirmation.ok, true);

  const logged = await call(ctx, "/api/outreach/events", "POST", {
    kind: "referral",
    template: "referral",
    channel: "linkedin",
    type: "sent",
    contactId: "c-1",
    jobId: "job-1",
    note: draft.body.subject,
  });
  assert.equal(logged.status, 200);
  assert.equal(logged.body.analytics.totals.sent, 1);
  const plan = await call(ctx, "/api/outreach/plan", "GET");
  assert.equal(plan.body.progress.sent, 1);
  assert.equal(plan.body.events.length, 1);
  assert.equal(plan.body.contacts[0].lastContactedAt !== null, true);
});

test("contacts can be added and status updated", async () => {
  const ctx = makeCtx(baseData());
  const added = await call(ctx, "/api/outreach/contacts", "POST", {
    name: "Meera",
    company: "Beta",
    channel: "email",
    howConnected: "alumni",
  });
  assert.equal(added.status, 200);
  const addedId = added.body.id;
  assert.equal(ctx.current().contacts.length, 2);
  const updated = await call(ctx, "/api/outreach/contacts", "POST", {
    id: addedId,
    patch: { status: "replied" },
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.status, "replied");
  const plan = await call(ctx, "/api/outreach/plan", "GET");
  assert.equal(plan.body.contacts.find((c) => c.id === addedId).status, "replied");
});
