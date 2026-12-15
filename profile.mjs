const PROFICIENCY = new Set([
  "beginner",
  "intermediate",
  "advanced",
  "expert",
  "unspecified",
]);
const SOURCE_TYPES = new Set(["user", "resume", "source_url"]);

export function emptyStructuredProfile() {
  return {
    schemaVersion: 1,
    identity: {
      fullName: "",
      email: "",
      phone: "",
      city: "",
      country: "",
      workAuthorization: "",
    },
    links: { github: "", linkedin: "", portfolio: "" },
    education: [],
    skills: [],
    projects: [],
    experience: [],
    achievements: [],
    preferences: {
      roleFamilies: [],
      locations: [],
      minimumCompensation: null,
      remoteFromIndia: true,
      relocation: true,
      batchYear: "",
      blacklistCompanies: [],
      mustHaveKeywords: [],
      avoidKeywords: [],
    },
    factSources: {},
    updatedAt: new Date().toISOString(),
  };
}

function requireString(value, field, { optional = false, max = 4000 } = {}) {
  if (optional && (value === undefined || value === null)) return;
  if (typeof value !== "string" || value.length > max)
    throw new TypeError(`${field} must be a string up to ${max} characters.`);
}

function requireStringArray(value, field) {
  if (
    !Array.isArray(value) ||
    value.some((item) => typeof item !== "string" || item.length > 300)
  ) {
    throw new TypeError(
      `${field} must be an array of strings (each up to 300 characters).`,
    );
  }
}

function validateBullets(items, field) {
  if (!Array.isArray(items)) throw new TypeError(`${field} must be an array.`);
  const ids = new Set();
  for (const bullet of items) {
    requireString(bullet?.id, `${field}.id`, { max: 100 });
    requireString(bullet?.text, `${field}.text`, { max: 1200 });
    requireStringArray(bullet?.tags, `${field}.tags`);
    if (ids.has(bullet.id))
      throw new TypeError(
        `${field} contains duplicate bullet id '${bullet.id}'.`,
      );
    ids.add(bullet.id);
  }
}

/** Validate the versioned, structured candidate facts before they enter application/resume workflows. */
export function validateStructuredProfile(profile) {
  if (!profile || typeof profile !== "object" || profile.schemaVersion !== 1)
    throw new TypeError("Profile schemaVersion must be 1.");
  for (const section of ["identity", "links", "preferences"]) {
    if (
      !profile[section] ||
      typeof profile[section] !== "object" ||
      Array.isArray(profile[section])
    )
      throw new TypeError(`Profile ${section} is required.`);
  }
  for (const key of [
    "fullName",
    "email",
    "phone",
    "city",
    "country",
    "workAuthorization",
  ])
    requireString(profile.identity[key], `identity.${key}`);
  for (const key of ["github", "linkedin", "portfolio"])
    requireString(profile.links[key], `links.${key}`);
  for (const key of [
    "roleFamilies",
    "locations",
    "blacklistCompanies",
    "mustHaveKeywords",
    "avoidKeywords",
  ])
    requireStringArray(profile.preferences[key], `preferences.${key}`);
  requireString(profile.preferences.batchYear, "preferences.batchYear", {
    max: 4,
  });
  if (
    typeof profile.preferences.remoteFromIndia !== "boolean" ||
    typeof profile.preferences.relocation !== "boolean"
  )
    throw new TypeError(
      "Preference remoteFromIndia and relocation must be boolean.",
    );
  const compensation = profile.preferences.minimumCompensation;
  if (compensation !== null) {
    if (!compensation || typeof compensation !== "object")
      throw new TypeError("minimumCompensation must be an object or null.");
    if (typeof compensation.amount !== "number" || compensation.amount < 0)
      throw new TypeError(
        "minimumCompensation.amount must be a non-negative number.",
      );
    if (
      typeof compensation.currency !== "string" ||
      !/^[A-Z]{3}$/.test(compensation.currency)
    )
      throw new TypeError(
        "minimumCompensation.currency must be a three-letter uppercase currency code.",
      );
    if (!new Set(["annual", "monthly", "total"]).has(compensation.basis))
      throw new TypeError(
        "minimumCompensation.basis must be annual, monthly, or total.",
      );
  }

  for (const section of [
    "education",
    "skills",
    "projects",
    "experience",
    "achievements",
  ]) {
    if (!Array.isArray(profile[section]))
      throw new TypeError(`Profile ${section} must be an array.`);
  }
  for (const [index, education] of profile.education.entries()) {
    for (const field of [
      "degree",
      "institution",
      "university",
      "graduationYear",
      "score",
    ])
      requireString(education[field], `education[${index}].${field}`);
  }
  for (const [index, skill] of profile.skills.entries()) {
    requireString(skill?.id, `skills[${index}].id`, { max: 100 });
    requireString(skill?.name, `skills[${index}].name`, { max: 100 });
    requireString(skill?.group, `skills[${index}].group`, { max: 100 });
    if (!PROFICIENCY.has(skill?.proficiency))
      throw new TypeError(`skills[${index}].proficiency is invalid.`);
  }
  for (const [section, items] of [
    ["projects", profile.projects],
    ["experience", profile.experience],
  ]) {
    const ids = new Set();
    for (const [index, item] of items.entries()) {
      requireString(item?.id, `${section}[${index}].id`, { max: 100 });
      requireString(
        item?.name || item?.organization,
        `${section}[${index}].name`,
      );
      requireString(
        item?.oneLiner || item?.title,
        `${section}[${index}].summary`,
      );
      requireStringArray(item?.tags, `${section}[${index}].tags`);
      validateBullets(item?.bullets, `${section}[${index}].bullets`);
      if (ids.has(item.id))
        throw new TypeError(`${section} contains duplicate id '${item.id}'.`);
      ids.add(item.id);
    }
  }
  for (const [index, achievement] of profile.achievements.entries()) {
    requireString(achievement?.id, `achievements[${index}].id`, { max: 100 });
    requireString(achievement?.name, `achievements[${index}].name`);
    requireString(achievement?.evidence, `achievements[${index}].evidence`);
  }
  if (
    !profile.factSources ||
    typeof profile.factSources !== "object" ||
    Array.isArray(profile.factSources)
  )
    throw new TypeError("factSources must be an object.");
  for (const [factId, source] of Object.entries(profile.factSources)) {
    requireString(factId, "factSources key", { max: 200 });
    if (!SOURCE_TYPES.has(source?.type))
      throw new TypeError(`factSources.${factId}.type is invalid.`);
    requireString(source.confirmedAt, `factSources.${factId}.confirmedAt`, {
      max: 50,
    });
    requireString(source.reference || "", `factSources.${factId}.reference`, {
      max: 1000,
    });
  }
  requireString(profile.updatedAt, "updatedAt", { max: 50 });
  return profile;
}

/** Record a direct user edit and replace stale resume provenance for that field. */
export function markProfileFieldEdited(
  profile,
  key,
  value,
  confirmedAt = new Date().toISOString(),
) {
  if (typeof key !== "string" || !/^[a-z][a-zA-Z0-9]{0,63}$/.test(key))
    throw new TypeError("Profile field key is invalid.");
  if (typeof value !== "string")
    throw new TypeError("Profile field value must be a string.");
  const factProvenance = { ...(profile.factProvenance || {}) };
  if (value.trim()) factProvenance[key] = { sourceType: "user", confirmedAt };
  else delete factProvenance[key];
  return { ...profile, [key]: value, factProvenance };
}

export const RESUME_TEMPLATES = Object.freeze({
  sde: Object.freeze({
    sections: ["experience", "projects", "skills", "education", "achievements"],
    tags: ["software", "backend", "devops", "systems", "api"],
  }),
  ml: Object.freeze({
    sections: ["projects", "experience", "skills", "education", "achievements"],
    tags: [
      "machine-learning",
      "ai",
      "generative-ai",
      "computer-vision",
      "data",
    ],
  }),
});

/** Select and reorder only existing verified bullet IDs; this function never rewrites candidate claims. */
export function selectResumeBullets(profile, variant, jobKeywords = []) {
  validateStructuredProfile(profile);
  const template = RESUME_TEMPLATES[variant];
  if (!template) throw new TypeError(`Unknown resume variant '${variant}'.`);
  const keywords = new Set(
    jobKeywords.map((value) => String(value).toLowerCase()),
  );
  const result = [];
  for (const section of template.sections) {
    const entries = profile[section] || [];
    for (const entry of entries) {
      const tagOverlap = (entry.tags || []).filter((tag) =>
        template.tags.includes(tag),
      );
      const bulletMatches = (entry.bullets || []).filter(
        (bullet) =>
          !keywords.size ||
          bullet.tags.some((tag) => keywords.has(tag.toLowerCase())),
      );
      result.push({
        section,
        entryId: entry.id,
        bulletIds: bulletMatches.map((bullet) => bullet.id),
        relevance: tagOverlap.length + bulletMatches.length,
      });
    }
  }
  const sectionOrder = new Map(
    template.sections.map((section, index) => [section, index]),
  );
  return result.sort(
    (a, b) =>
      sectionOrder.get(a.section) - sectionOrder.get(b.section) ||
      b.relevance - a.relevance,
  );
}
