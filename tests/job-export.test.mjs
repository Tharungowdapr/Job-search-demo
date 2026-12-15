import test from "node:test";
import assert from "node:assert/strict";
import { exportJobsCsv, JOB_EXPORT_COLUMNS } from "../job-export.mjs";

test("job export includes source links, relevance, eligibility gates, and evidence excerpts", () => {
  const csv = exportJobsCsv([
    {
      title: "Backend Engineer",
      company: "Example Co",
      role: "Software Engineering",
      location: "Remote",
      compensation: "USD 100,000 per year",
      status: "new",
      source: "Company board",
      sourceName: "Greenhouse",
      sourceUrl: "https://boards.greenhouse.io/example/jobs/1",
      url: "https://boards.greenhouse.io/example/jobs/1",
      description: "Build APIs, own backend services.",
      postedAt: "2026-12-10T00:00:00Z",
      updatedAt: "2026-12-12T00:00:00Z",
      searchRank: 74,
      searchMatchReasons: ["Title matches backend"],
      profileRelevance: {
        score: 82,
        reasons: ["Confirmed skill Python appears in posting"],
      },
      eligibility: "unknown",
      eligibilityReview: {
        decision: "review",
        summary: "Needs review for visa sponsorship.",
        preferenceSnapshot: {
          usd: {
            value: 90000,
            source: "user",
            confirmedAt: "2026-12-01T00:00:00Z",
          },
        },
        gates: {
          role: {
            status: "pass",
            reason: "Target role match",
            evidence: "Backend Engineer",
          },
          seniority: {
            status: "pass",
            reason: "Graduate role",
            evidence: "Entry-level",
          },
          location: {
            status: "review",
            reason: "Remote location unclear",
            evidence: "Remote",
          },
          visaSponsorship: {
            status: "review",
            reason: "Sponsorship unclear",
            evidence: "No explicit evidence found.",
          },
          compensation: {
            status: "pass",
            reason: "Salary threshold met",
            evidence: "USD 100,000 per year",
          },
        },
      },
    },
  ]);
  for (const column of [
    "Source listing URL",
    "Profile relevance score / 100",
    "Eligibility decision",
    "Eligibility preference snapshot (value and provenance)",
    "Visa sponsorship gate reason",
    "Visa sponsorship evidence excerpt",
    "Compensation evidence excerpt",
  ])
    assert.ok(JOB_EXPORT_COLUMNS.includes(column), column);
  assert.ok(csv.includes("Needs review for visa sponsorship."));
  assert.ok(csv.includes("Confirmed skill Python appears in posting"));
  assert.ok(csv.includes("Title matches backend"));
  assert.ok(csv.includes("USD 100,000 per year"));
  assert.ok(csv.includes("usd"));
  assert.ok(csv.includes("confirmedAt"));
  assert.ok(csv.includes("90000"));
  assert.ok(csv.includes("https://boards.greenhouse.io/example/jobs/1"));
});

test("CSV export quotes cells and neutralizes spreadsheet formulas from imported fields", () => {
  const csv = exportJobsCsv([
    {
      title: '=HYPERLINK("https://evil.test","click")',
      company: "A, B\nC",
      description: "=2+2",
    },
  ]);
  assert.ok(csv.includes("'=HYPERLINK("));
  assert.ok(csv.includes('"A, B\nC"'));
  assert.ok(csv.includes("'=2+2"));
  assert.ok(csv.startsWith("\uFEFF"));
});
