import test from "node:test";
import assert from "node:assert/strict";
import { buildEligibilityConfig } from "../eligibility-config.mjs";
import { evaluateEligibility } from "../eligibility.mjs";
import { roleMatch } from "../core/match.mjs";
import { dedupeJobs, normalizeJob, profileMatch } from "../sources/scanner.mjs";

test("regional salary preferences keep India base floor separate from total and remote floor", () => {
  const config = buildEligibilityConfig(
    {},
    {
      preferences: {
        regions: [
          {
            id: "india",
            enabled: true,
            minPay: { amount: 2_100_000, currency: "INR", period: "year" },
          },
          {
            id: "abroad",
            enabled: true,
            minPay: { amount: 90_000, currency: "EUR", period: "year" },
          },
          {
            id: "remote",
            enabled: true,
            minPay: { amount: 25_000, currency: "USD", period: "year" },
          },
        ],
      },
    },
  );
  assert.equal(config.minimumIndiaTotalCompensationINR, 2_100_000);
  assert.equal(config.minimumIndiaBaseCompensationINR, 1_500_000);
  assert.equal(config.minimumOverseasAnnualEUR, 90_000);
  assert.equal(config.minimumRemoteIndiaAnnualUSD, 25_000);
});

test("explicit worldwide remote uses the remote-from-India USD target", () => {
  const job = {
    title: "Graduate Software Engineer",
    location: "Remote worldwide",
    description: "New graduate role. Work from anywhere.",
    salaryText: "USD 30,000 per year",
  };
  const result = evaluateEligibility(
    job,
    {},
    {
      minimumRemoteIndiaAnnualUSD: 25_000,
      minimumOverseasAnnualUSD: 90_000,
    },
  );
  assert.equal(result.gates.compensation.status, "pass");
  assert.match(result.gates.compensation.reason, /remote-from-India target/);
});

test("role matching recognizes DevOps and GenAI title variants", () => {
  assert.equal(
    roleMatch("Site Reliability Engineer", "", { roleFamilies: ["devops"] })
      .pass,
    true,
  );
  assert.equal(
    roleMatch("GenAI Engineer", "", { roleFamilies: ["ml-engineer"] })
      .pass,
    true,
  );
});

test("role parser does not apply remote threshold to a location-restricted foreign job", () => {
  const result = evaluateEligibility(
    {
      title: "Graduate Software Engineer",
      location: "Remote - US only",
      description: "New graduate role.",
      salaryText: "USD 30,000 per year",
    },
    {},
    { minimumRemoteIndiaAnnualUSD: 25_000, minimumOverseasAnnualUSD: 90_000 },
  );
  assert.equal(result.gates.compensation.status, "fail");
  assert.match(result.gates.compensation.reason, /USD 90,000/);
});

test("scanner keeps remote USD jobs for contextual eligibility instead of applying one global INR floor", () => {
  const result = profileMatch(
    {
      title: "Graduate Software Engineer",
      location: "Remote worldwide",
      salaryText: "USD 25,000 per year",
    },
    {
      preferences: {
        roleFamilies: ["software engineer"],
        minimumCompensation: {
          amount: 2_100_000,
          currency: "INR",
          basis: "annual",
        },
      },
    },
  );
  assert.equal(result.ok, true);
});

test("scanner normalizes salary fields and canonicalizes host and tracking parameters", () => {
  const job = normalizeJob({
    title: "Backend Engineer",
    url: "https://www.example.com/jobs/123/?utm_source=feed#apply",
    salary: "USD 100,000 per year",
  });
  assert.equal(job.url, "https://example.com/jobs/123");
  assert.equal(job.salaryText, "USD 100,000 per year");
  assert.equal(job.compensation, "USD 100,000 per year");
});

test("similar titles with distinct requisition IDs remain separate", () => {
  const first = normalizeJob(
    {
      title: "Backend Engineer",
      company: "Acme",
      location: "Bengaluru, India",
      externalId: "req-101",
      url: "https://jobs.acme.test/101",
    },
    { provider: "greenhouse" },
  );
  const second = normalizeJob(
    {
      title: "Backend Engineer",
      company: "Acme",
      location: "Bengaluru, India",
      externalId: "req-202",
      url: "https://jobs.acme.test/202",
    },
    { provider: "greenhouse" },
  );
  assert.equal(dedupeJobs([first, second]).length, 2);
});

test("canonical URLs merge duplicate listings from separate sources", () => {
  const first = normalizeJob(
    {
      title: "Backend Engineer",
      company: "Acme",
      location: "Bengaluru, India",
      url: "https://www.acme.test/jobs/backend?utm_source=a",
    },
    { provider: "one" },
  );
  const second = normalizeJob(
    {
      title: "Backend Engineer",
      company: "Acme",
      location: "Bengaluru, India",
      url: "https://acme.test/jobs/backend",
    },
    { provider: "two" },
  );
  const jobs = dedupeJobs([first, second]);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].sources.length, 2);
});
