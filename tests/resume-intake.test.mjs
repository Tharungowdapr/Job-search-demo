import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Document, Packer, Paragraph } from "docx";
import { PDFDocument } from "pdfkit";
import { extractResumeFacts } from "../resume-parser.mjs";
import {
  applySelectedExtraction,
  buildReviewGroups,
  extractResumeIntake,
  mapResumeError,
  readResumeText,
  ResumeIntakeError,
} from "../resume-intake.mjs";
import { emptyStructuredProfile } from "../profile.mjs";

const FIXTURE_PDF = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "fixtures",
  "resume-minimal.pdf",
);

function pdfBytes(lines, options = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "LETTER",
      margins: { top: 52, right: 56, bottom: 52, left: 56 },
      ...options,
    });
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.font("Helvetica").fontSize(11);
    for (const chunk of Array.isArray(lines) ? lines : [lines]) {
      if (chunk === "\f") doc.addPage();
      else doc.text(chunk);
    }
    doc.end();
  });
}

test("resume upload parses the minimal PDF fixture (pdf.destroy regression)", async () => {
  const bytes = await fs.readFile(FIXTURE_PDF);
  const facts = await extractResumeFacts({
    bytes,
    mediaType: "application/pdf",
  });
  const byKey = Object.fromEntries(
    facts.facts.map((fact) => [fact.key, fact.value]),
  );
  assert.equal(byKey.fullname, "Jane Example");
  assert.equal(byKey.email, "jane@example.com");
  assert.match(byKey.skills, /Python/);
});

test("text and multi-page PDFs extract all pages through the intake pipeline", async () => {
  const single = await pdfBytes([
    "Jane Example",
    "jane@example.com",
    "Skills: Python, SQL",
  ]);
  const one = await readResumeText({
    bytes: single,
    mediaType: "application/pdf",
  });
  assert.match(one.text, /Jane Example/);
  assert.match(one.text, /jane@example\.com/);

  const multi = await pdfBytes([
    "Jane Example - page one",
    "jane@example.com",
    "\f",
    "Projects - page two - Vehicle Re-ID",
  ]);
  const both = await extractResumeIntake({
    bytes: multi,
    mediaType: "application/pdf",
    filename: "jane.pdf",
  });
  assert.match(both.text, /page one/);
  assert.match(both.text, /Vehicle Re-ID/);
  assert.equal(both.source, "regex");
  assert.ok(both.extraction.email?.value === "jane@example.com");
});

test("DOCX resumes extract through the same pipeline", async () => {
  const bytes = await Packer.toBuffer(
    new Document({
      sections: [
        {
          children: [
            "Jane Example",
            "jane@example.com",
            "Skills: Python, SQL",
          ].map((text) => new Paragraph({ text })),
        },
      ],
    }),
  );
  const intake = await extractResumeIntake({
    bytes,
    mediaType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    filename: "jane.docx",
  });
  assert.match(intake.text, /Jane Example/);
  assert.equal(intake.source, "regex");
});

test("scanned/image-only PDF uses the OCR path", async () => {
  const bytes = await pdfBytes([]);
  const ocrCalls = [];
  const read = await readResumeText({
    bytes,
    mediaType: "application/pdf",
    ocr: async ({ bytes: png }) => {
      ocrCalls.push(png.length);
      return "Jane Example\njane@example.com\nSkills: Python, SQL";
    },
  });
  assert.equal(ocrCalls.length, 1);
  assert.equal(read.ocrUsed, true);
  assert.match(read.text, /Jane Example/);
});

test("corrupt PDF, oversized file and password-protected PDF show plain-language errors", async () => {
  const corrupt = Buffer.from("%PDF-1.4 this is not really a pdf");
  await assert.rejects(
    readResumeText({ bytes: corrupt, mediaType: "application/pdf" }),
    (error) =>
      error instanceof ResumeIntakeError &&
      error.code === "pdf_corrupt" &&
      error.canPaste === true &&
      /paste your resume text/i.test(error.message),
  );

  const huge = Buffer.alloc(10 * 1024 * 1024 + 10, 0x20);
  await assert.rejects(
    readResumeText({ bytes: huge, mediaType: "application/pdf" }),
    (error) =>
      error instanceof ResumeIntakeError &&
      error.code === "file_too_large" &&
      error.status === 413 &&
      /10 MB/.test(error.message),
  );

  const locked = await pdfBytes(["Jane Example\njane@example.com"], {
    userPassword: "secret",
    ownerPassword: "owner-secret",
    pdfVersion: "1.7ext3",
  });
  await assert.rejects(
    readResumeText({ bytes: locked, mediaType: "application/pdf" }),
    (error) =>
      error instanceof ResumeIntakeError &&
      error.code === "pdf_password" &&
      /unlock it first/i.test(error.message),
  );

  const mapped = mapResumeError(new Error("Unsupported resume file type"));
  assert.equal(mapped.code, "unsupported_type");
});

test("review items are grouped, high-confidence pre-ticked, low-confidence flagged and conflicts side by side", async () => {
  const sourceText =
    "Jane Example\njane@example.com\nSkills: Python, SQL\nInvented line";
  const extraction = {
    fullName: {
      value: "Jane Example",
      quote: "Jane Example",
      confidence: 0.95,
      supported: true,
    },
    email: {
      value: "jane@example.com",
      quote: "jane@example.com",
      confidence: 0.95,
      supported: true,
    },
    phone: {
      value: "+91 00000 00000",
      quote: "missing quote",
      confidence: 0.9,
      supported: false,
    },
    workAuthorization: null,
    summary: null,
    linkedin: null,
    github: null,
    skills: [
      {
        name: "Python",
        group: "Languages",
        value: "Python",
        quote: "Skills: Python, SQL",
        confidence: 0.9,
        supported: true,
      },
      {
        name: "Rust",
        group: "Languages",
        value: "Rust",
        quote: "Rust experience",
        confidence: 0.8,
        supported: false,
      },
    ],
    education: [
      {
        degree: "B.Tech CSE",
        institution: "RVCE",
        graduationYear: "2027",
        score: "",
        value: "B.Tech CSE · RVCE",
        quote: "B.Tech CSE RVCE",
        confidence: 0.85,
        supported: false,
      },
    ],
    projects: [],
    experience: [],
    achievements: [],
    certifications: [],
  };
  const existing = emptyStructuredProfile();
  existing.identity.email = "other@example.com";
  const groups = buildReviewGroups({
    extraction,
    sourceText,
    existingProfile: existing,
  });
  assert.deepEqual(
    groups.map((group) => group.group),
    ["Basics", "Education", "Skills"],
  );
  const basics = Object.fromEntries(
    groups
      .find((group) => group.group === "Basics")
      .items.map((item) => [item.id, item]),
  );
  assert.equal(basics["identity.fullName"].defaultSelected, true);
  assert.equal(basics["identity.email"].defaultSelected, false);
  assert.equal(basics["identity.email"].conflict, "other@example.com");
  assert.equal(basics["identity.email"].existing, "other@example.com");
  assert.equal(basics["identity.phone"].supported, false);
  assert.equal(basics["identity.phone"].defaultSelected, false);
  assert.ok(basics["identity.phone"].confidence <= 0.3);

  const skills = groups.find((group) => group.group === "Skills").items;
  const python = skills.find((item) => item.label === "Python");
  const rust = skills.find((item) => item.label === "Rust");
  assert.equal(python.defaultSelected, true);
  assert.equal(rust.defaultSelected, false);

  // Only selected items are merged; confirmed facts are never overwritten.
  const merged = applySelectedExtraction({
    extraction,
    selectedIds: ["identity.fullName", "identity.email", "skill:0:Python"],
    structuredProfile: existing,
  });
  assert.equal(merged.profile.identity.fullName, "Jane Example");
  assert.equal(merged.profile.identity.email, "other@example.com");
  assert.equal(merged.profile.skills.length, 1);
  assert.equal(merged.profile.education.length, 0);
  assert.ok(merged.conflicts.some((item) => item.field === "Email"));
});
