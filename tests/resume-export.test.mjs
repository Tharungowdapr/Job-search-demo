import test from "node:test";
import assert from "node:assert/strict";
import mammoth from "mammoth";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { fileURLToPath } from "node:url";
import { emptyStructuredProfile } from "../profile.mjs";
import {
  buildResumeCacheKey,
  generateResumeDocx,
  generateResumePdf,
} from "../resume-export.mjs";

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

test("resume cache key changes with profile revision and job", () => {
  const input = {
    profileRevision: 2,
    jobId: "job-a",
    variant: "sde",
    jobKeywords: ["backend"],
    profile: { schemaVersion: 1 },
  };
  const baseline = buildResumeCacheKey(input);
  assert.notEqual(
    buildResumeCacheKey({ ...input, profileRevision: 3 }),
    baseline,
  );
  assert.notEqual(buildResumeCacheKey({ ...input, jobId: "job-b" }), baseline);
});

test("PDF export is selectable text and excludes unrelated bullets", async () => {
  const profile = emptyStructuredProfile();
  profile.identity.fullName = "Fixture Candidate";
  profile.projects.push({
    id: "project-1",
    name: "Fixture CV project",
    oneLiner: "Fixture summary",
    tags: ["computer-vision"],
    stack: ["Python", "OpenCV"],
    metrics: ["Measured fixture metric: 3 cameras"],
    links: [],
    bullets: [
      {
        id: "cv-fact",
        text: "Matched vehicles across camera views.",
        tags: ["computer-vision"],
      },
      {
        id: "other-fact",
        text: "Excluded unrelated fact.",
        tags: ["backend"],
      },
    ],
  });

  const bytes = await generateResumePdf({
    profile,
    variant: "ml",
    jobKeywords: ["computer-vision"],
  });
  const pdfTask = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    standardFontDataUrl: fileURLToPath(
      new URL("../node_modules/pdfjs-dist/standard_fonts/", import.meta.url),
    ).replaceAll("\\", "/"),
  });
  const parsed = await pdfTask.promise;
  const page = await parsed.getPage(1);
  const text = (await page.getTextContent()).items
    .map((item) => item.str)
    .join(" ");
  assert.match(text, /Fixture Candidate/);
  assert.match(text, /Matched vehicles across camera views/);
  assert.match(text, /Python/);
  assert.doesNotMatch(text, /Excluded unrelated fact/);
  await pdfTask.destroy();
});
