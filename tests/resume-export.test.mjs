import test from "node:test";
import assert from "node:assert/strict";
import mammoth from "mammoth";
import { emptyStructuredProfile } from "../profile.mjs";
import { generateResumeDocx } from "../resume-export.mjs";

test("DOCX export contains only selected, user-provided resume facts", async () => {
  const profile = emptyStructuredProfile();
  profile.identity.fullName = "Fixture Candidate";
  profile.projects.push({
    id: "project-1",
    name: "Fixture API project",
    oneLiner: "A fixture project for export testing",
    tags: ["backend"],
    bullets: [
      {
        id: "bullet-api",
        text: "Built a small API for a test fixture.",
        tags: ["backend"],
      },
      {
        id: "bullet-other",
        text: "Unrelated fixture sentence excluded by keyword selection.",
        tags: ["computer-vision"],
      },
    ],
  });

  const bytes = await generateResumeDocx({
    profile,
    variant: "sde",
    jobKeywords: ["backend"],
  });
  const extracted = await mammoth.extractRawText({ buffer: bytes });
  assert.match(extracted.value, /Fixture Candidate/);
  assert.match(extracted.value, /Built a small API for a test fixture/);
  assert.doesNotMatch(extracted.value, /Unrelated fixture sentence/);
  assert.doesNotMatch(extracted.value, /invented metric|increased revenue/i);
});
