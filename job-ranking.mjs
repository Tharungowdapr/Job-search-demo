import { rankJobForPrompt } from "./sources.mjs";

export function scoreProfileRelevance(job, profile = {}, preferences = {}) {
  const roleTargets = String(profile.roles || "")
    .split(/[,;\n]+/)
    .map((item) => item.trim())
    .filter(Boolean);
  const confirmedSkills = String(profile.skills || "")
    .split(/[,;\n]+/)
    .map((item) => item.trim())
    .filter(Boolean);
  const roleTerms = roleTargets.flatMap((item) =>
    item.toLowerCase().split(/\s+/),
  );
  const roleText =
    `${job.title || ""} ${job.role || ""} ${job.description || ""}`.toLowerCase();
  const roleMatches = [
    ...new Set(
      roleTerms.filter((term) => term.length > 2 && roleText.includes(term)),
    ),
  ].slice(0, 6);
  const skillText =
    `${job.title || ""} ${job.skills || ""} ${job.description || ""}`.toLowerCase();
  const skillMatches = confirmedSkills
    .filter(
      (skill) => skill.length > 2 && skillText.includes(skill.toLowerCase()),
    )
    .slice(0, 8);
  const preferredLocations = Array.isArray(preferences.targetLocations)
    ? preferences.targetLocations
    : String(preferences.targetLocations || "")
        .split(/[,;\n]+/)
        .map((item) => item.trim())
        .filter(Boolean);
  const locationText =
    `${job.location || ""} ${job.description || ""}`.toLowerCase();
  const locationMatches = preferredLocations
    .filter(
      (location) =>
        location.length > 2 && locationText.includes(location.toLowerCase()),
    )
    .slice(0, 5);
  const relevance = rankJobForPrompt(job, [...roleTerms, ...confirmedSkills]);
  return {
    score: Math.min(
      100,
      Math.round(
        relevance.score * 0.45 +
          Math.min(40, roleMatches.length * 10) +
          Math.min(30, skillMatches.length * 6) +
          Math.min(15, locationMatches.length * 5),
      ),
    ),
    roleMatches,
    skillMatches,
    locationMatches,
    reasons: [
      ...roleMatches.map((term) => `Target role mentions “${term}”`),
      ...skillMatches.map(
        (skill) => `Confirmed skill “${skill}” appears in posting`,
      ),
      ...locationMatches.map(
        (location) =>
          `Preferred location or arrangement “${location}” appears in posting`,
      ),
    ],
  };
}
