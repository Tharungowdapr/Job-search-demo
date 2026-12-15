import test from "node:test";
import assert from "node:assert/strict";
import { Document, Packer, Paragraph } from "docx";
import { extractResumeFacts } from "../resume-parser.mjs";

test("resume parser extracts contact, experience, and project facts from DOCX", async () => {
  const lines = [
    "Jane Example",
    "jane@example.com",
    "Experience",
    "Computer Vision Intern",
    "Built a vehicle re-identification model",
    "Projects",
    "Vehicle Re-ID",
    "Used PyTorch and OpenCV",
    "Skills",
    "Python, SQL",
  ];
  const bytes = await Packer.toBuffer(
    new Document({
      sections: [{ children: lines.map((text) => new Paragraph({ text })) }],
    }),
  );

  const result = await extractResumeFacts({
    bytes,
    mediaType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
  const facts = Object.fromEntries(
    result.facts.map((fact) => [fact.key, fact]),
  );

  assert.equal(facts.fullname.value, "Jane Example");
  assert.equal(facts.email.value, "jane@example.com");
  assert.match(facts.experience.value, /vehicle re-identification/i);
  assert.match(facts.projects.value, /Vehicle Re-ID/);
  assert.match(facts.skills.value, /Python/);
});
