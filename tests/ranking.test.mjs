import test from "node:test";
import assert from "node:assert/strict";
import { scoreProfileRelevance } from "../job-ranking.mjs";

test("profile relevance explains role and confirmed skill matches separately from eligibility", () => {
  const result = scoreProfileRelevance(
    {
      title: "Junior Backend Engineer",
      role: "Software Engineering",
      location: "Remote",
      description: "Entry-level role using Python and FastAPI.",
    },
    { roles: "backend engineering, AI / ML", skills: "Python, FastAPI" },
  );
  assert.ok(result.score > 0);
  assert.ok(result.roleMatches.includes("backend"));
  assert.deepEqual(result.skillMatches, ["Python", "FastAPI"]);
  assert.ok(result.score <= 100);
});

test("profile relevance reflects preferred location matches", () => {
  const result = scoreProfileRelevance(
    {
      title: "Backend Engineer",
      location: "Remote from India",
      description: "Build APIs.",
    },
    { roles: "backend", skills: "Python" },
    { targetLocations: "Remote from India, Germany" },
  );
  assert.deepEqual(result.locationMatches, ["Remote from India"]);
  assert.ok(
    result.reasons.some((reason) => reason.includes("Remote from India")),
  );
});

test("profile relevance handles an empty candidate profile without fabricated matches", () => {
  const result = scoreProfileRelevance(
    {
      title: "Backend Engineer",
      location: "Remote",
      description: "Backend APIs",
      compensation: "",
    },
    {},
  );
  assert.deepEqual(result.roleMatches, []);
  assert.deepEqual(result.skillMatches, []);
  assert.deepEqual(result.reasons, []);
});
