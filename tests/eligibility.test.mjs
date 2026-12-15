import test from "node:test";
import assert from "node:assert/strict";
import { evaluateEligibility } from "../eligibility.mjs";

test("entry-level role without clear India remote eligibility stays in review", () => {
  const result = evaluateEligibility({
    title: "Graduate Software Engineer",
    location: "Remote",
    description:
      "New graduate role. Work authorization details are not provided.",
    compensation: "USD 95,000 per year",
  });

  assert.equal(result.decision, "review");
  assert.equal(result.gates.location.status, "review");
  assert.equal(result.gates.visaSponsorship.status, "review");
});

test("senior role is rejected by the entry-level eligibility gate", () => {
  const result = evaluateEligibility({
    title: "Senior Backend Engineer",
    location: "Bengaluru, India",
    description: "Senior role requiring 8+ years of experience.",
    compensation: "₹30 LPA per year",
  });

  assert.equal(result.decision, "fail");
  assert.equal(result.gates.seniority.status, "fail");
});

test("explicitly unavailable visa sponsorship fails overseas eligibility", () => {
  const result = evaluateEligibility({
    title: "Graduate Software Engineer",
    location: "Dublin, Ireland",
    description: "Graduate programme. We cannot sponsor a visa.",
    compensation: "€100,000 per year",
  });

  assert.equal(result.decision, "fail");
  assert.equal(result.gates.visaSponsorship.status, "fail");
});

test("profile role preferences stored as text do not break eligibility checks", () => {
  const result = evaluateEligibility(
    {
      title: "Graduate Backend Engineer",
      location: "Bengaluru, India",
      description: "New graduate role.",
      compensation: "₹22 LPA",
    },
    {
      roleFamilies:
        "Software Development Engineer, DevOps, AI/ML and Generative AI",
    },
  );

  assert.equal(result.gates.role.status, "pass");
  assert.match(result.gates.role.reason, /Software Development Engineer/i);
});
