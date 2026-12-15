import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  emptyStructuredProfile,
  checkResumeCompleteness,
  generateCoverLetter,
  markProfileFieldEdited,
  selectResumeBullets,
  validateStructuredProfile,
} from "../profile.mjs";

test("profile schema file is valid JSON and documents the versioned profile", async () => {
  const schema = JSON.parse(
    await readFile(new URL("../profile.schema.json", import.meta.url), "utf8"),
  );
  assert.equal(schema.properties.schemaVersion.const, 1);
  assert.ok(schema.required.includes("factSources"));
});

test("empty structured profile validates without inventing candidate facts", () => {
  const profile = emptyStructuredProfile();
  assert.equal(validateStructuredProfile(profile), profile);
  assert.deepEqual(profile.projects, []);
  assert.deepEqual(profile.experience, []);
});

test("resume template selects only existing evidence bullet IDs", () => {
  const profile = emptyStructuredProfile();
  profile.projects.push({
    id: "project-1",
    name: "Sample project",
    oneLiner: "Test fixture only",
    tags: ["software"],
    bullets: [{ id: "bullet-1", text: "Fixture evidence", tags: ["backend"] }],
  });
  const selected = selectResumeBullets(profile, "sde", ["backend"]);
  assert.deepEqual(
    selected.find((item) => item.entryId === "project-1").bulletIds,
    ["bullet-1"],
  );
  assert.equal(Object.hasOwn(selected[0], "text"), false);
});

test("resume section ordering follows the selected SDE or ML template", () => {
  const profile = emptyStructuredProfile();
  profile.experience.push({
    id: "exp-1",
    name: "Candidate-provided role",
    oneLiner: "Fixture summary",
    tags: [],
    bullets: [{ id: "exp-bullet", text: "Fixture experience", tags: [] }],
  });
  profile.projects.push({
    id: "project-1",
    name: "Candidate-provided project",
    oneLiner: "Fixture summary",
    tags: [],
    bullets: [{ id: "project-bullet", text: "Fixture project", tags: [] }],
  });
  assert.deepEqual(
    selectResumeBullets(profile, "sde").map((item) => item.section),
    ["experience", "projects"],
  );
  assert.deepEqual(
    selectResumeBullets(profile, "ml").map((item) => item.section),
    ["projects", "experience"],
  );
});

test("profile validator rejects duplicate evidence IDs and unsupported provenance", () => {
  const duplicate = emptyStructuredProfile();
  duplicate.projects.push({
    id: "p",
    name: "Fixture",
    oneLiner: "Fixture",
    tags: [],
    bullets: [
      { id: "b", text: "One", tags: [] },
      { id: "b", text: "Two", tags: [] },
    ],
  });
  assert.throws(
    () => validateStructuredProfile(duplicate),
    /duplicate bullet id/,
  );

  const unsupportedSource = emptyStructuredProfile();
  unsupportedSource.factSources.name = {
    type: "model",
    confirmedAt: new Date().toISOString(),
  };
  assert.throws(
    () => validateStructuredProfile(unsupportedSource),
    /type is invalid/,
  );
});

test("profile validator rejects malformed compensation preferences", () => {
  const profile = emptyStructuredProfile();
  profile.preferences.minimumCompensation = {
    amount: 90000,
    currency: "usd",
    basis: "annual",
  };
  assert.throws(
    () => validateStructuredProfile(profile),
    /three-letter uppercase/,
  );
});

test("profile validator requires explicit booleans for work authorization answers", () => {
  const profile = emptyStructuredProfile();
  profile.workAuthorizationAnswers.push({
    country: "Example Country",
    authorized: "yes",
    requiresSponsorship: true,
  });
  assert.throws(() => validateStructuredProfile(profile), /booleans/);
});

test("completeness check reports missing profile sections without claiming ATS certainty", () => {
  const result = checkResumeCompleteness(emptyStructuredProfile());
  assert.equal(result.percent, 0);
  assert.equal(result.checks.length, 8);
  assert.ok(result.formatChecks.every((item) => item.pass));
  assert.ok(
    result.checks.some((item) => item.id === "authorization" && !item.pass),
  );
});

test("cover letter draft is short, editable text grounded in selected profile bullets", () => {
  const profile = emptyStructuredProfile();
  profile.identity.fullName = "Fixture Candidate";
  profile.projects.push({
    id: "project-1",
    name: "Fixture API project",
    oneLiner: "Test data only",
    tags: ["backend"],
    bullets: [
      { id: "api-fact", text: "Built a fixture API.", tags: ["backend"] },
      {
        id: "ml-fact",
        text: "Trained a fixture model.",
        tags: ["machine-learning"],
      },
    ],
  });
  const result = generateCoverLetter({
    profile,
    job: { title: "Graduate Engineer", company: "Example Co" },
    variant: "sde",
    jobKeywords: ["backend"],
  });
  assert.ok(result.wordCount <= 180);
  assert.deepEqual(result.factIds, ["api-fact"]);
  assert.match(result.text, /Built a fixture API/);
  assert.doesNotMatch(result.text, /Trained a fixture model/);
});

test("editing a resume-derived field records the user as its new source", () => {
  const profile = {
    fullname: "Candidate",
    factProvenance: {
      fullname: {
        sourceType: "resume",
        confirmedAt: "2026-01-01T00:00:00.000Z",
      },
    },
  };
  const updated = markProfileFieldEdited(
    profile,
    "fullname",
    "Updated Candidate",
    "2026-02-01T00:00:00.000Z",
  );
  assert.equal(updated.factProvenance.fullname.sourceType, "user");
  assert.equal(
    updated.factProvenance.fullname.confirmedAt,
    "2026-02-01T00:00:00.000Z",
  );
  assert.equal(profile.factProvenance.fullname.sourceType, "resume");
});
