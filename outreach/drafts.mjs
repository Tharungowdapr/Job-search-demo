const MAX_WORDS = 90;

export function wordCount(text = "") {
  return String(text).trim().split(/\s+/).filter(Boolean).length;
}

export function trimToWordLimit(text, limit = MAX_WORDS) {
  const words = String(text || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length <= limit) return words.join(" ");
  return `${words
    .slice(0, limit)
    .join(" ")
    .replace(/[.,;:]+$/, "")}.`;
}

/** People-search deep links the owner opens manually. No scraping. */
export function peopleSearchLinks({
  company = "",
  role = "",
  college = "",
} = {}) {
  const query = [company, role, college].filter(Boolean).join(" ");
  const encoded = encodeURIComponent(query || "recruiter");
  const alumni = encodeURIComponent(
    [college, company].filter(Boolean).join(" ") || "alumni",
  );
  return [
    {
      label: "Google search",
      url: `https://www.google.com/search?q=${encoded}+recruiter+OR+engineer`,
    },
    {
      label: "LinkedIn people search",
      url: `https://www.linkedin.com/search/results/people/?keywords=${encoded}`,
    },
    {
      label: "Alumni / college search",
      url: `https://www.google.com/search?q=${alumni}+site%3Alinkedin.com%2Fin`,
    },
  ];
}

function confirmedFacts(profile = {}) {
  const facts = [];
  const structured = profile.structuredProfile || profile;
  for (const skill of structured.skills || profile.skills || []) {
    const name = typeof skill === "string" ? skill : skill?.name;
    if (name) facts.push(name);
  }
  for (const role of structured.experience || profile.experience || []) {
    if (role?.title && role?.company)
      facts.push(`${role.title} at ${role.company}`);
    else if (role?.title) facts.push(role.title);
  }
  for (const project of structured.projects || profile.projects || []) {
    if (project?.name) facts.push(project.name);
  }
  if (profile.fullname || structured.identity?.fullName)
    facts.push(profile.fullname || structured.identity.fullName);
  return facts;
}

/**
 * Draft a short (<90 word) outreach email grounded only in confirmed facts.
 */
export function draftOutreach({
  kind = "referral",
  job = {},
  contact = {},
  profile = {},
  college = "",
} = {}) {
  const facts = confirmedFacts(profile);
  const name =
    facts.find(
      (fact) =>
        /^[A-Za-z]/.test(fact) &&
        fact.split(" ").length <= 4 &&
        !/at /.test(fact),
    ) || "";
  const skills = facts
    .filter((fact) => !/at /.test(fact) && fact !== name)
    .slice(0, 3);
  const role = job.title || "the open role";
  const company = job.company || "your team";
  const greeting = contact.name
    ? `Hi ${String(contact.name).split(" ")[0]},`
    : "Hi,";
  const intro =
    kind === "founder"
      ? `I am ${name || "a candidate"} and I am excited about what ${company} is building.`
      : kind === "recruiter"
        ? `I am ${name || "a candidate"} and I would like to be considered for ${role} at ${company}.`
        : `I am ${name || "a candidate"}${college ? `, a ${college} alum` : ""}, and I am interested in ${role} at ${company}.`;
  const proof = skills.length
    ? `My confirmed experience includes ${skills.join(", ")}.`
    : "";
  const ask =
    kind === "founder"
      ? `Would you be open to a short chat about where I could contribute? My resume is attached.`
      : kind === "recruiter"
        ? `I have attached my resume. Would you be open to a brief conversation?`
        : `Would you be comfortable referring me or sharing what the team values most? My resume is attached.`;
  const body =
    `${greeting}\n\n${intro} ${proof} ${ask}\n\nThank you for your time,\n${name || ""}`.trim();
  const trimmed = trimToWordLimit(body, MAX_WORDS);
  const supported = skills.every((skill) => facts.includes(skill));
  return {
    kind,
    subject:
      kind === "recruiter"
        ? `Interest in ${role} at ${company}`
        : `Quick question about ${role} at ${company}`,
    body: trimmed,
    wordCount: wordCount(trimmed),
    factsUsed: [name, ...skills].filter(Boolean),
    supported,
    links: peopleSearchLinks({ company, role, college }),
    status: "draft",
  };
}

export function scheduleFollowUp({
  data,
  applicationId,
  draft = null,
  days = 7,
  now = new Date(),
}) {
  if (!Array.isArray(data.followups)) data.followups = [];
  const existing = data.followups.find(
    (item) => item.applicationId === applicationId && item.status === "pending",
  );
  if (existing) return existing;
  const followup = {
    id: `fu-${now.getTime().toString(36)}`,
    applicationId,
    dueAt: new Date(now.getTime() + days * 86_400_000).toISOString(),
    kind: "followup",
    status: "pending",
    draft,
    createdAt: now.toISOString(),
  };
  data.followups.push(followup);
  return followup;
}
