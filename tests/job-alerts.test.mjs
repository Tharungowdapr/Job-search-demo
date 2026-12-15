import test from "node:test";
import assert from "node:assert/strict";
import { decodeGmailBody, parseJobAlert } from "../job-alerts.mjs";

test("job alert parser returns attributed listings for review and ignores non-job links", () => {
  const jobs = parseJobAlert({
    id: "mail-1",
    subject: "Backend jobs you may like",
    from: "alerts@naukri.com",
    date: "2026-12-14T10:00:00Z",
    html: '<a href="https://careers.example.com/jobs/123?x=1&amp;y=2">Junior Backend Engineer</a><a href="https://naukri.com/unsubscribe">Unsubscribe</a>',
    text: "New roles in Bengaluru",
  });
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].sourceName, "Naukri");
  assert.equal(jobs[0].title, "Junior Backend Engineer");
  assert.equal(jobs[0].url, "https://careers.example.com/jobs/123?x=1&y=2");
  assert.equal(jobs[0].manualApply, true);
  assert.equal(jobs[0].eligibility, "unknown");
});

test("job alert parser accepts supported posting URLs from plain text and uses a generic source when unknown", () => {
  const jobs = parseJobAlert({
    id: "mail-2",
    subject: "New role",
    from: "updates@unknown.example",
    snippet: "Apply: https://jobs.example.com/openings/backend-engineer",
  });
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].sourceName, "Email job alert");
  assert.equal(jobs[0].title, "New role");
});

test("Gmail nested MIME body decoder handles base64url without padding", () => {
  const encoded = Buffer.from("<b>Backend job</b>", "utf8")
    .toString("base64url")
    .replace(/=/g, "");
  const body = decodeGmailBody({
    mimeType: "multipart/alternative",
    parts: [
      {
        mimeType: "text/plain",
        body: { data: Buffer.from("Backend job").toString("base64url") },
      },
      { mimeType: "text/html", body: { data: encoded } },
    ],
  });
  assert.equal(body.text, "Backend job");
  assert.equal(body.html, "<b>Backend job</b>");
});
