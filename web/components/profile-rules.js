// Browser-safe profile checks (mirror of the server rules used before saving).
const SECTIONS = ["identity", "links", "preferences"];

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
    workAuthorizationAnswers: [],
    preferences: {
      roleFamilies: [],
      locations: [],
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

export function validateStructuredProfile(profile) {
  if (!profile || typeof profile !== "object" || profile.schemaVersion !== 1)
    throw new TypeError(
      "Your profile is not in the expected shape. Reload and try again.",
    );
  for (const section of SECTIONS) {
    if (
      !profile[section] ||
      typeof profile[section] !== "object" ||
      Array.isArray(profile[section])
    )
      throw new TypeError(`Profile section "${section}" is missing.`);
  }
  if (!Array.isArray(profile.education)) profile.education = [];
  if (!Array.isArray(profile.skills)) profile.skills = [];
  if (!Array.isArray(profile.projects)) profile.projects = [];
  if (!Array.isArray(profile.experience)) profile.experience = [];
  if (!Array.isArray(profile.achievements)) profile.achievements = [];
  if (!Array.isArray(profile.workAuthorizationAnswers))
    profile.workAuthorizationAnswers = [];
  for (const section of [
    "education",
    "skills",
    "projects",
    "experience",
    "achievements",
  ])
    if (!Array.isArray(profile[section])) profile[section] = [];
  return true;
}

export function checkResumeCompleteness(profile) {
  const safe = profile || {};
  const identity = safe.identity || {};
  const hasEvidence = [
    ...(safe.projects || []),
    ...(safe.experience || []),
  ].some((item) => (item.bullets || []).length > 0);
  const checks = [
    {
      id: "name",
      label: "Full name",
      pass: Boolean(String(identity.fullName || "").trim()),
    },
    {
      id: "contact",
      label: "Email or phone",
      pass: Boolean(
        String(identity.email || "").trim() ||
        String(identity.phone || "").trim(),
      ),
    },
    {
      id: "education",
      label: "Education",
      pass: (safe.education || []).some(
        (item) => item.degree || item.institution,
      ),
    },
    { id: "skills", label: "Skills", pass: (safe.skills || []).length > 0 },
    {
      id: "projects",
      label: "Projects",
      pass: (safe.projects || []).length > 0,
    },
    {
      id: "experience",
      label: "Experience",
      pass: (safe.experience || []).length > 0,
    },
    { id: "evidence", label: "Evidence bullets", pass: hasEvidence },
    {
      id: "authorization",
      label: "Work authorization answers",
      pass: (safe.workAuthorizationAnswers || []).length > 0,
    },
  ];
  const passed = checks.filter((item) => item.pass).length;
  return {
    percent: Math.round((passed / checks.length) * 100),
    checks,
  };
}
