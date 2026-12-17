import { rankJobForPrompt } from "./sources.mjs";
import { ROLE_FAMILY_TERMS } from "./eligibility-config.mjs";

function listOf(value) {
  if (Array.isArray(value))
    return value
      .map((item) =>
        typeof item === "string" ? item : item?.name || item?.title || "",
      )
      .map((item) => String(item || "").trim())
      .filter(Boolean);
  return String(value || "")
    .split(/[,;\n]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function scoreProfileRelevance(job, profile = {}, preferences = {}) {
  const structured = profile?.schemaVersion === 1 ? profile : null;
  const prefs = structured?.preferences || profile?.preferences || {};
  // Target roles: legacy text, role-family IDs, or explicit target roles.
  const rawRoles = listOf(
    profile.roles || profile.targetRoles || prefs.roleFamilies || [],
  );
  const roleTargets = [
    ...new Set(
      rawRoles.flatMap((role) => {
        const key = role.toLowerCase().trim();
        return ROLE_FAMILY_TERMS[key] ? ROLE_FAMILY_TERMS[key] : [role];
      }),
    ),
  ];
  const confirmedSkills = [
    ...new Set([...listOf(profile.skills), ...listOf(structured?.skills)]),
  ];
  const roleTerms = roleTargets.flatMap((item) =>
    item.toLowerCase().split(/\s+/),
  );
  const roleText =
    `${job.title || ""} ${job.role || ""} ${job.description || ""}`.toLowerCase();
  const titleText = `${job.title || ""} ${job.role || ""}`.toLowerCase();
  const roleMatches = [
    ...new Set(
      roleTargets
        .filter((role) => {
          const value = role.toLowerCase().trim();
          if (!value) return false;
          if (roleText.includes(value)) return true;
          const words = value.split(/\s+/).filter((word) => word.length > 2);
          return (
            words.length >= 2 && words.every((word) => titleText.includes(word))
          );
        })
        .concat(
          roleTerms.filter(
            (term) => term.length > 3 && titleText.includes(term),
          ),
        ),
    ),
  ].slice(0, 6);
  const skillText =
    `${job.title || ""} ${job.skills || ""} ${job.description || ""}`.toLowerCase();
  const skillMatches = confirmedSkills
    .filter(
      (skill) => skill.length > 2 && skillText.includes(skill.toLowerCase()),
    )
    .slice(0, 8);
  const preferredLocations = listOf(
    prefs.locations || preferences.targetLocations || [],
  );
  const locationText =
    `${job.location || ""} ${job.description || ""}`.toLowerCase();
  const locationMatches = preferredLocations
    .filter(
      (location) =>
        location.length > 2 && locationText.includes(location.toLowerCase()),
    )
    .slice(0, 5);
  const relevance = rankJobForPrompt(job, [
    ...roleTerms,
    ...confirmedSkills.map((skill) => skill.toLowerCase()),
  ]);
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
