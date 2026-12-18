import test from "node:test";
import assert from "node:assert/strict";
import {
  extractStructuredDraft,
  normalizeResumeText,
  quoteSupported,
  splitSections,
} from "../resume-sections.mjs";

test("single-column resume splits projects, experience, achievements and links", () => {
  const text = [
    "Jane Example",
    "jane@example.com",
    "linkedin.com/in/jane",
    "github.com/jane",
    "jane.dev",
    "",
    "Summary",
    "Final-year student.",
    "",
    "Projects",
    "Vehicle Re-ID",
    "Built a model using PyTorch",
    "Tech: PyTorch, OpenCV",
    "https://github.com/jane/vehicle-reid",
    "",
    "Academic Projects",
    "Resume Parser",
    "Parsed resumes into JSON",
    "Built with: Python, regex",
    "",
    "Experience",
    "Backend Intern at Acme Corp | Jun 2025 - Aug 2025",
    "Built REST APIs",
    "",
    "Achievements",
    "Won hackathon",
    "Published paper",
    "",
    "Certifications",
    "AWS Cloud Practitioner - Amazon",
  ].join("\n");
  const d = extractStructuredDraft(text);
  assert.equal(d.projects.length, 2);
  assert.deepEqual(
    d.projects.map((p) => p.name),
    ["Vehicle Re-ID", "Resume Parser"],
  );
  assert.equal(d.experience.length, 1);
  assert.equal(d.achievements.length, 2);
  assert.equal(d.certifications.length, 1);
  assert.equal(d.links.length, 4);
  assert.equal(d.linkedin.value, "https://linkedin.com/in/jane");
  assert.equal(d.github.value, "https://github.com/jane");
  assert.equal(d.portfolio.value, "https://jane.dev");
  assert.ok(
    d.projects[0].links.includes("https://github.com/jane/vehicle-reid"),
  );
});

test("no-heading resume still captures skills and links", () => {
  const text =
    "Jane Example\njane@example.com\nSkills: Python, SQL\nhttps://github.com/jane\njane.dev";
  const d = extractStructuredDraft(text);
  assert.ok(d.skills.some((s) => s.name === "Python"));
  assert.equal(d.github.value, "https://github.com/jane");
});

test("ALL-CAPS headings are detected", () => {
  const sections = splitSections(
    "PROJECTS\nFoo\nBuilt it\nEXPERIENCE\nIntern at Bar\nDid work",
  );
  assert.ok(sections.sections.projects);
  assert.ok(sections.sections.experience);
});

test("normalization de-hyphenates and keeps bullets", () => {
  const out = normalizeResumeText("Foo-\nbar\n• item");
  assert.match(out, /Foobar/);
  assert.match(out, /• item/);
});

test("every extracted item passes quoteSupported", () => {
  const text = [
    "Jane Example",
    "jane@example.com",
    "Projects",
    "Foo",
    "Built it",
    "Experience",
    "Intern at Bar",
    "Did work",
    "Achievements",
    "Won prize",
    "Certifications",
    "Cert - Issuer",
  ].join("\n");
  const d = extractStructuredDraft(text);
  const items = [
    d.fullName,
    d.email,
    ...d.projects,
    ...d.experience,
    ...d.achievements,
    ...d.certifications,
  ].filter(Boolean);
  for (const item of items) {
    assert.equal(quoteSupported(item.quote || item.sourceQuote, text), true);
  }
});

test("india style CGPA and academic projects", () => {
  const text = [
    "Tharun",
    "tharun@example.com",
    "Education",
    "B.E. AIML, RVCE, 2027",
    "CGPA: 8.5",
    "Projects",
    "Vehicle Re-ID",
    "Built model",
    "Tech: PyTorch",
    "Academic Projects",
    "Parser",
    "Parsed text",
  ].join("\n");
  const d = extractStructuredDraft(text);
  assert.equal(d.education[0].score, "8.5");
  assert.equal(d.projects.length, 2);
});
