import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyMailRules,
  extractDates,
  extractLinks,
  processMailMessage,
} from "../mail/classifier.mjs";
import { toIcs, upsertCalendarEvent } from "../calendar/events.mjs";

function fixtureData() {
  return {
    jobs: [{ id: "job-1", title: "Backend Engineer", company: "Acme" }],
    applications: [
      {
        id: "app-1",
        jobId: "job-1",
        company: "Acme",
        jobTitle: "Backend Engineer",
        state: "submitted",
      },
    ],
    auditLog: [],
    mailMessages: [],
  };
}

test("mail fixture interview invite updates status, creates calendar event and prep note", async () => {
  const data = fixtureData();
  const now = new Date("2026-12-16T10:00:00Z");
  const message = {
    id: "msg-1",
    threadId: "thread-1",
    messageId: "<msg-1@acme>",
    from: "recruiting@acme.com",
    subject: "Interview Invite: Backend Engineer at Acme",
    body: "Hi Jane, we would love to invite you to a technical interview for the Backend Engineer role at Acme. It will be on 2026-12-20 at 14:30 IST and will take 60 minutes. Join here: https://meet.google.com/abc-defg-hij",
    receivedAt: "2026-12-16T09:00:00Z",
  };
  const result = await processMailMessage({ data, message, now });
  assert.equal(result.classification.category, "interview_invite");
  assert.equal(result.statusUpdated, true);
  assert.equal(data.applications[0].state, "interview");
  assert.equal(result.calendar.action, "created");
  const event = result.calendar.event;
  assert.match(event.title, /Interview: Backend Engineer · Acme/);
  assert.equal(
    event.startAt,
    "2026-12-20T09:00:00.000Z",
    "14:30 IST is 09:00 UTC",
  );
  assert.equal(event.durationMinutes, 60);
  assert.match(event.link, /meet\.google\.com/);
  assert.match(event.prepNotes, /Prepare for interview/);
  assert.ok(
    data.auditLog.some((entry) => entry.action === "mail_status_applied"),
  );
  assert.match(toIcs(event), /BEGIN:VEVENT/);
});

test("calendar de-duplicates by thread and updates on reschedule", () => {
  const data = fixtureData();
  const now = new Date("2026-12-16T10:00:00Z");
  const base = {
    id: "cal-1",
    threadId: "thread-1",
    title: "Interview",
    startAt: "2026-12-20T14:30:00.000Z",
    prepNotes: "prep",
    createdAt: now.toISOString(),
  };
  const first = upsertCalendarEvent({ data, event: base, now });
  assert.equal(first.action, "created");
  const duplicate = upsertCalendarEvent({
    data,
    event: { ...base, startAt: "2026-12-20T14:30:00.000Z" },
    now,
  });
  assert.equal(duplicate.action, "deduped");
  assert.equal(data.calendarEvents.length, 1);
  const rescheduled = upsertCalendarEvent({
    data,
    event: { ...base, startAt: "2026-12-21T16:00:00.000Z" },
    now,
  });
  assert.equal(rescheduled.action, "updated");
  assert.equal(rescheduled.event.rescheduled, true);
  assert.equal(data.calendarEvents.length, 1);
  assert.equal(data.calendarEvents[0].startAt, "2026-12-21T16:00:00.000Z");
});

test("rules-first classifier covers rejection, OA, offer and falls back to model", async () => {
  assert.equal(
    classifyMailRules({
      subject: "Your application",
      body: "We regret to inform you that we will not move forward with your application.",
    }).category,
    "rejection",
  );
  assert.equal(
    classifyMailRules({
      subject: "Online assessment for Backend Engineer",
      body: "Please complete this coding test on HackerRank within 48 hours.",
    }).category,
    "assessment_oa",
  );
  assert.equal(
    classifyMailRules({
      subject: "Offer letter",
      body: "Congratulations! Please find your offer letter attached.",
    }).category,
    "offer",
  );
  assert.equal(
    classifyMailRules({ subject: "Hello", body: "Random newsletter" }).category,
    "other",
  );
  const data = fixtureData();
  const result = await processMailMessage({
    data,
    now: new Date("2026-12-16T10:00:00Z"),
    message: {
      id: "msg-2",
      threadId: "thread-2",
      subject: "Update from Acme Backend Engineer",
      body: "We would like to discuss the next steps for your Backend Engineer application.",
    },
    llmFallback: async () => ({
      category: "recruiter_outreach",
      confidence: 0.82,
    }),
  });
  assert.equal(result.classification.category, "recruiter_outreach");
  assert.equal(result.classification.source, "llm");
  assert.equal(Array.isArray(extractLinks("see https://x.test/a.")), true);
  assert.ok(
    extractDates("Interview on December 20, 2026 at 3:00 pm", new Date())
      .length >= 1,
  );
});

test("low-confidence mail changes are queued as suggestions instead of applied", async () => {
  const data = fixtureData();
  const result = await processMailMessage({
    data,
    autoApply: false,
    now: new Date("2026-12-16T10:00:00Z"),
    message: {
      id: "msg-3",
      threadId: "thread-3",
      subject: "Interview invitation for Backend Engineer at Acme",
      body: "We invite you to an interview.",
    },
  });
  assert.equal(result.statusUpdated, false);
  assert.equal(data.applications[0].state, "submitted");
  assert.equal(data.mailSuggestions.length, 1);
  assert.equal(data.mailSuggestions[0].suggestedStatus, "interview");
});
