import test from "node:test";
import assert from "node:assert/strict";
import { supportedPosting } from "../browser-agent.mjs";

test("visible apply adapter allowlist accepts known Greenhouse, Lever, and Ashby jobs", () => {
  assert.equal(
    supportedPosting("https://boards.greenhouse.io/example/jobs/12345")?.ats,
    "greenhouse",
  );
  assert.equal(
    supportedPosting("https://jobs.lever.co/example/role-id")?.ats,
    "lever",
  );
  assert.equal(
    supportedPosting(
      "https://jobs.ashbyhq.com/example/12345678-1234-4234-8234-1234567890ab",
    )?.ats,
    "ashby",
  );
  assert.equal(
    supportedPosting(
      "https://jobs.ashbyhq.com/example/12345678-1234-4234-8234-1234567890ab/application?source=career",
    )?.ats,
    "ashby",
  );
});

test("visible apply adapter rejects unapproved hosts, malformed Ashby IDs, and HTTP URLs", () => {
  assert.equal(
    supportedPosting(
      "https://jobs.ashbyhq.com.evil.test/example/12345678-1234-4234-8234-1234567890ab",
    ),
    null,
  );
  assert.equal(
    supportedPosting("https://jobs.ashbyhq.com/example/not-a-job-id"),
    null,
  );
  assert.equal(
    supportedPosting(
      "http://jobs.ashbyhq.com/example/12345678-1234-4234-8234-1234567890ab",
    ),
    null,
  );
  assert.equal(
    supportedPosting("https://jobs.smartrecruiters.com/example/role")?.ats,
    "smartrecruiters",
  );
});
