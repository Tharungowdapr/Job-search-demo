import { createHash } from "node:crypto";

export const DEFAULT_REFERRAL_GOAL = 10;
export const TEMPLATE_KINDS = [
  "referral",
  "recruiter",
  "founder",
  "thank_you",
  "follow_up",
];
export const OUTREACH_CHANNELS = [
  "linkedin",
  "email",
  "gmail_draft",
  "whatsapp",
  "other",
];
export const CONTACT_REMINDER_DAYS = [7, 14];
export const CONTACT_STATUSES = [
  "new",
  "drafted",
  "sent",
  "replied",
  "referred",
  "declined",
];
export const WARM_CATEGORIES = [
  "alumni",
  "placement_cell",
  "project_collaborator",
  "previous_interviewer",
];

function escapeQuery(value) {
  return encodeURIComponent(String(value || "").trim());
}

export function startOfWeek(date = new Date()) {
  const copy = new Date(date);
  const day = (copy.getUTCDay() + 6) % 7; // Monday = 0
  copy.setUTCDate(copy.getUTCDate() - day);
  copy.setUTCHours(0, 0, 0, 0);
  return copy;
}

export function referralGoal(data = {}) {
  const value = Number(
    data.settings?.outreach?.referralGoalPerWeek ??
      data.settings?.referralGoalPerWeek ??
      DEFAULT_REFERRAL_GOAL,
  );
  return Number.isFinite(value) && value >= 0
    ? Math.round(value)
    : DEFAULT_REFERRAL_GOAL;
}

export function weeklyReferralProgress(data = {}, now = new Date()) {
  const goal = referralGoal(data);
  const weekStart = startOfWeek(now);
  const weekEnd = new Date(weekStart.getTime() + 7 * 86_400_000);
  const events = (data.outreachEvents || []).filter((event) => {
    const at = new Date(event.sentAt || event.at || 0).getTime();
    return (
      at >= weekStart.getTime() &&
      at < weekEnd.getTime() &&
      ["sent", "replied", "referred"].includes(event.type || "sent") &&
      (event.kind === "referral" ||
        event.kind === "recruiter" ||
        event.kind === "founder" ||
        event.template === "referral" ||
        event.template === "recruiter" ||
        event.template === "founder")
    );
  });
  const replied = events.filter((event) => event.type === "replied").length;
  const referred = events.filter(
    (event) => event.type === "referred" || event.outcome === "referral",
  ).length;
  return {
    goal,
    sent: events.length,
    replied,
    referred,
    remaining: Math.max(0, goal - events.length),
    percent: goal
      ? Math.min(100, Math.round((events.length / goal) * 100))
      : 100,
    weekStart: weekStart.toISOString(),
    weekEnd: weekEnd.toISOString(),
    onTrack: events.length >= goal,
  };
}

function profileName(profile = {}) {
  return (
    profile.fullName || profile.name || profile.basics?.name || "the candidate"
  );
}

function profileCollege(profile = {}) {
  return (
    profile.college ||
    profile.education?.[0]?.college ||
    profile.education?.[0]?.school ||
    "RVCE"
  );
}

function profileGradYear(profile = {}) {
  return (
    profile.graduationYear ||
    profile.education?.[0]?.graduationYear ||
    profile.education?.[0]?.endYear ||
    profile.batchYear ||
    ""
  );
}

function roleFamilies(profile = {}) {
  return profile.preferences?.roleFamilies || profile.roleFamilies || [];
}

export function targetBuilder({ job = {}, profile = {} } = {}) {
  const company = job.company || "";
  const role = job.title || "";
  const college = profileCollege(profile);
  const query = (text) =>
    `https://www.google.com/search?q=${escapeQuery(text)}`;
  const links = [
    {
      kind: "people_search",
      label: `LinkedIn people: ${company} recruiter`,
      url: query(`site:linkedin.com/in "${company}" recruiter`),
    },
    {
      kind: "people_search",
      label: `LinkedIn people: ${company} engineering manager`,
      url: query(`site:linkedin.com/in "${company}" "engineering manager"`),
    },
    {
      kind: "alumni",
      label: `${college} alumni at ${company}`,
      url: query(`site:linkedin.com/in "${company}" "${college}"`),
    },
    {
      kind: "alumni",
      label: `VTU alumni at ${company}`,
      url: query(`site:linkedin.com/in "${company}" "VTU"`),
    },
    {
      kind: "people_search",
      label: `${company} hiring for ${role}`,
      url: query(`site:linkedin.com/in "${company}" "${role}"`),
    },
    {
      kind: "team_page",
      label: `${company} team pages`,
      url: query(
        `site:${company.toLowerCase().replace(/[^a-z0-9]/g, "")}.com team OR about OR people`,
      ),
    },
    {
      kind: "engineering_blog",
      label: `${company} engineering blog`,
      url: query(`"${company}" engineering blog OR tech blog`),
    },
    {
      kind: "github",
      label: `${company} GitHub org`,
      url: `https://github.com/search?q=${escapeQuery(company)}&type=organizations`,
    },
  ];
  return links.map((link) => ({ ...link, manualOnly: true }));
}

export function addContact(data, contact = {}) {
  const name = String(contact.name || "").trim();
  if (!name) throw new Error("Contact name is required.");
  const record = {
    id:
      contact.id ||
      `contact-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    name,
    role: contact.role || "",
    company: contact.company || "",
    link: contact.link || "",
    howConnected: contact.howConnected || "other",
    category: contact.category || "other",
    status: CONTACT_STATUSES.includes(contact.status) ? contact.status : "new",
    channel: contact.channel || "linkedin",
    jobId: contact.jobId || null,
    lane: contact.lane || "standard",
    template: contact.template || "referral",
    addedAt: contact.addedAt || new Date().toISOString(),
    lastContactedAt: contact.lastContactedAt || null,
    reminders: Array.isArray(contact.reminders) ? contact.reminders : [],
  };
  if (!Array.isArray(data.contacts)) data.contacts = [];
  data.contacts.push(record);
  return record;
}

export function updateContact(data, id, patch = {}) {
  const contact = (data.contacts || []).find((item) => item.id === id);
  if (!contact) throw new Error("Contact not found.");
  if (patch.status && !CONTACT_STATUSES.includes(patch.status))
    throw new Error(`Unknown contact status: ${patch.status}`);
  Object.assign(contact, patch);
  if (["sent", "replied", "referred"].includes(patch.status)) {
    contact.lastContactedAt = patch.lastContactedAt || new Date().toISOString();
    contact.reminders = CONTACT_REMINDER_DAYS.map((days) => ({
      days,
      dueAt: new Date(
        new Date(contact.lastContactedAt).getTime() + days * 86_400_000,
      ).toISOString(),
      done: false,
    }));
  }
  return contact;
}

export function logOutreachEvent(data, event = {}) {
  if (!Array.isArray(data.outreachEvents)) data.outreachEvents = [];
  const record = {
    id:
      event.id ||
      `outreach-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    kind: event.kind || event.template || "referral",
    template: event.template || event.kind || "referral",
    variant: event.variant || "A",
    channel: event.channel || "gmail_draft",
    type: event.type || "sent", // sent | replied | referred | outcome
    outcome: event.outcome || null,
    contactId: event.contactId || null,
    jobId: event.jobId || null,
    lane: event.lane || "standard",
    draftId: event.draftId || null,
    sentAt: event.sentAt || new Date().toISOString(),
    loggedManually: event.loggedManually !== false,
    note: event.note || "",
  };
  data.outreachEvents.push(record);
  if (event.contactId) {
    const patch = {};
    if (record.type === "sent") patch.status = "sent";
    if (record.type === "replied") patch.status = "replied";
    if (record.type === "referred" || record.outcome === "referral")
      patch.status = "referred";
    if (Object.keys(patch).length) updateContact(data, event.contactId, patch);
  }
  return record;
}

function projectTags(project = {}) {
  return [...(project.tags || []), ...(project.stack || []), project.tech || []]
    .flat()
    .map((tag) => String(tag).toLowerCase());
}

export function matchProjectsToJob(projects = [], job = {}, limit = 2) {
  const jd = `${job.title || ""} ${job.description || ""}`.toLowerCase();
  const scored = projects.map((project) => {
    const tags = projectTags(project);
    const matched = tags.filter((tag) => tag && jd.includes(tag));
    return {
      project,
      matched,
      score: matched.length * 2 + (project.featured ? 1 : 0),
    };
  });
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .filter((item) => item.score > 0 || projects.length === 1)
    .map((item) => item.project);
}

export function confirmedFacts(profile = {}, projects = []) {
  const skills = new Set(
    [
      ...(profile.skills || []),
      ...(profile.technicalSkills || []),
      ...(profile.skillsList || []),
    ]
      .flat()
      .map((skill) => String(skill).trim().toLowerCase())
      .filter(Boolean),
  );
  for (const project of projects)
    for (const tag of projectTags(project)) skills.add(tag);
  const years = Number(
    profile.yearsExperience ??
      profile.totalExperienceYears ??
      profile.experience?.years ??
      0,
  );
  const companies = new Set(
    [
      ...(profile.companies || []),
      ...(profile.experience || []).map((item) => item.company),
      profile.currentCompany,
    ]
      .filter(Boolean)
      .map((name) => String(name).trim().toLowerCase()),
  );
  return {
    skills,
    years: Number.isFinite(years) ? years : 0,
    companies,
    name: profileName(profile),
    college: profileCollege(profile),
    gradYear: String(profileGradYear(profile) || ""),
    projects: projects
      .map((project) => project.name || project.title)
      .filter(Boolean),
  };
}

const CLAIM_PATTERNS = [
  /\b(\d+(?:\.\d+)?)\+?\s+years?\s+(?:of\s+)?experience\b/gi,
];

/**
 * Reject drafts that mention skills or years of experience not confirmed in
 * the owner's profile and projects.
 */
export function validateDraftFacts(
  draftText = "",
  profile = {},
  projects = [],
) {
  const facts = confirmedFacts(profile, projects);
  const issues = [];
  for (const pattern of CLAIM_PATTERNS) {
    for (const match of draftText.matchAll(pattern)) {
      const claimed = Number(match[1]);
      if (claimed > facts.years)
        issues.push(
          `Claims ${claimed} years of experience but profile has ${facts.years}.`,
        );
    }
  }
  const skillVocabulary = [
    "kubernetes",
    "docker",
    "python",
    "java",
    "javascript",
    "typescript",
    "react",
    "node.js",
    "golang",
    "rust",
    "aws",
    "azure",
    "gcp",
    "sql",
    "mongodb",
    "redis",
    "pytorch",
    "tensorflow",
    "machine learning",
    "deep learning",
    "kafka",
    "spark",
    "c++",
    "system design",
  ];
  const lowerDraft = draftText.toLowerCase();
  for (const skill of skillVocabulary) {
    const escaped = skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const matcher = new RegExp(
      `(^|[^a-z0-9+#.])${escaped}([^a-z0-9+#]|$)`,
      "i",
    );
    if (!matcher.test(lowerDraft)) continue;
    if (facts.skills.has(skill)) continue;
    issues.push(`Mentions "${skill}" which is not in the confirmed profile.`);
  }
  for (const company of draftText.matchAll(
    /\b(?:at|from)\s+([A-Z][A-Za-z0-9&.]+)\b/g,
  )) {
    const name = company[1].toLowerCase();
    if (
      [
        "google",
        "amazon",
        "microsoft",
        "meta",
        "flipkart",
        "swiggy",
        "zomato",
      ].includes(name) &&
      !facts.companies.has(name) &&
      !draftText.toLowerCase().includes("your team")
    )
      issues.push(
        `Mentions prior company "${company[1]}" not in the confirmed profile.`,
      );
  }
  return { ok: issues.length === 0, issues };
}

function trimWords(text, maxWords) {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return text;
  return `${words.slice(0, maxWords - 1).join(" ")}…`;
}

function projectLine(project = {}) {
  if (!project) return "";
  const name = project.name || project.title;
  const detail =
    project.oneLiner ||
    project.summary ||
    (project.tags || []).slice(0, 2).join(", ");
  return detail ? `${name} (${detail})` : name;
}

/**
 * Draft generation. Uses only profile, job and confirmed project data.
 * Never sends messages. Returns subject, body, word count and validation.
 */
export function draftOutreach({
  kind = "referral",
  variant = "A",
  job = {},
  contact = {},
  profile = {},
  projects = [],
} = {}) {
  if (!TEMPLATE_KINDS.includes(kind))
    throw new Error(`Unknown outreach template: ${kind}`);
  const name = contact.name || "there";
  const company = job.company || contact.company || "your team";
  const role = job.title || "the role";
  const candidate = profileName(profile);
  const college = profileCollege(profile);
  const matched = matchProjectsToJob(projects, job, 2);
  const projectText = matched.map(projectLine).filter(Boolean).join("; ");
  const skills = (profile.skills || []).slice(0, 3).join(", ");
  const alt = variant === "B";
  let subject = "";
  let body = "";
  if (kind === "referral") {
    subject = alt
      ? `Quick question about ${role} at ${company}`
      : `Referral request: ${role} at ${company}`;
    body = `Hi ${name}, I am ${candidate}, a ${college} ${profileGradYear(profile) || ""} graduate applying for the ${role} role at ${company}. ${projectText ? `Relevant work: ${projectText}.` : ""}${skills ? ` I work with ${skills}.` : ""} Could you consider referring me or point me to the right person? Thanks, ${candidate}`;
  } else if (kind === "recruiter") {
    subject = alt
      ? `${role} application – ${candidate}`
      : `Interested in ${role} at ${company}`;
    body = `Hi ${name}, I am ${candidate}, a ${college} graduate. I would like to apply for the ${role} role at ${company}. ${
      projectText ? `My work on ${projectText} matches the role.` : ""
    }${skills ? ` Core stack: ${skills}.` : ""} I have attached my resume and would welcome a short conversation. Thanks, ${candidate}`;
  } else if (kind === "founder") {
    subject = alt
      ? `Built a project related to ${company}`
      : `${company} + ${candidate}: project-first intro`;
    body = `Hi ${name}, I am ${candidate}, a ${college} graduate. I built ${
      projectText || "a project in your problem space"
    }, and I would love to help ${company} on ${role}. ${
      skills ? `I work with ${skills}.` : ""
    } I am happy to share a demo and talk about where I can contribute first. Thanks, ${candidate}`;
  } else if (kind === "thank_you") {
    subject = `Thank you – ${role} interview`;
    body = `Hi ${name}, thank you for the ${role} conversation at ${company}. I enjoyed learning about the team. Our discussion strengthened my interest, especially ${
      projectText ? `where my work on ${projectText} fits` : "the role"
    }. Please let me know the next steps. Best, ${candidate}`;
  } else {
    // follow_up, 7-day
    subject = alt
      ? `Following up on ${role}`
      : `Re: ${role} application follow-up`;
    body = `Hi ${name}, I am following up on my ${role} application at ${company} from last week. I remain interested and would be glad to share more details${
      projectText ? `, such as ${projectText}` : ""
    }. Thank you for your time. Best, ${candidate}`;
  }
  const maxWords = ["referral", "recruiter", "follow_up"].includes(kind)
    ? 90
    : 120;
  body = trimWords(body.replace(/\s+/g, " ").trim(), maxWords);
  const validation = validateDraftFacts(body, profile, projects);
  return {
    kind,
    variant: variant === "B" ? "B" : "A",
    subject,
    body,
    words: body.split(/\s+/).filter(Boolean).length,
    maxWords,
    projects: matched.map((project) => project.name || project.title),
    confirmation: validation,
    autoSend: false,
    status: "draft",
  };
}

export function draftId(draft) {
  return createHash("sha1")
    .update(`${draft.kind}|${draft.variant}|${draft.subject}|${draft.body}`)
    .digest("hex")
    .slice(0, 12);
}

/**
 * Monday plan: best referral/recruiter targets (strong jobs + watchlist) and
 * ready A/B drafts for the weekly goal.
 */
export function mondayPlan({ data = {}, jobs = [], now = new Date() } = {}) {
  const profile = data.structuredProfile || {};
  const projects = data.projects || profile.projects || [];
  const goal = referralGoal(data);
  const watchlist = (data.watchlist || []).map((item) =>
    item.name.toLowerCase(),
  );
  const strong = jobs
    .filter(
      (job) =>
        (job.score || 0) >= 70 &&
        !["applied", "rejected", "archived"].includes(job.status),
    )
    .sort((a, b) => (b.score || 0) - (a.score || 0));
  const targets = [];
  const seen = new Set();
  for (const job of strong) {
    if (seen.has(job.id)) continue;
    seen.add(job.id);
    targets.push({
      jobId: job.id,
      company: job.company,
      title: job.title,
      url: job.url,
      score: job.score,
      reason: watchlist.includes(String(job.company || "").toLowerCase())
        ? "watchlist company with a strong matching role"
        : "strong match",
      links: targetBuilder({ job, profile }),
    });
    if (targets.length >= goal) break;
  }
  const drafts = targets.slice(0, goal).flatMap((target) => {
    const job = jobs.find((item) => item.id === target.jobId);
    return ["referral", "recruiter"].map((kind) =>
      draftOutreach({
        kind,
        variant: "A",
        job,
        profile: data.structuredProfile || {},
        projects,
      }),
    );
  });
  return {
    weekday: "Monday",
    generatedAt: now.toISOString(),
    goal,
    targets,
    drafts,
    gmailDrafts: false,
    note: "Drafts are for owner review. Nothing is sent automatically.",
  };
}

export function startupLane({ data = {}, jobs = [] } = {}) {
  const startupWatch = new Set(
    (data.watchlist || [])
      .filter((item) => item.lane === "startup" || item.earlyStage)
      .map((item) => item.name.toLowerCase()),
  );
  const list = jobs.filter((job) => {
    const source = String(job.source || job.board || "").toLowerCase();
    return (
      job.lane === "startup" ||
      ["ycombinator", "workatastartup", "wellfound", "yc"].some((key) =>
        source.includes(key),
      ) ||
      startupWatch.has(String(job.company || "").toLowerCase())
    );
  });
  return {
    lane: "startup",
    jobs: list,
    outcomes: (data.outreachEvents || []).filter(
      (event) => event.lane === "startup",
    ),
    note: "Track startup outcomes separately from standard applications.",
  };
}

/** Weekly warm-contact nudges and 7/14-day contact reminders. */
export function warmNudges({ data = {}, now = new Date() } = {}) {
  const tasks = [];
  for (const contact of data.contacts || []) {
    for (const reminder of contact.reminders || []) {
      if (reminder.done) continue;
      const due = new Date(reminder.dueAt).getTime();
      if (due <= now.getTime()) {
        tasks.push({
          kind: "contact_followup",
          contactId: contact.id,
          name: contact.name,
          days: reminder.days,
          dueAt: reminder.dueAt,
          channel: contact.channel || "linkedin",
          message: `Follow up with ${contact.name} (${reminder.days}-day reminder)`,
          calendarTask: true,
        });
      }
    }
  }
  const weekStart = startOfWeek(now);
  const nudgedThisWeek = (data.warmNudges || []).some(
    (item) => new Date(item.sentAt || 0) >= weekStart,
  );
  const weekly =
    now.getUTCDay() === 1 && !nudgedThisWeek
      ? {
          kind: "weekly_warm_nudge",
          categories: WARM_CATEGORIES,
          message:
            "Reach out to alumni, placement cell, project collaborators and previous interviewers this week.",
          calendarTask: true,
        }
      : null;
  return { tasks, weekly, categories: WARM_CATEGORIES };
}

export function outreachAnalytics(data = {}) {
  const events = data.outreachEvents || [];
  const empty = () => ({
    sent: 0,
    replied: 0,
    referred: 0,
    replyRate: 0,
    referralRate: 0,
  });
  const byTemplate = {};
  const byChannel = {};
  const bump = (bucket, key, event) => {
    if (!bucket[key]) bucket[key] = empty();
    if (event.type === "sent") bucket[key].sent += 1;
    if (event.type === "replied") {
      bucket[key].sent += 1;
      bucket[key].replied += 1;
    }
    if (event.type === "referred" || event.outcome === "referral") {
      if (event.type !== "replied") bucket[key].sent += 1;
      bucket[key].referred += 1;
    }
  };
  for (const event of events) {
    bump(byTemplate, event.template || event.kind || "referral", event);
    bump(byChannel, event.channel || "other", event);
  }
  const finalise = (bucket) => {
    for (const value of Object.values(bucket)) {
      value.replyRate = value.sent
        ? Math.round((value.replied / value.sent) * 100)
        : 0;
      value.referralRate = value.sent
        ? Math.round((value.referred / value.sent) * 100)
        : 0;
    }
    return bucket;
  };
  const started = events.filter((event) => event.type === "sent").length;
  const replied = events.filter((event) => event.type === "replied").length;
  const referred = events.filter(
    (event) => event.type === "referred" || event.outcome === "referral",
  ).length;
  return {
    totals: {
      sent: started,
      replied,
      referred,
      replyRate: started ? Math.round((replied / started) * 100) : 0,
      referralRate: started ? Math.round((referred / started) * 100) : 0,
    },
    byTemplate: finalise(byTemplate),
    byChannel: finalise(byChannel),
    estimated: true,
  };
}
