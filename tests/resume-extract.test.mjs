import test from "node:test";
import assert from "node:assert/strict";
import { Document, Packer, Paragraph } from "docx";
import {
  detectMissingFacts,
  extractResumeText,
  extractStructuredWithLlm,
  mergeExtraction,
} from "../resume-extract.mjs";
import { emptyStructuredProfile } from "../profile.mjs";

const RESUME_TEXT = [
  "Jane Example",
  "jane@example.com",
  "+91 98765 43210",
  "Experience",
  "Backend Intern at Acme Corp",
  "Built REST APIs in FastAPI serving 10k requests per minute",
  "Education",
  "B.Tech Computer Science, Example Institute, 2026",
  "Skills",
  "Python, FastAPI, SQL",
].join("\n");

function mockModel(extraction) {
  const calls = [];
  const fn = async ({ prompt }) => {
    calls.push(prompt);
    return typeof extraction === "function"
      ? extraction(calls.length)
      : JSON.stringify(extraction);
  };
  fn.calls = calls;
  return fn;
}

const extractionPayload = {
  fields: {
    fullName: {
      value: "Jane Example",
      quote: "Jane Example",
      confidence: 0.95,
    },
    email: {
      value: "jane@example.com",
      quote: "jane@example.com",
      confidence: 0.98,
    },
    phone: {
      value: "+91 98765 43210",
      quote: "+91 98765 43210",
      confidence: 0.9,
    },
    linkedin: {
      value: "https://linkedin.com/in/invented",
      quote: "https://linkedin.com/in/invented",
      confidence: 0.9,
    },
    skills: [
      {
        name: "Python",
        group: "Languages",
        quote: "Python, FastAPI, SQL",
        confidence: 0.9,
      },
      {
        name: "FastAPI",
        group: "Frameworks",
        quote: "Python, FastAPI, SQL",
        confidence: 0.9,
      },
      {
        name: "SQL",
        group: "Databases",
        quote: "Python, FastAPI, SQL",
        confidence: 0.85,
      },
    ],
    education: [
      {
        degree: "B.Tech Computer Science",
        institution: "Example Institute",
        university: "Example Institute",
        graduationYear: "2026",
        score: "",
        quote: "B.Tech Computer Science, Example Institute, 2026",
        confidence: 0.9,
      },
    ],
    projects: [
      {
        name: "API Service",
        summary: "Built REST APIs in FastAPI serving 10k requests per minute",
        stack: ["FastAPI"],
        quote: "Built REST APIs in FastAPI serving 10k requests per minute",
        bullets: [
          {
            text: "Built REST APIs in FastAPI serving 10k requests per minute",
            quote: "Built REST APIs in FastAPI serving 10k requests per minute",
          },
        ],
        confidence: 0.85,
      },
    ],
    experience: [
      {
        organization: "Acme Corp",
        title: "Backend Intern",
        summary: "Backend Intern at Acme Corp",
        quote: "Backend Intern at Acme Corp",
        bullets: [
          {
            text: "Built REST APIs in FastAPI serving 10k requests per minute",
            quote: "Built REST APIs in FastAPI serving 10k requests per minute",
          },
        ],
        confidence: 0.9,
      },
    ],
    achievements: [],
    certifications: [],
  },
};

test("LLM extraction keeps source quotes + confidence and discards unsupported quotes", async () => {
  const model = mockModel(extractionPayload);
  const extraction = await extractStructuredWithLlm({
    text: RESUME_TEXT,
    callModel: model,
  });
  assert.equal(extraction.fullName.value, "Jane Example");
  assert.equal(extraction.fullName.supported, true);
  assert.equal(
    extraction.linkedin.supported,
    false,
    "invented quote is rejected",
  );
  assert.ok(extraction.skills.every((skill) => skill.quote.includes("Python")));

  const merged = mergeExtraction({
    structuredProfile: emptyStructuredProfile(),
    extraction,
  });
  const profile = merged.profile;
  assert.equal(profile.identity.fullName, "Jane Example");
  assert.equal(profile.identity.email, "jane@example.com");
  assert.equal(profile.links.linkedin, "", "unsupported field is not merged");
  assert.equal(profile.skills.length, 3);
  assert.equal(profile.education.length, 1);
  assert.equal(profile.experience.length, 1);
  assert.equal(profile.projects.length, 1);
  assert.equal(profile.factSources["identity.fullName"].type, "resume");
  assert.match(
    profile.factSources["identity.fullName"].reference,
    /Jane Example/,
  );
  assert.ok(merged.lowConfidence.some((item) => item.field === "LinkedIn"));
  assert.ok(merged.accepted.length >= 7);
});

test("extraction repairs one malformed JSON response and merge never silently overwrites conflicts", async () => {
  let calls = 0;
  const model = mockModel(() => {
    calls += 1;
    return calls === 1 ? "not json" : JSON.stringify(extractionPayload);
  });
  const extraction = await extractStructuredWithLlm({
    text: RESUME_TEXT,
    callModel: model,
  });
  assert.equal(calls, 2);
  assert.match(model.calls[1], /Repair/);

  const existing = emptyStructuredProfile();
  existing.identity.email = "other@example.com";
  const merged = mergeExtraction({ structuredProfile: existing, extraction });
  assert.equal(merged.profile.identity.email, "other@example.com");
  assert.ok(
    merged.conflicts.some(
      (conflict) =>
        conflict.field === "Email" && conflict.incoming === "jane@example.com",
    ),
  );
  // Re-merging the same extraction does not wipe existing skills.
  const again = mergeExtraction({
    structuredProfile: merged.profile,
    extraction,
  });
  assert.equal(again.profile.skills.length, 3);
  assert.equal(again.profile.projects.length, 1);
});

test("text extraction handles DOCX and uses the OCR fallback for image resumes", async () => {
  const lines = ["Jane Example", "jane@example.com", "Skills", "Python, SQL"];
  const docx = await Packer.toBuffer(
    new Document({
      sections: [{ children: lines.map((text) => new Paragraph({ text })) }],
    }),
  );
  const docxResult = await extractResumeText({
    bytes: docx,
    mediaType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
  assert.match(docxResult.text, /Jane Example/);
  assert.equal(docxResult.ocrUsed, false);

  const ocrCalls = [];
  const imageResult = await extractResumeText({
    bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    mediaType: "image/png",
    ocr: async ({ bytes }) => {
      ocrCalls.push(bytes.length);
      return RESUME_TEXT;
    },
  });
  assert.equal(ocrCalls.length, 1);
  assert.equal(imageResult.ocrUsed, true);
  assert.match(imageResult.text, /Backend Intern/);
});

test("missing important facts are detected once and asked to the owner", () => {
  const missing = detectMissingFacts({
    structuredProfile: emptyStructuredProfile(),
    profile: {},
  });
  assert.deepEqual(
    missing.map((item) => item.key),
    ["workAuthorization", "noticePeriod", "expectedCtc", "relocation"],
  );
  const filled = emptyStructuredProfile();
  filled.identity.workAuthorization = "Authorized in India";
  filled.preferences.noticePeriod = "30 days";
  const remaining = detectMissingFacts({
    structuredProfile: filled,
    profile: { expectedCtc: "18 LPA", relocation: true },
  });
  assert.equal(remaining.length, 0);
});
