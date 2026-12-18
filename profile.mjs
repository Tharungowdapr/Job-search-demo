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
    publications: [],
    workAuthorizationAnswers: [],
    preferences: {
      roleFamilies: [],
      titleKeywords: [],
      avoidTitleKeywords: [
        "senior",
        "staff",
        "principal",
        "lead",
        "manager",
        "director",
        "head of",
        "architect",
      ],
      locations: [],
      experienceLevel: "fresher",
      regions: [],
      abroadOptions: {
        requireVisaOrRelocationMention: true,
        workAuthorization: "",
        showUnknownPay: true,
      },
      minimumCompensation: null,
      remoteFromIndia: true,
      relocation: true,
      employmentTypes: [],
      maxYearsExperience: null,
      batchYear: "",
      blacklistCompanies: [],
      mustHaveKeywords: [],
      avoidKeywords: [],
      noticePeriod: "",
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
  for (const key of ["titleKeywords", "avoidTitleKeywords"])
    if (profile.preferences[key] !== undefined)
      requireStringArray(profile.preferences[key], `preferences.${key}`);
  if (profile.preferences.regions !== undefined) {
    if (!Array.isArray(profile.preferences.regions))
      throw new TypeError("preferences.regions must be an array.");
    for (const region of profile.preferences.regions) {
      if (!region || typeof region !== "object")
        throw new TypeError("Each region must be an object.");
      requireString(region.id || "", "preferences.regions[].id", { max: 80 });
      requireString(region.label || "", "preferences.regions[].label", {
        max: 120,
      });
    }
  }
  if (profile.preferences.abroadOptions !== undefined) {
    const abroad = profile.preferences.abroadOptions;
    if (!abroad || typeof abroad !== "object")
      throw new TypeError("preferences.abroadOptions must be an object.");
  }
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
  if (profile.preferences.employmentTypes !== undefined) {
    if (
      !Array.isArray(profile.preferences.employmentTypes) ||
      profile.preferences.employmentTypes.some(
        (item) =>
          typeof item !== "string" ||
          ![
            "full-time",
            "internship",
            "part-time",
            "contract",
            "freelance",
          ].includes(item),
      )
    )
      throw new TypeError(
        "preferences.employmentTypes must list full-time, internship, part-time, contract, or freelance.",
      );
  }
  const maxYearsExperience = profile.preferences.maxYearsExperience;
  if (maxYearsExperience !== undefined && maxYearsExperience !== null) {
    if (
      typeof maxYearsExperience !== "number" ||
      !Number.isFinite(maxYearsExperience) ||
      maxYearsExperience < 0 ||
      maxYearsExperience > 50
    )
      throw new TypeError(
        "preferences.maxYearsExperience must be a number from 0 to 50 or null.",
      );
  }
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
    "publications",
  ]) {
    if (profile[section] === undefined || profile[section] === null) {
      // Older saved profiles may not have newer optional sections yet.
      if (section === "publications") profile[section] = [];
      else throw new TypeError(`Profile ${section} must be an array.`);
      continue;
    }
    if (!Array.isArray(profile[section]))
      throw new TypeError(`Profile ${section} must be an array.`);
  }
  if (profile.workAuthorizationAnswers !== undefined) {
    if (!Array.isArray(profile.workAuthorizationAnswers))
      throw new TypeError("workAuthorizationAnswers must be an array.");
    for (const [index, answer] of profile.workAuthorizationAnswers.entries()) {
      requireString(
        answer?.country,
        `workAuthorizationAnswers[${index}].country`,
        { max: 100 },
      );
      if (
        typeof answer?.authorized !== "boolean" ||
        typeof answer?.requiresSponsorship !== "boolean"
      )
        throw new TypeError(
          `workAuthorizationAnswers[${index}] requires authorized and requiresSponsorship booleans.`,
        );
      requireString(
        answer?.details || "",
        `workAuthorizationAnswers[${index}].details`,
        { max: 1000 },
      );
    }
  }
  requireString(
    profile.preferences.noticePeriod || "",
    "preferences.noticePeriod",
    { max: 120 },
  );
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
      if (item.stack !== undefined)
        requireStringArray(item.stack, `${section}[${index}].stack`);
      if (item.metrics !== undefined)
        requireStringArray(item.metrics, `${section}[${index}].metrics`);
      if (item.links !== undefined)
        requireStringArray(item.links, `${section}[${index}].links`);
      if (item.dates !== undefined)
        requireString(item.dates, `${section}[${index}].dates`, {
          optional: true,
          max: 120,
        });
      for (const [linkIndex, link] of (item.links || []).entries()) {
        let parsed;
        try {
          parsed = new URL(link);
        } catch {
          throw new TypeError(
            `${section}[${index}].links[${linkIndex}] is not a valid URL.`,
          );
        }
        if (!["http:", "https:"].includes(parsed.protocol)) {
          throw new TypeError(
            `${section}[${index}].links[${linkIndex}] must use HTTP or HTTPS.`,
          );
        }
      }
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
  if (profile.publications !== undefined) {
    if (!Array.isArray(profile.publications))
      throw new TypeError("publications must be an array.");
    for (const [index, pub] of profile.publications.entries()) {
      requireString(pub?.id || "pub", `publications[${index}].id`, {
        max: 100,
      });
      requireString(pub?.title || pub?.name, `publications[${index}].title`);
    }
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
  data: Object.freeze({
    sections: ["projects", "experience", "skills", "education", "achievements"],
    tags: [
      "data",
      "analytics",
      "sql",
      "python",
      "statistics",
      "machine-learning",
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
      const allBullets = entry.bullets || [];
      const keywordList = [...keywords];
      let bulletMatches = !keywords.size
        ? allBullets
        : allBullets.filter((bullet) => {
            const tags = bullet.tags || [];
            if (tags.some((tag) => keywords.has(String(tag).toLowerCase())))
              return true;
            const text = String(bullet.text || "").toLowerCase();
            return keywordList.some(
              (keyword) => keyword.length > 2 && text.includes(keyword),
            );
          });
      // Imported resumes often have empty tags; never drop all bullets.
      if (keywords.size && !bulletMatches.length) bulletMatches = allBullets;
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

/** Structural completeness signals; this is not a third-party ATS compatibility score. */
export function checkResumeCompleteness(profile) {
  validateStructuredProfile(profile);
  const hasEvidence = [...profile.projects, ...profile.experience].some(
    (item) => item.bullets.length > 0,
  );
  const checks = [
    {
      id: "name",
      label: "Full name",
      pass: Boolean(profile.identity.fullName.trim()),
    },
    {
      id: "contact",
      label: "Email or phone",
      pass: Boolean(
        profile.identity.email.trim() || profile.identity.phone.trim(),
      ),
    },
    {
      id: "education",
      label: "Education",
      pass: profile.education.some((item) => item.degree || item.institution),
    },
    { id: "skills", label: "Skills", pass: profile.skills.length > 0 },
    { id: "projects", label: "Projects", pass: profile.projects.length > 0 },
    {
      id: "experience",
      label: "Experience",
      pass: profile.experience.length > 0,
    },
    { id: "evidence", label: "Evidence bullets", pass: hasEvidence },
    {
      id: "authorization",
      label: "Work authorization answers",
      pass: (profile.workAuthorizationAnswers || []).length > 0,
    },
  ];
  return {
    percent: Math.round(
      (checks.filter((item) => item.pass).length / checks.length) * 100,
    ),
    checks,
    formatChecks: [
      { id: "single-column", label: "Single-column layout", pass: true },
      { id: "text-only", label: "Selectable text output", pass: true },
      {
        id: "no-tables",
        label: "No tables or decorative graphics",
        pass: true,
      },
    ],
  };
}

/** Create an editable, fact-grounded cover letter draft of at most 180 words. */
export function generateCoverLetter({
  profile,
  job,
  variant = "sde",
  jobKeywords = [],
}) {
  validateStructuredProfile(profile);
  if (!job || typeof job.title !== "string" || typeof job.company !== "string")
    throw new TypeError("A job title and company are required.");
  const selected = selectResumeBullets(profile, variant, jobKeywords);
  const evidence = [];
  for (const item of selected) {
    if (!["projects", "experience"].includes(item.section)) continue;
    const entry = profile[item.section].find(
      (candidate) => candidate.id === item.entryId,
    );
    for (const id of item.bulletIds) {
      const bullet = entry?.bullets.find((candidate) => candidate.id === id);
      if (bullet) evidence.push({ id: bullet.id, text: bullet.text });
      if (evidence.length >= 2) break;
    }
    if (evidence.length >= 2) break;
  }
  const lines = [
    "Dear Hiring Team,",
    "",
    `I am applying for the ${job.title} role at ${job.company}.`,
  ];
  if (evidence.length) {
    lines.push("", "Relevant experience from my profile:");
    for (const item of evidence) lines.push(`• ${item.text}`);
  }
  if (profile.identity.fullName.trim())
    lines.push(
      "",
      "Thank you for your consideration.",
      "",
      "Sincerely,",
      profile.identity.fullName.trim(),
    );
  else lines.push("", "Thank you for your consideration.");
  const text = lines.join("\n");
  if (text.trim().split(/\s+/).length > 180)
    throw new RangeError("Cover letter exceeds 180 words.");
  return {
    text,
    factIds: evidence.map((item) => item.id),
    wordCount: text.trim().split(/\s+/).length,
  };
}
