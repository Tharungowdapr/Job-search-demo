const numeric = (value, fallback) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : fallback;
const flag = (value, fallback) =>
  typeof value === "boolean" ? value : fallback;

// Role-family IDs from the profile map to the role names employers use.
export const ROLE_FAMILY_TERMS = Object.freeze({
  "sde-backend": [
    "backend engineer",
    "back end engineer",
    "software engineer",
    "software development engineer",
    "software developer",
    "backend developer",
    "api engineer",
    "platform engineer",
    "server engineer",
  ],
  "sde-fullstack": [
    "full stack",
    "fullstack",
    "full-stack",
    "software engineer",
    "software developer",
    "web developer",
    "frontend engineer",
    "front end engineer",
    "backend engineer",
  ],
  "ml-engineer": [
    "machine learning engineer",
    "ml engineer",
    "ai engineer",
    "ai ml engineer",
    "aiml engineer",
    "applied scientist",
    "data scientist",
    "generative ai engineer",
    "genai engineer",
    "llm engineer",
    "computer vision engineer",
  ],
  "data-analytics": [
    "data analyst",
    "data engineer",
    "analytics engineer",
    "business intelligence",
    "bi analyst",
    "data scientist",
  ],
  "ai-research": [
    "research engineer",
    "research scientist",
    "ai research",
    "machine learning researcher",
    "research intern",
  ],
  intern: ["intern", "internship", "trainee", "graduate"],
});

function familyTerms(value) {
  const raw = String(value || "")
    .toLowerCase()
    .trim();
  if (!raw) return [];
  if (ROLE_FAMILY_TERMS[raw]) return ROLE_FAMILY_TERMS[raw];
  // Legacy values sometimes look like "sde-backend" or "SDE / Backend".
  if (/sde|software/.test(raw) && /back/.test(raw))
    return ROLE_FAMILY_TERMS["sde-backend"];
  if (/sde|software/.test(raw) && /full/.test(raw))
    return ROLE_FAMILY_TERMS["sde-fullstack"];
  if (/\bml\b|machine learning|ai engineer|aiml/.test(raw))
    return ROLE_FAMILY_TERMS["ml-engineer"];
  if (/data/.test(raw)) return ROLE_FAMILY_TERMS["data-analytics"];
  if (/research/.test(raw)) return ROLE_FAMILY_TERMS["ai-research"];
  if (/intern/.test(raw)) return ROLE_FAMILY_TERMS.intern;
  return [raw];
}

export function resolveTargetRoles(settings = {}, profile = {}) {
  const configured = [];
  const pushList = (value) => {
    if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === "string" && item.trim())
          configured.push(...familyTerms(item));
      }
    } else if (typeof value === "string" && value.trim()) {
      for (const part of value.split(/[,;\n]+/))
        configured.push(...familyTerms(part));
    }
  };
  pushList(settings.targetRoles);
  pushList(settings.roles);
  pushList(profile?.roles);
  pushList(profile?.targetRoles);
  pushList(profile?.preferences?.roleFamilies);
  return [
    ...new Set(configured.map((term) => term.toLowerCase().trim())),
  ].filter(Boolean);
}

export function buildEligibilityConfig(settings = {}, profile = {}) {
  const roles = resolveTargetRoles(settings, profile);
  const prefs = profile?.preferences || {};
  const maxYears = numeric(
    settings.maxYearsExperience ?? prefs.maxYearsExperience,
    null,
  );
  const minComp = prefs.minimumCompensation || null;
  let minimumIndiaTotalCompensationINR =
    numeric(settings.indiaTotal, 20) * 100_000;
  let minimumIndiaBaseCompensationINR =
    numeric(settings.indiaBase, 15) * 100_000;
  let minimumOverseasAnnualUSD = numeric(settings.usd, 90_000);
  let minimumOverseasAnnualEUR = numeric(settings.eur, 90_000);
  const hasSettingsComp =
    settings.indiaTotal !== undefined ||
    settings.indiaBase !== undefined ||
    settings.usd !== undefined ||
    settings.eur !== undefined;
  if (!hasSettingsComp && minComp && typeof minComp.amount === "number") {
    const amount = minComp.amount * (minComp.basis === "monthly" ? 12 : 1);
    const currency = String(minComp.currency || "INR").toUpperCase();
    if (currency === "INR") minimumIndiaTotalCompensationINR = amount;
    if (currency === "INR") minimumIndiaBaseCompensationINR = amount;
    if (currency === "USD") minimumOverseasAnnualUSD = amount;
    if (currency === "EUR") minimumOverseasAnnualEUR = amount;
  }
  const config = {
    entryLevelOnly: flag(settings.entryLevelOnly, true),
    indiaAuthorized: flag(settings.indiaAuthorized, true),
    openToOverseasRelocation:
      settings.relocation !== false && prefs.relocation !== false,
    requiresVisaSponsorshipForRelocation: true,
    remoteFromIndiaAllowed: settings.remoteIndia !== false,
    maxYearsExperience: maxYears,
    preferredLocations: Array.isArray(prefs.locations)
      ? prefs.locations
      : String(settings.targetLocations || "")
          .split(/[,;\n]+/)
          .map((item) => item.trim())
          .filter(Boolean),
    minimumIndiaTotalCompensationINR,
    minimumIndiaBaseCompensationINR,
    preferredIndiaBaseCompensationINR:
      numeric(settings.indiaBaseTarget, 18) * 100_000,
    minimumOverseasAnnualUSD,
    minimumOverseasAnnualEUR,
  };
  if (roles.length) config.roles = roles;
  return config;
}
