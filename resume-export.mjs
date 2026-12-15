import { Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import mammoth from "mammoth";
import { PDFDocument } from "pdfkit";
import { selectResumeBullets, validateStructuredProfile } from "./profile.mjs";

const SECTION_TITLES = {
  experience: "Experience",
  projects: "Projects",
  skills: "Skills",
  education: "Education",
  achievements: "Achievements",
};

export function assertResumeTextGrounded(text, profile) {
  const sourceText = [
    "Candidate Stack Verified metrics Links",
    ...Object.values(SECTION_TITLES),
    ...Object.values(profile.identity),
    ...Object.values(profile.links),
    ...profile.education.flatMap((item) => Object.values(item)),
    ...profile.skills.flatMap((item) => [item.name, item.group]),
    ...profile.achievements.flatMap((item) => [item.name, item.evidence]),
    ...profile.projects.flatMap((item) => [
      item.name,
      item.oneLiner,
      ...(item.stack || []),
      ...(item.links || []),
      ...(item.metrics || []),
      ...item.bullets.map((bullet) => bullet.text),
    ]),
    ...profile.experience.flatMap((item) => [
      item.name,
      item.organization,
      item.title,
      item.oneLiner,
      ...item.bullets.map((bullet) => bullet.text),
    ]),
  ]
    .filter((value) => typeof value === "string" && value.trim())
    .join(" ");
  const tokenize = (value) =>
    value.toLocaleLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}.'’+/-]*/gu) || [];
  const allowed = new Set(tokenize(sourceText));
  const unsupported = tokenize(text).find((token) => !allowed.has(token));
  if (unsupported)
    throw new Error(
      "Generated resume contains text not present in the validated profile.",
    );
}

export function buildResumeCacheKey({
  profileRevision,
  jobId,
  jobUpdatedAt = "",
  variant,
  jobKeywords = [],
  profile,
}) {
  const cacheInput = JSON.stringify({
    profileRevision,
    jobId: jobId || "manual",
    jobUpdatedAt,
    variant,
    jobKeywords,
    profile,
  });
  return createHash("sha256").update(cacheInput).digest("hex");
}

/** Generate a single-column, text-first DOCX using only validated profile facts. */
export async function generateResumeDocx({
  profile,
  variant,
  jobKeywords = [],
}) {
  validateStructuredProfile(profile);
  const selected = selectResumeBullets(profile, variant, jobKeywords);
  const children = [];
  const fullName = profile.identity.fullName.trim() || "Candidate";
  children.push(new Paragraph({ text: fullName, heading: HeadingLevel.TITLE }));
  const contact = [
    profile.identity.email,
    profile.identity.phone,
    profile.identity.city,
    profile.identity.country,
    profile.links.linkedin,
    profile.links.github,
    profile.links.portfolio,
  ].filter(Boolean);
  if (contact.length)
    children.push(new Paragraph({ text: contact.join(" · ") }));

  for (const section of [
    "experience",
    "projects",
    "skills",
    "education",
    "achievements",
  ]) {
    const entries = selected.filter((item) => item.section === section);
    if (!entries.length) continue;
    children.push(
      new Paragraph({
        text: SECTION_TITLES[section],
        heading: HeadingLevel.HEADING_1,
      }),
    );
    if (section === "skills") {
      const groups = Map.groupBy(
        profile.skills,
        (skill) => skill.group || "Skills",
      );
      for (const [group, skills] of groups) {
        children.push(
          new Paragraph({
            children: [
              new TextRun({ text: `${group}: `, bold: true }),
              new TextRun(skills.map((skill) => skill.name).join(", ")),
            ],
          }),
        );
      }
      continue;
    }
    if (section === "education") {
      for (const education of profile.education) {
        const line = [
          education.degree,
          education.institution,
          education.university,
          education.graduationYear,
          education.score,
        ].filter(Boolean);
        if (line.length)
          children.push(new Paragraph({ text: line.join(" · ") }));
      }
      continue;
    }
    if (section === "achievements") {
      for (const achievement of profile.achievements) {
        children.push(
          new Paragraph({
            text: `${achievement.name}: ${achievement.evidence}`,
            bullet: { level: 0 },
          }),
        );
      }
      continue;
    }
    for (const selection of entries) {
      const item = profile[section].find(
        (candidate) => candidate.id === selection.entryId,
      );
      if (!item) continue;
      children.push(
        new Paragraph({
          text: item.name || item.organization,
          heading: HeadingLevel.HEADING_2,
        }),
      );
      const summary = item.oneLiner || item.title;
      if (summary) children.push(new Paragraph({ text: summary }));
      if (item.stack?.length)
        children.push(
          new Paragraph({ text: `Stack: ${item.stack.join(", ")}` }),
        );
      if (item.metrics?.length)
        children.push(
          new Paragraph({
            text: `Verified metrics: ${item.metrics.join(" · ")}`,
          }),
        );
      if (item.links?.length)
        children.push(
          new Paragraph({ text: `Links: ${item.links.join(" · ")}` }),
        );
      const chosen = item.bullets.filter((bullet) =>
        selection.bulletIds.includes(bullet.id),
      );
      for (const bullet of chosen) {
        children.push(
          new Paragraph({ text: bullet.text, bullet: { level: 0 } }),
        );
      }
    }
  }

  const document = new Document({
    creator: "Northstar",
    title: `${fullName} resume`,
    sections: [
      {
        properties: {
          page: {
            margin: { top: 720, right: 840, bottom: 720, left: 840 },
          },
        },
        children,
      },
    ],
  });
  const buffer = await Packer.toBuffer(document);
  const extracted = await mammoth.extractRawText({ buffer });
  assertResumeTextGrounded(extracted.value, profile);
  return buffer;
}

/** Generate and validate a selectable-text, single-column PDF resume locally. */
export async function generateResumePdf({
  profile,
  variant,
  jobKeywords = [],
}) {
  validateStructuredProfile(profile);
  const selected = selectResumeBullets(profile, variant, jobKeywords);
  const document = new PDFDocument({
    size: "LETTER",
    margins: { top: 52, right: 56, bottom: 52, left: 56 },
    info: {
      Title: `${profile.identity.fullName || "Candidate"} resume`,
      Creator: "Northstar",
    },
  });
  const chunks = [];
  const bufferPromise = new Promise((resolve, reject) => {
    document.on("data", (chunk) => chunks.push(chunk));
    document.on("end", () => resolve(Buffer.concat(chunks)));
    document.on("error", reject);
  });

  document
    .font("Helvetica-Bold")
    .fontSize(20)
    .text(profile.identity.fullName.trim() || "Candidate");
  const contact = [
    profile.identity.email,
    profile.identity.phone,
    profile.identity.city,
    profile.identity.country,
    profile.links.linkedin,
    profile.links.github,
    profile.links.portfolio,
  ].filter(Boolean);
  if (contact.length)
    document
      .moveDown(0.25)
      .font("Helvetica")
      .fontSize(9)
      .text(contact.join(" · "));

  for (const section of [
    "experience",
    "projects",
    "skills",
    "education",
    "achievements",
  ]) {
    const entries = selected.filter((item) => item.section === section);
    if (!entries.length) continue;
    document
      .moveDown(0.7)
      .font("Helvetica-Bold")
      .fontSize(12)
      .text(SECTION_TITLES[section].toUpperCase());
    document.moveDown(0.25);
    if (section === "skills") {
      const groups = Map.groupBy(
        profile.skills,
        (skill) => skill.group || "Skills",
      );
      for (const [group, skills] of groups)
        document
          .font("Helvetica")
          .fontSize(9)
          .text(`${group}: ${skills.map((skill) => skill.name).join(", ")}`, {
            paragraphGap: 3,
          });
      continue;
    }
    if (section === "education") {
      for (const item of profile.education) {
        const line = [
          item.degree,
          item.institution,
          item.university,
          item.graduationYear,
          item.score,
        ]
          .filter(Boolean)
          .join(" · ");
        if (line)
          document
            .font("Helvetica")
            .fontSize(9)
            .text(line, { paragraphGap: 3 });
      }
      continue;
    }
    if (section === "achievements") {
      for (const item of profile.achievements)
        document
          .font("Helvetica")
          .fontSize(9)
          .text(`• ${item.name}: ${item.evidence}`, {
            indent: 10,
            paragraphGap: 3,
          });
      continue;
    }
    for (const selection of entries) {
      const item = profile[section].find(
        (candidate) => candidate.id === selection.entryId,
      );
      if (!item) continue;
      document
        .font("Helvetica-Bold")
        .fontSize(10)
        .text(item.name || item.organization);
      const summary = item.oneLiner || item.title;
      if (summary) document.font("Helvetica").fontSize(9).text(summary);
      if (item.stack?.length)
        document
          .font("Helvetica")
          .fontSize(8)
          .text(`Stack: ${item.stack.join(", ")}`);
      if (item.metrics?.length)
        document
          .font("Helvetica")
          .fontSize(8)
          .text(`Verified metrics: ${item.metrics.join(" · ")}`);
      if (item.links?.length)
        document
          .font("Helvetica")
          .fontSize(8)
          .text(`Links: ${item.links.join(" · ")}`);
      for (const bullet of item.bullets.filter((candidate) =>
        selection.bulletIds.includes(candidate.id),
      ))
        document
          .font("Helvetica")
          .fontSize(9)
          .text(`• ${bullet.text}`, { indent: 10, paragraphGap: 2 });
      document.moveDown(0.3);
    }
  }
  document.end();
  const buffer = await bufferPromise;

  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdfTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    standardFontDataUrl: fileURLToPath(
      new URL("./node_modules/pdfjs-dist/standard_fonts/", import.meta.url),
    ).replaceAll("\\", "/"),
    useSystemFonts: true,
    isEvalSupported: false,
  });
  const parsed = await pdfTask.promise;
  const pages = [];
  try {
    for (let pageNumber = 1; pageNumber <= parsed.numPages; pageNumber += 1) {
      const page = await parsed.getPage(pageNumber);
      const content = await page.getTextContent();
      pages.push(content.items.map((item) => item.str || "").join(" "));
      page.cleanup();
    }
  } finally {
    await pdfTask.destroy();
  }
  assertResumeTextGrounded(pages.join("\n"), profile);
  return buffer;
}
