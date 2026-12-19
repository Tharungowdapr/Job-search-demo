// Profile optimizer: points out missing profile text, links, weak project
// bullets and keywords that your saved jobs ask for. Suggestions only.
import { SKILL_BANK } from "./prepare.mjs";

function skillName(skill) {
  if (typeof skill === "string") return skill.trim();
  return String(skill?.name || "").trim();
}

function projectBullets(project) {
  return (project.bullets || [])
    .map((bullet) => (typeof bullet === "string" ? bullet : bullet?.text || ""))
    .map((text) => String(text).trim())
    .filter(Boolean);
}

function experienceBullets(item) {
  return (item.bullets || [])
    .map((bullet) => (typeof bullet === "string" ? bullet : bullet?.text || ""))
    .map((text) => String(text).trim())
    .filter(Boolean);
}

function hasNumber(text) {
  return /\d/.test(String(text || ""));
}

function profileText(profile) {
  const projects = profile.projects || [];
  const experience = profile.experience || [];
  return [
    profile.summary,
    profile.identity?.fullName,
    profile.links?.linkedin,
    profile.links?.github,
    profile.links?.portfolio,
    profile.links?.website,
    ...(profile.skills || []).map(skillName),
    ...(profile.education || []).flatMap((item) => [
      item.degree,
      item.institution,
      item.university,
    ]),
    ...projects.flatMap((project) => [
      project.name,
      project.oneLiner,
      project.summary,
      ...(project.stack || []),
      ...(project.links || []),
      ...projectBullets(project),
    ]),
    ...experience.flatMap((item) => [
      item.title,
      item.organization,
      item.summary,
      ...(item.stack || []),
      ...experienceBullets(item),
    ]),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

export function optimizeProfile(data = {}) {
  const profile = data.structuredProfile || {};
  const identity = profile.identity || {};
  const links = profile.links || {};
  const skills = profile.skills || [];
  const projects = profile.projects || [];
  const experience = profile.experience || [];
  const issues = [];
  const add = (area, severity, message) => {
    issues.push({ id: `${area}-${issues.length + 1}`, area, severity, message });
  };

  if (!String(identity.fullName || "").trim())
    add("basics", "high", "Add your full name in Basics.");
  if (
    !String(identity.email || "").trim() ||
    !String(identity.phone || "").trim()
  )
    add("basics", "medium", "Add both an email and a phone number in Basics.");

  const summary = String(profile.summary || "").trim();
  if (!summary) add("summary", "high", "Add a short summary in Basics (one or two lines).");
  else if (summary.length < 40)
    add("summary", "medium", "Make your summary a little longer: say your target role and top skills.");

  const hasAnyLink = Boolean(
    String(links.linkedin || "").trim() ||
      String(links.github || "").trim() ||
      String(links.portfolio || "").trim() ||
      String(links.website || "").trim() ||
      projects.some((project) => (project.links || []).some(Boolean)) ||
      experience.some((item) => (item.links || []).some(Boolean)),
  );
  if (!hasAnyLink)
    add("links", "high", "Add at least one link (LinkedIn or GitHub) so recruiters can verify your work.");
  else {
    if (!String(links.linkedin || "").trim())
      add("links", "low", "Add your LinkedIn profile link.");
    if (!String(links.github || "").trim() && projects.length)
      add("links", "medium", "Add your GitHub link so projects are easy to check.");
  }

  const proofText = profileText({ ...profile, skills: [] });
  const evidence = `${proofText} ${skills.map(skillName).join(" ").toLowerCase()}`;
  const unevidencedSkills = skills
    .map(skillName)
    .filter(Boolean)
    .filter((name) => !proofText.includes(name.toLowerCase()));

  if (!skills.length)
    add("skills", "high", "Add your skills in the Skills section.");
  if (unevidencedSkills.length)
    add(
      "skills",
      "medium",
      `These skills are listed but not shown in any project or experience: ${unevidencedSkills.join(", ")}.`,
    );

  for (const project of projects) {
    const name = project.name || project.title || "Untitled project";
    const bullets = projectBullets(project);
    if (!bullets.length)
      add("projects", "high", `Project "${name}" has no bullet points. Add two or three lines on what you built.`);
    else if (!bullets.some(hasNumber))
      add("projects", "medium", `Project "${name}" has no numbers. Add a result (users, %, latency, test count).`);
    if (!(project.links || []).filter(Boolean).length)
      add("projects", "low", `Project "${name}" has no link. Add a GitHub or demo link.`);
    if (!(project.stack || []).length)
      add("projects", "low", `Project "${name}" has no tech stack. Add the tools you used.`);
  }

  if (!projects.length && !experience.length)
    add("projects", "high", "Add at least one project or experience entry with proof of your work.");

  for (const item of experience) {
    const name = item.title || item.organization || "Untitled role";
    const bullets = experienceBullets(item);
    if (!bullets.length)
      add("experience", "medium", `Experience "${name}" has no bullet points.`);
    else if (!bullets.some(hasNumber))
      add("experience", "low", `Experience "${name}" has no numbers. Add one measurable result.`);
  }

  // Keyword coverage against the saved job descriptions.
  const jobs = (data.jobs || []).filter((job) => !job.demo);
  const demanded = [];
  for (const skill of SKILL_BANK) {
    const name = String(skill.name || "").toLowerCase();
    if (!name) continue;
    const pattern = new RegExp(`(^|[^a-z0-9+#.])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9+#]|$)`, "i");
    let count = 0;
    for (const job of jobs) {
      if (pattern.test(`${job.title || ""} ${job.description || ""}`.toLowerCase()))
        count += 1;
    }
    if (count > 0) demanded.push({ name: skill.name, count });
  }
  demanded.sort((a, b) => b.count - a.count);
  const keywords = demanded.slice(0, 8);
  const coveredKeywords = keywords.filter((item) => evidence.includes(item.name.toLowerCase()));
  const missingKeywords = keywords
    .filter((item) => !evidence.includes(item.name.toLowerCase()))
    .map((item) => ({ name: item.name, jobs: item.count }));
  const keywordCoverage = {
    total: keywords.length,
    covered: coveredKeywords.length,
    percent: keywords.length
      ? Math.round((coveredKeywords.length / keywords.length) * 100)
      : 100,
  };
  if (missingKeywords.length)
    add(
      "keywords",
      "medium",
      `Jobs ask for these words that your profile does not show yet: ${missingKeywords.map((item) => item.name).join(", ")}.`,
    );

  const penalty = issues.reduce((sum, issue) => {
    if (issue.severity === "high") return sum + 12;
    if (issue.severity === "medium") return sum + 6;
    return sum + 2;
  }, 0);
  const score = Math.max(0, 100 - penalty);

  return {
    score,
    issues,
    unevidencedSkills,
    missingKeywords,
    keywordCoverage,
    jobCount: jobs.length,
    checkedAt: new Date().toISOString(),
  };
}
