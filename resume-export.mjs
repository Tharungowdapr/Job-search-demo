import { Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import { selectResumeBullets, validateStructuredProfile } from "./profile.mjs";

const SECTION_TITLES = {
  experience: "Experience",
  projects: "Projects",
  skills: "Skills",
  education: "Education",
  achievements: "Achievements",
};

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
  return Packer.toBuffer(document);
}
