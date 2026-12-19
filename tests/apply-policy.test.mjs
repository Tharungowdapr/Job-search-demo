import test from "node:test";
import assert from "node:assert/strict";
import { checkApplyPolicy, randomDelayMs } from "../apply/policy.mjs";
import { selectAdapter, isAssistSite } from "../apply/adapters.mjs";

const now = new Date("2026-12-16T10:00:00Z");
const settings = { autoSubmitApproved: true, applyMode: "live" };
const job = {
  id: "j1",
  title: "Backend Engineer",
  company: "Acme",
  status: "approved",
  url: "https://boards.greenhouse.io/acme/jobs/123",
};
const field = { label: "Full name", required: true, value: "Jane" };
const reviewedApplication = {
  state: "approved_to_submit",
  revision: 1,
  finalReview: { revision: 1, confirmedAt: "2026-12-16T10:00:00Z" },
};

test("policy blocks unapproved jobs, disabled auto-submit, caps and duplicates", () => {
  const base = {
    data: { settings, applications: [] },
    job,
    application: reviewedApplication,
    fields: [field],
    now,
    settings,
    adapter: selectAdapter(job.url, settings),
  };
  assert.equal(checkApplyPolicy(base).allowed, true);

  const unapproved = checkApplyPolicy({
    ...base,
    job: { ...job, status: "digested" },
  });
  assert.equal(unapproved.allowed, false);
  assert.deepEqual(unapproved.reasons, ["not-approved"]);

  const disabled = checkApplyPolicy({
    ...base,
    settings: { ...settings, autoSubmitApproved: false },
  });
  assert.deepEqual(disabled.reasons, ["auto-submit-disabled"]);

  const capped = checkApplyPolicy({
    ...base,
    data: {
      settings,
      applications: Array.from({ length: 15 }, (_, i) => ({
        company: `Other ${i}`,
        title: "Engineer",
        state: "submitted",
        submittedAt: "2026-12-16T09:00:00Z",
      })),
    },
  });
  assert.deepEqual(capped.reasons, ["daily-cap"]);

  const duplicate = checkApplyPolicy({
    ...base,
    data: {
      settings,
      applications: [
        {
          company: "Acme",
          title: "Backend Engineer",
          state: "submitted",
          submittedAt: "2026-12-01T09:00:00Z",
        },
      ],
    },
  });
  assert.deepEqual(duplicate.reasons, ["duplicate-company-role"]);

  const attempts = checkApplyPolicy({
    ...base,
    application: { ...reviewedApplication, attempts: 2 },
  });
  assert.deepEqual(attempts.reasons, ["max-attempts"]);
});

test("unknown required fields and CAPTCHA route to needs_help, never guess", () => {
  const base = {
    data: { settings, applications: [] },
    job,
    application: reviewedApplication,
    now,
    settings,
    adapter: selectAdapter(job.url, settings),
  };
  const unknown = checkApplyPolicy({
    ...base,
    fields: [field, { label: "Desired salary", required: true, value: "" }],
  });
  assert.equal(unknown.decision, "needs_help");
  assert.match(unknown.question, /Desired salary/);

  const captcha = checkApplyPolicy({
    ...base,
    fields: [field],
    application: { ...reviewedApplication, captchaDetected: true },
  });
  assert.equal(captcha.decision, "needs_help");
  assert.match(captcha.question, /CAPTCHA/);
  assert.ok(randomDelayMs(() => 0.5, 2000, 4000) === 3000);
});

test("an approved job alone cannot authorize background submission", () => {
  const result = checkApplyPolicy({
    data: { settings, applications: [] },
    job,
    application: { state: "prepared", revision: 0 },
    fields: [field],
    now,
    settings,
    adapter: selectAdapter(job.url, settings),
  });
  assert.equal(result.allowed, false);
  assert.deepEqual(result.reasons, ["application-review-required"]);
});

test("adapters gate Workable/generic behind flags and block unsupported sites", () => {
  assert.equal(
    selectAdapter("https://boards.greenhouse.io/acme/jobs/123").name,
    "greenhouse",
  );
  assert.equal(
    selectAdapter("https://apply.workable.com/acme/j/ABC123/").supported,
    false,
  );
  assert.equal(
    selectAdapter("https://apply.workable.com/acme/j/ABC123/", {
      featureFlags: { workable: true },
    }).mode,
    "fill-review",
  );
  assert.equal(
    selectAdapter("https://example.com/careers/apply", {
      featureFlags: { genericHeuristic: true },
    }).name,
    "generic",
  );
  assert.equal(
    selectAdapter("https://www.linkedin.com/jobs/view/123").supported,
    false,
  );
  assert.equal(
    selectAdapter("https://jobs.smartrecruiters.com/Acme/123").supported,
    true,
  );
  assert.equal(
    selectAdapter("http://boards.greenhouse.io/acme/jobs/123").supported,
    false,
  );
  assert.equal(isAssistSite("https://www.naukri.com/job-listings-123"), true);
  assert.equal(isAssistSite("https://evil.example/naukri.com"), false);
});
