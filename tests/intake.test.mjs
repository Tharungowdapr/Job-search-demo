import test from "node:test";
import assert from "node:assert/strict";
import {
  inferLane,
  parseAlertEmail,
  EARLY_CAREER_PRESETS,
} from "../intake/parsers.mjs";
import {
  addCampusDrive,
  campusCalendarEvents,
  campusOverview,
  checkEligibility,
  deadlineReminders,
} from "../intake/campus.mjs";
import {
  captureJob,
  parseCaptureCommand,
  verifyCaptureAuth,
} from "../intake/quick-capture.mjs";

test("alert email parser supports Internshala, Unstop, Wellfound and YC with lane tags", () => {
  const intern = parseAlertEmail({
    from: "alerts@internshala.com",
    subject: "New internship matches",
    body: "Backend Developer Intern at Acme Labs\nhttps://internshala.com/internship/detail/123",
    receivedAt: "2026-12-16T08:00:00Z",
  });
  assert.equal(intern.source, "internshala");
  assert.equal(intern.supported, true);
  assert.equal(intern.jobs[0].lane, "internship");
  assert.equal(intern.jobs[0].company, "Acme Labs");
  assert.match(intern.jobs[0].url, /internshala\.com/);

  const yc = parseAlertEmail({
    from: "jobs@workatastartup.com",
    subject: "New grad Software Engineer at StealthAI",
    html: "<p>New grad Software Engineer at StealthAI</p><a href='https://www.workatastartup.com/jobs/9'>Apply</a>",
  });
  assert.equal(yc.source, "yc");
  assert.equal(yc.jobs[0].lane, "new-grad");
  const wellfound = parseAlertEmail({
    from: "notifications@wellfound.com",
    subject: "Startup roles for you",
    body: "Founding Engineer at EarlyCo https://wellfound.com/jobs/1",
  });
  assert.equal(wellfound.source, "wellfound");
  assert.ok(["startup", "new-grad"].includes(wellfound.jobs[0].lane));
  const unstop = parseAlertEmail({
    from: "hello@unstop.com",
    subject: "Unstop hiring challenge",
    body: "Data Analyst at Unstop partner https://unstop.com/jobs/2",
  });
  assert.equal(unstop.source, "unstop");
  assert.equal(inferLane({ text: "Freelance React developer" }), "freelance");
  assert.equal(inferLane({ text: "Campus placement drive" }), "campus");
  assert.ok(
    EARLY_CAREER_PRESETS.some((preset) => preset.mode === "alert-email"),
  );
});

test("campus eligibility check and deadline reminders with calendar events", () => {
  const now = new Date("2026-12-16T13:00:00Z");
  const data = { campusDrives: [] };
  const drive = addCampusDrive(data, {
    company: "Acme",
    role: "SDE",
    date: "2026-12-22T04:00:00Z",
    registrationDeadline: "2026-12-18T12:00:00Z",
    eligibility: { cgpa: 7.5, branches: ["CSE", "ISE"], backlogs: 0 },
    rounds: [{ name: "online test", date: "2026-12-20T04:00:00Z" }],
    link: "https://campus.acme.test/apply",
  });
  const profile = { cgpa: 8.1, branch: "CSE", backlogs: 0 };
  assert.equal(checkEligibility(profile, drive).eligible, true);
  const low = checkEligibility(
    { cgpa: 6.5, branch: "CSE", backlogs: 0 },
    drive,
  );
  assert.equal(low.eligible, false);
  assert.ok(low.reasons.some((reason) => reason.code === "cgpa"));
  const branch = checkEligibility(
    { cgpa: 8.1, branch: "ECE", backlogs: 0 },
    drive,
  );
  assert.ok(branch.reasons.some((reason) => reason.code === "branch"));
  const backlog = checkEligibility(
    { cgpa: 8.1, branch: "CSE", backlogs: 1 },
    drive,
  );
  assert.ok(backlog.reasons.some((reason) => reason.code === "backlogs"));
  const unknown = checkEligibility({}, drive);
  assert.equal(unknown.eligible, false);
  assert.ok(unknown.reasons.some((reason) => reason.code === "cgpa_unknown"));

  const reminders = deadlineReminders(data.campusDrives, now);
  assert.equal(reminders.length, 1);
  assert.equal(reminders[0].daysLeft, 2);
  assert.match(reminders[0].message, /in 2 days/);
  const far = deadlineReminders(
    data.campusDrives,
    new Date("2026-12-14T09:00:00Z"),
  );
  assert.equal(far.length, 0);
  const overview = campusOverview({ data, profile, now });
  assert.equal(overview.drives[0].eligibility.eligible, true);
  assert.equal(overview.calendarEvents.length, 3);
  assert.ok(
    overview.calendarEvents.some((event) => event.round === "online test"),
  );
  assert.equal(campusCalendarEvents(data.campusDrives).length, 3);
});

test("quick capture auth rejects non-owner Telegram, ntfy, email and browser callers", () => {
  const settings = {
    telegramChatId: "12345",
    telegramCaptureSecret: "north",
    ntfyTopic: "northstar-abc",
    ownerEmail: "owner@example.com",
  };
  assert.equal(
    verifyCaptureAuth({
      channel: "telegram",
      chatId: "12345",
      text: "north apply https://x.test/1",
      settings,
    }).ok,
    true,
  );
  assert.equal(
    verifyCaptureAuth({
      channel: "telegram",
      chatId: "999",
      text: "north apply https://x.test/1",
      settings,
    }).ok,
    false,
  );
  assert.equal(
    verifyCaptureAuth({
      channel: "telegram",
      chatId: "12345",
      text: "apply https://x.test/1",
      settings,
    }).ok,
    false,
  );
  assert.equal(
    verifyCaptureAuth({ channel: "ntfy", topic: "northstar-abc", settings }).ok,
    true,
  );
  assert.equal(
    verifyCaptureAuth({ channel: "ntfy", topic: "other", settings }).ok,
    false,
  );
  assert.equal(
    verifyCaptureAuth({
      channel: "email",
      from: "Owner <owner@example.com>",
      settings,
    }).ok,
    true,
  );
  assert.equal(
    verifyCaptureAuth({
      channel: "email",
      from: "stranger@example.com",
      settings,
    }).ok,
    false,
  );
  assert.equal(
    verifyCaptureAuth({ channel: "browser", token: "tok", assistToken: "tok" })
      .ok,
    true,
  );
  assert.equal(
    verifyCaptureAuth({ channel: "browser", token: "bad", assistToken: "tok" })
      .ok,
    false,
  );
  assert.equal(verifyCaptureAuth({ channel: "sms", settings }).ok, false);
  const parsed = parseCaptureCommand(
    "north apply https://jobs.test/42",
    settings,
  );
  assert.deepEqual(parsed, { url: "https://jobs.test/42", command: "apply" });
  assert.equal(
    parseCaptureCommand("north hello https://jobs.test/42", settings),
    null,
  );
});

test("phone quick capture adds a scored job once and dedupes repeats", async () => {
  const data = { jobs: [], settings: {}, capturedUrlHashes: [] };
  const now = new Date("2026-12-16T09:00:00Z");
  let fetchCount = 0;
  const result = await captureJob({
    data,
    text: "apply https://jobs.test/42",
    channel: "telegram",
    now,
    fetchPage: async () => {
      fetchCount += 1;
      return {
        title: "Backend Engineer at Acme",
        text: "Backend Engineer at Acme. Python role.",
      };
    },
    extract: async () => ({
      title: "Backend Engineer",
      company: "Acme",
      lane: "new-grad",
    }),
    score: async () => 77,
  });
  assert.equal(result.ok, true);
  assert.equal(fetchCount, 1);
  assert.equal(result.job.score, 77);
  assert.equal(result.job.company, "Acme");
  assert.equal(result.job.lane, "new-grad");
  assert.equal(result.job.status, "captured");
  assert.equal(data.jobs.length, 1);
  const again = await captureJob({
    data,
    text: "apply https://jobs.test/42",
    channel: "telegram",
    now,
    fetchPage: async () => {
      fetchCount += 1;
      return null;
    },
  });
  assert.equal(again.ok, false);
  assert.equal(again.duplicate, true);
  assert.equal(data.jobs.length, 1);
  assert.equal(fetchCount, 1);
  const noUrl = await captureJob({ data, text: "apply now" });
  assert.equal(noUrl.ok, false);
});
