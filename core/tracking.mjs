// Adapted from career-ops (https://github.com/career-ops-hq/career-ops, MIT, Copyright (c) Santiago Fernandez de Valderrama) and ai-job-search (https://github.com/ai-job-search-dev/ai-job-search, MIT, Copyright (c) Mads Lorentzen and contributors). See NOTICE.md and docs/ATTRIBUTION.md.
import { randomUUID } from "node:crypto";

export const REPLY_CATEGORIES = Object.freeze([
  "received",
  "assessment",
  "interview",
  "rejection",
  "offer",
  "recruiter_outreach",
  "other",
]);

const RULES = [
  {
    category: "offer",
    patterns: [
      /\boffer letter\b/i,
      /\bpleased to offer\b/i,
      /\bjob offer\b/i,
      /\boffer of employment\b/i,
      /\bcompensation package\b/i,
    ],
  },
  {
    category: "assessment",
    patterns: [
      /\b(coding|online|technical|aptitude|hackerrank|codility|take[- ]home)\s+(test|assessment|challenge|assignment)\b/i,
      /\bassessment\b/i,
      /\bcomplete the (test|challenge)\b/i,
    ],
  },
  {
    category: "interview",
    patterns: [
      /\binterview\b/i,
      /\bschedule (a|an|your) (call|chat|interview)\b/i,
      /\btechnical round\b/i,
      /\bphone screen\b/i,
      /\bavailable for a call\b/i,
    ],
  },
  {
    category: "rejection",
    patterns: [
      /\bnot (moving|proceeding) forward\b/i,
      /\bdecided to (move|proceed) with other\b/i,
      /\bunfortunately\b/i,
      /\bregret to inform\b/i,
      /\bnot selected\b/i,
      /\bposition has been filled\b/i,
      /\bno longer under consideration\b/i,
    ],
  },
  {
    category: "recruiter_outreach",
    patterns: [
      /\b(reaching out|sourcing|talent acquisition|recruiter)\b/i,
      /\bexciting (opportunity|role)\b/i,
      /\bwould you be interested\b/i,
      /\bopen to (new|a new) (role|opportunity)\b/i,
      /\bquick chat about (a|an) (role|opportunity)\b/i,
    ],
  },
  {
    category: "received",
    patterns: [
      /\bthank you for (applying|your application)\b/i,
      /\bwe (have )?received your application\b/i,
      /\bapplication (was )?submitted\b/i,
      /\bapplication received\b/i,
      /\bthanks for applying\b/i,
    ],
  },
];

/** Rules-first reply classification; optional local LLM fallback. */
export function classifyReply({ subject = "", from = "", body = "" } = {}) {
  const text = `${subject}\n${from}\n${body}`;
  for (const rule of RULES) {
    if (rule.patterns.some((pattern) => pattern.test(text))) {
      return { category: rule.category, confidence: 0.9, method: "rules" };
    }
  }
  return { category: "other", confidence: 0.4, method: "rules" };
}

export async function classifyReplyWithFallback(
  email = {},
  { modelCall = null } = {},
) {
  const rules = classifyReply(email);
  if (rules.category !== "other" || typeof modelCall !== "function")
    return rules;
  try {
    const raw = await modelCall({
      task: "classify_reply",
      temperature: 0,
      responseFormat: "json",
      prompt: `Classify this email into one of ${REPLY_CATEGORIES.join(", ")}. Return strict JSON {"category":"...","confidence":0-1}.\nSubject: ${email.subject || ""}\nFrom: ${email.from || ""}\nBody: ${String(email.body || "").slice(0, 1500)}`,
    });
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (parsed && REPLY_CATEGORIES.includes(parsed.category))
      return {
        category: parsed.category,
        confidence: Number(parsed.confidence) || 0.6,
        method: "local_llm",
      };
  } catch {
    // fall through to rules result
  }
  return rules;
}

/** Match a reply to an application by thread, company or role; ambiguous stays unmatched. */
export function matchReplyToApplication(email = {}, applications = []) {
  const text =
    `${email.subject || ""}\n${email.from || ""}\n${email.body || ""}`.toLowerCase();
  if (email.threadId) {
    const byThread = applications.filter(
      (app) => app.threadId && app.threadId === email.threadId,
    );
    if (byThread.length === 1)
      return {
        application: byThread[0],
        matchedBy: "thread",
        ambiguous: false,
      };
    if (byThread.length > 1)
      return { application: null, matchedBy: "thread", ambiguous: true };
  }
  const matches = applications.filter((app) => {
    const company = String(app.company || "").toLowerCase();
    const role = String(app.role || app.title || "").toLowerCase();
    const companyHit = company.length >= 3 && text.includes(company);
    const roleHit = role.length >= 4 && text.includes(role);
    return companyHit || roleHit;
  });
  if (matches.length === 1)
    return {
      application: matches[0],
      matchedBy: "company_or_role",
      ambiguous: false,
    };
  if (matches.length > 1)
    return { application: null, matchedBy: "company_or_role", ambiguous: true };
  return { application: null, matchedBy: "none", ambiguous: false };
}

/**
 * Process a batch of reply emails into approval proposals. Never auto-marks
 * hired/declined; proposals need owner approval unless high-confidence
 * auto-apply is enabled (and even then only non-terminal states).
 */
export async function processReplyBatch({
  emails = [],
  applications = [],
  data = {},
  modelCall = null,
  autoApplyHighConfidence = false,
  now = new Date(),
} = {}) {
  const proposals = [];
  const unmatched = [];
  for (const email of emails) {
    const classification = await classifyReplyWithFallback(email, {
      modelCall,
    });
    const match = matchReplyToApplication(email, applications);
    if (!match.application) {
      unmatched.push({
        emailId: email.id,
        classification,
        reason: match.ambiguous ? "ambiguous" : "no_match",
      });
      continue;
    }
    const nextState = {
      received: "received",
      assessment: "assessment",
      interview: "interview",
      rejection: "rejected",
      offer: "offer",
      recruiter_outreach: "recruiter_outreach",
      other: null,
    }[classification.category];
    const proposal = {
      id: randomUUID(),
      type: "reply_classification",
      emailId: email.id,
      subject: email.subject || "",
      from: email.from || "",
      snippet: String(email.body || "").slice(0, 240),
      applicationId: match.application.id,
      company: match.application.company || "",
      category: classification.category,
      confidence: classification.confidence,
      method: classification.method,
      proposedState: nextState,
      status: "pending_approval",
      createdAt: now.toISOString(),
    };
    const autoApply =
      autoApplyHighConfidence &&
      classification.confidence >= 0.85 &&
      classification.method === "rules" &&
      !["offer", "rejection"].includes(classification.category);
    if (autoApply) {
      proposal.status = "auto_applied";
      proposal.approvedAt = now.toISOString();
      proposal.approvedBy = "auto_high_confidence_setting";
      match.application.state = nextState;
    }
    proposals.push(proposal);
  }
  data.replyProposals = [...(data.replyProposals || []), ...proposals];
  data.unmatchedReplies = [...(data.unmatchedReplies || []), ...unmatched];
  return { proposals, unmatched, total: emails.length };
}

export function approveReplyProposal({
  data = {},
  proposalId,
  approve = true,
  now = new Date(),
} = {}) {
  const proposal = (data.replyProposals || []).find(
    (item) => item.id === proposalId,
  );
  if (!proposal) return { ok: false, error: "Proposal not found." };
  if (proposal.status !== "pending_approval")
    return { ok: false, error: "Proposal already resolved." };
  proposal.status = approve ? "approved" : "rejected";
  proposal.approvedAt = now.toISOString();
  if (approve && proposal.proposedState) {
    const app = (data.applications || []).find(
      (item) => item.id === proposal.applicationId,
    );
    if (app) {
      app.state = proposal.proposedState;
      app.updatedAt = now.toISOString();
    }
  }
  return { ok: true, proposal };
}

export function normalizeFunnelStage(state = "") {
  const value = String(state).toLowerCase();
  if (["new", "saved", "queued"].includes(value)) return "saved";
  if (["applied", "submitted"].includes(value)) return "applied";
  if (["received", "acknowledged"].includes(value)) return "received";
  if (["assessment", "oa", "test"].includes(value)) return "assessment";
  if (["interview", "interviewing"].includes(value)) return "interview";
  if (["offer", "offered"].includes(value)) return "offer";
  if (["rejected", "declined", "closed", "withdrawn"].includes(value))
    return "closed";
  return "saved";
}

export function dedupeTracker(applications = []) {
  const seen = new Map();
  const duplicates = [];
  for (const app of applications) {
    const key = `${String(app.company || "").toLowerCase()}|${String(app.role || app.title || "").toLowerCase()}`;
    if (seen.has(key))
      duplicates.push({ keep: seen.get(key).id, duplicate: app.id, key });
    else seen.set(key, app);
  }
  return { unique: [...seen.values()], duplicates };
}

/** Follow-up cadence calculator + reminders. */
export function followUpCadence({
  applications = [],
  settings = {},
  now = new Date(),
} = {}) {
  const cadenceDays = Array.isArray(settings.followUpDays)
    ? settings.followUpDays
    : [7, 14];
  const reminders = [];
  for (const app of applications) {
    if (!app.appliedAt) continue;
    const stage = normalizeFunnelStage(app.state);
    if (!["applied", "received"].includes(stage)) continue;
    const applied = new Date(app.appliedAt);
    const days = Math.floor((now - applied) / 86_400_000);
    const sent = Number(app.followUpsSent || 0);
    const due = cadenceDays[sent];
    if (due === undefined) continue;
    if (days >= due)
      reminders.push({
        applicationId: app.id,
        company: app.company || "",
        role: app.role || app.title || "",
        daysSinceApplied: days,
        followUpNumber: sent + 1,
        dueOn: new Date(applied.getTime() + due * 86_400_000).toISOString(),
        status: "due",
      });
  }
  return reminders;
}

export function closeStale({
  applications = [],
  staleDays = 45,
  now = new Date(),
} = {}) {
  const closed = [];
  for (const app of applications) {
    if (!app.appliedAt) continue;
    const stage = normalizeFunnelStage(app.state);
    if (!["applied", "received", "assessment", "interview"].includes(stage))
      continue;
    const days = Math.floor((now - new Date(app.appliedAt)) / 86_400_000);
    if (days >= staleDays) {
      app.previousState = app.state;
      app.state = "closed";
      app.closedReason = `stale_${staleDays}_days`;
      app.closedAt = now.toISOString();
      closed.push(app);
    }
  }
  return closed;
}

export function trackerStats({ applications = [], now = new Date() } = {}) {
  const funnel = {};
  const bySource = {};
  const rejectionLatencies = [];
  for (const app of applications) {
    const stage = normalizeFunnelStage(app.state);
    funnel[stage] = (funnel[stage] || 0) + 1;
    const source = app.source || app.job?.source || "unknown";
    bySource[source] = bySource[source] || { total: 0, positive: 0 };
    bySource[source].total += 1;
    if (["received", "assessment", "interview", "offer"].includes(stage))
      bySource[source].positive += 1;
    if (stage === "closed" && app.appliedAt && app.closedAt) {
      rejectionLatencies.push(
        Math.max(
          0,
          Math.round(
            (new Date(app.closedAt) - new Date(app.appliedAt)) / 86_400_000,
          ),
        ),
      );
    }
  }
  const applied = applications.filter((app) => app.appliedAt);
  const avgPerWeek = applied.length
    ? Number(
        (
          applied.length /
          Math.max(
            1,
            (now -
              new Date(
                Math.min(...applied.map((app) => new Date(app.appliedAt))),
              )) /
              (7 * 86_400_000),
          )
        ).toFixed(2),
      )
    : 0;
  return {
    funnel,
    bySource: Object.fromEntries(
      Object.entries(bySource).map(([key, value]) => [
        key,
        {
          ...value,
          rate: value.total
            ? Math.round((value.positive / value.total) * 100)
            : 0,
        },
      ]),
    ),
    velocity: { applied: applied.length, avgPerWeek },
    rejectionLatencyDays: rejectionLatencies.length
      ? Math.round(
          rejectionLatencies.reduce((a, b) => a + b, 0) /
            rejectionLatencies.length,
        )
      : null,
    generatedAt: now.toISOString(),
  };
}

export function analyzePatterns({ applications = [], jobs = [] } = {}) {
  const jobById = new Map(jobs.map((job) => [job.id, job]));
  const groups = {
    source: {},
    ats: {},
    resume: {},
    scoreBand: {},
    companySize: {},
  };
  const bump = (bucket, key, positive) => {
    groups[bucket][key] = groups[bucket][key] || { total: 0, positive: 0 };
    groups[bucket][key].total += 1;
    if (positive) groups[bucket][key].positive += 1;
  };
  for (const app of applications) {
    const job = jobById.get(app.jobId) || app.job || {};
    const stage = normalizeFunnelStage(app.state);
    const positive = ["received", "assessment", "interview", "offer"].includes(
      stage,
    );
    const score = Number(app.score ?? job.score ?? 0);
    bump("source", app.source || job.source || "unknown", positive);
    bump("ats", job.ats || job.provider || "unknown", positive);
    bump(
      "resume",
      app.resumeFamily || app.resumeVariant || "default",
      positive,
    );
    bump(
      "scoreBand",
      score >= 80 ? "80-100" : score >= 60 ? "60-79" : "<60",
      positive,
    );
    bump(
      "companySize",
      app.companySize || job.companySize || "unknown",
      positive,
    );
  }
  const result = {};
  for (const [bucket, values] of Object.entries(groups))
    result[bucket] = Object.entries(values).map(([key, value]) => ({
      key,
      ...value,
      rate: value.total ? Math.round((value.positive / value.total) * 100) : 0,
    }));
  return result;
}

export function weeklyDigest({ data = {}, now = new Date() } = {}) {
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
  const applications = data.applications || [];
  const jobs = data.jobs || [];
  const newJobs = jobs.filter(
    (job) => job.firstSeenAt && new Date(job.firstSeenAt) >= weekAgo,
  ).length;
  const applied = applications.filter(
    (app) => app.appliedAt && new Date(app.appliedAt) >= weekAgo,
  ).length;
  const replies = (data.replyProposals || []).filter(
    (item) => item.createdAt && new Date(item.createdAt) >= weekAgo,
  ).length;
  const interviews = applications.filter(
    (app) => normalizeFunnelStage(app.state) === "interview",
  ).length;
  const dueFollowUps = followUpCadence({ applications, now }).length;
  const stats = trackerStats({ applications, now });
  return {
    generatedAt: now.toISOString(),
    periodStart: weekAgo.toISOString(),
    newJobs,
    applied,
    replies,
    interviews,
    dueFollowUps,
    funnel: stats.funnel,
    bySource: stats.bySource,
    patterns: analyzePatterns({ applications, jobs }),
  };
}

export function renderWeeklyHtml(digest = {}) {
  const esc = (value) =>
    String(value ?? "").replace(
      /[&<>"]/g,
      (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch],
    );
  const funnelRows = Object.entries(digest.funnel || {})
    .map(
      ([stage, count]) =>
        `<tr><td>${esc(stage)}</td><td>${esc(count)}</td></tr>`,
    )
    .join("");
  const sourceRows = Object.entries(digest.bySource || {})
    .map(
      ([source, value]) =>
        `<tr><td>${esc(source)}</td><td>${esc(value.total)}</td><td>${esc(value.rate)}%</td></tr>`,
    )
    .join("");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Northstar weekly digest</title>
<style>body{font-family:system-ui,sans-serif;max-width:760px;margin:2rem auto;padding:0 1rem;color:#1c2430}table{border-collapse:collapse;width:100%;margin:1rem 0}td,th{border:1px solid #d5dbe3;padding:.4rem .6rem;text-align:left}h1{font-size:1.4rem}.cards{display:flex;gap:1rem;flex-wrap:wrap}.card{border:1px solid #d5dbe3;border-radius:8px;padding:.8rem 1rem;min-width:120px}</style>
</head><body>
<h1>Northstar weekly digest</h1>
<p>Generated ${esc(digest.generatedAt)} (UTC). Times shown in Asia/Kolkata in the app.</p>
<div class="cards"><div class="card"><strong>${esc(digest.newJobs)}</strong><br>new jobs</div><div class="card"><strong>${esc(digest.applied)}</strong><br>applied</div><div class="card"><strong>${esc(digest.replies)}</strong><br>replies</div><div class="card"><strong>${esc(digest.interviews)}</strong><br>interviews</div><div class="card"><strong>${esc(digest.dueFollowUps)}</strong><br>follow-ups due</div></div>
<h2>Funnel</h2><table><tr><th>Stage</th><th>Count</th></tr>${funnelRows}</table>
<h2>By source</h2><table><tr><th>Source</th><th>Total</th><th>Positive rate</th></tr>${sourceRows}</table>
<p>Advisory only. No messages are sent automatically.</p>
</body></html>`;
}

/** Parse LinkedIn Connections.csv (skips the "Notes:" preamble). */
export function parseLinkedInCsv(csv = "") {
  const lines = String(csv || "")
    .replace(/\r/g, "")
    .split("\n");
  const headerIndex = lines.findIndex(
    (line) => /first name/i.test(line) && /company/i.test(line),
  );
  if (headerIndex < 0) return [];
  const parseLine = (line) => {
    const cells = [];
    let current = "";
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else quoted = !quoted;
      } else if (ch === "," && !quoted) {
        cells.push(current);
        current = "";
      } else current += ch;
    }
    cells.push(current);
    return cells.map((cell) => cell.trim());
  };
  const header = parseLine(lines[headerIndex]).map((cell) =>
    cell.toLowerCase(),
  );
  const index = (name) => header.findIndex((cell) => cell === name);
  const rows = [];
  for (const line of lines.slice(headerIndex + 1)) {
    if (!line.trim()) continue;
    const cells = parseLine(line);
    const get = (name) => cells[index(name)] || "";
    const row = {
      firstName: get("first name"),
      lastName: get("last name"),
      company: get("company"),
      position: get("position"),
      connectedOn: get("connected on"),
    };
    if (row.firstName || row.company) rows.push(row);
  }
  return rows;
}

function normalizeCompany(value = "") {
  return String(value)
    .toLowerCase()
    .replace(
      /\b(technologies|technology|tech|labs|solutions|services|india|pvt|private|ltd|limited|inc|llc|corp|corporation|company)\b/g,
      " ",
    )
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Match imported connections to target companies/jobs. Never messages anyone. */
export function matchConnections({
  connections = [],
  companies = [],
  jobs = [],
} = {}) {
  const targets = [
    ...new Set(
      [
        ...companies.map((item) =>
          typeof item === "string" ? item : item.company || item.name || "",
        ),
        ...jobs.map((job) => job.company || ""),
      ].filter(Boolean),
    ),
  ];
  const results = [];
  for (const target of targets) {
    const normalized = normalizeCompany(target);
    if (!normalized) continue;
    const people = connections.filter((person) => {
      const company = normalizeCompany(person.company);
      if (!company) return false;
      return (
        company === normalized ||
        company.includes(normalized) ||
        normalized.includes(company)
      );
    });
    if (people.length)
      results.push({
        company: target,
        count: people.length,
        people: people.map((person) => ({
          name: `${person.firstName} ${person.lastName}`.trim(),
          position: person.position,
          connectedOn: person.connectedOn,
        })),
        message: `You know ${people.length} ${people.length === 1 ? "person" : "people"} at ${target}`,
        autoMessage: false,
      });
  }
  return results;
}

/** Outreach drafts: draft-only, grounded in confirmed facts. */
export function draftOutreach({
  kind = "referral",
  contact = {},
  job = {},
  profile = {},
} = {}) {
  const name = contact.name || "there";
  const company = job.company || "your company";
  const role = job.title || "the role";
  const skills =
    (profile.skills || []).slice(0, 3).join(", ") || "my background";
  const templates = {
    referral: `Hi ${name},\n\nI saw the ${role} opening at ${company} and I am applying. My background in ${skills} lines up with the role. Would you be comfortable referring me or sharing a quick pointer?\n\nThanks,\n${profile.name || ""}`,
    recruiter: `Hi ${name},\n\nThanks for reaching out about the ${role} role at ${company}. I am interested and would like to learn more about the team and scope. My experience includes ${skills}.\n\nBest,\n${profile.name || ""}`,
    founder: `Hi ${name},\n\nI have been following ${company} and noticed the ${role} opening. I work with ${skills} and would love to help with the problems the role owns. Open to a short chat?\n\nBest,\n${profile.name || ""}`,
    follow_up: `Hi ${name},\n\nFollowing up on my application for the ${role} role at ${company}. I remain interested and am happy to share anything else useful.\n\nThanks,\n${profile.name || ""}`,
  };
  return {
    kind,
    draftOnly: true,
    sent: false,
    requiresApproval: true,
    subject: `${kind === "follow_up" ? "Following up" : "Interest in"} ${role} at ${company}`,
    body: templates[kind] || templates.referral,
  };
}

/** Gambit lane: evidenced need from owner-approved public pages -> draft pitch + CV + letter. */
export function gambitLane({
  company = "",
  role = "",
  publicPages = [],
  profile = {},
} = {}) {
  const evidence = publicPages
    .filter((page) => page && page.url && page.text)
    .map((page) => ({
      url: page.url,
      need:
        String(page.text)
          .split(/\r?\n/)
          .find((line) =>
            /\b(need|hiring|building|launch|scale|problem|challenge)\b/i.test(
              line,
            ),
          )
          ?.trim()
          .slice(0, 200) || String(page.text).slice(0, 160),
    }));
  const skills = (profile.skills || []).slice(0, 4).join(", ");
  return {
    company,
    role,
    draftOnly: true,
    requiresApproval: true,
    evidence,
    pitch: `I noticed ${company} is working on: ${evidence.map((item) => item.need).join("; ") || "public roadmap items"}. I can help as ${role || "an engineer"} with ${skills}.`,
    cv: {
      family: "default",
      highlights: (profile.experience || []).slice(0, 3),
    },
    coverLetter: `Hi ${company} team,\n\nI have been following your public updates${evidence.length ? ` (${evidence.map((item) => item.url).join(", ")})` : ""}. ${evidence.length ? `The need around "${evidence[0].need}" stood out to me.` : ""} My work with ${skills} could help here. I would welcome a conversation about the ${role || "role"}.\n\nBest,\n${profile.name || ""}`,
  };
}

/** Interview suite: stage prep, time-blocked plan, practice feedback, debrief, red flags. */
export function interviewPrepPlan({
  stage = "technical",
  job = {},
  profile: _profile = {},
  now = new Date(),
} = {}) {
  const blocks = {
    screen: [
      "Research the company and role (20 min)",
      "Prepare 3 grounded stories from the story bank (25 min)",
      "Practice the 'tell me about yourself' answer (15 min)",
    ],
    technical: [
      "Review core skills from the JD (40 min)",
      "Solve 2 timed problems aloud (50 min)",
      "Prepare questions about the team and codebase (15 min)",
    ],
    system_design: [
      "Review scalability basics (30 min)",
      "Walk through one project architecture from the profile (30 min)",
      "Practice trade-off explanations (30 min)",
    ],
    hr: [
      "Prepare salary expectations with the pay floor (20 min)",
      "Prepare notice period and work authorization answers (15 min)",
      "Prepare 3 questions for the recruiter (10 min)",
    ],
    manager: [
      "Prepare leadership stories with evidence (30 min)",
      "Prepare questions about team goals (20 min)",
    ],
  };
  const plan = (blocks[stage] || blocks.technical).map((task, index) => ({
    order: index + 1,
    task,
    startOffsetMinutes: index * 45,
    durationMinutes: 45,
  }));
  return {
    stage,
    jobId: job.id || null,
    company: job.company || "",
    role: job.title || "",
    plan,
    totalMinutes: plan.length * 45,
    generatedAt: now.toISOString(),
    groundedInProfile: true,
  };
}

export function evaluatePractice({
  question = "",
  answer = "",
  job = {},
  profile = {},
} = {}) {
  const text = String(answer || "");
  const feedback = [];
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words < 40)
    feedback.push(
      "Add more detail: aim for 60-120 words with a concrete example.",
    );
  if (!/\b(i|my|we)\b/i.test(text))
    feedback.push("Use first person and say what you personally did.");
  if (!/\d/.test(text))
    feedback.push("Add a verified number from your story bank if one exists.");
  const jd = `${job.title || ""} ${job.description || ""}`.toLowerCase();
  const overlap = (profile.skills || []).filter(
    (skill) =>
      text.toLowerCase().includes(String(skill).toLowerCase()) &&
      jd.includes(String(skill).toLowerCase()),
  );
  if (!overlap.length && jd)
    feedback.push(
      "Mention a skill from the JD that you have confirmed in your profile.",
    );
  return {
    question,
    words,
    score: Math.max(0, 100 - feedback.length * 15),
    feedback,
    matchedSkills: overlap,
  };
}

export function interviewDebrief({ interview = {}, notes = "" } = {}) {
  const text = String(notes || "");
  return {
    interviewId: interview.id || null,
    stage: interview.stage || "unknown",
    notes: text,
    wentWell: /went well|good|strong|clear/i.test(text)
      ? "Captured positive signals in notes."
      : "Add what went well.",
    improve: /stuck|unclear|missed|nervous/i.test(text)
      ? "Review the weak area and practice one more answer."
      : "Note one area to sharpen.",
    nextStep: /next round|follow up|recruiter/i.test(text)
      ? "Send a short thank-you note (draft only)."
      : "Wait for the recruiter update and set a follow-up reminder.",
    createdAt: new Date().toISOString(),
  };
}

export function companyRedFlags({ company = "", publicSources = [] } = {}) {
  const flags = [];
  const text = publicSources
    .map((item) => (typeof item === "string" ? item : item.text || ""))
    .join("\n");
  if (/\b(layoffs?|lay off|redundanc)/i.test(text))
    flags.push({ type: "layoffs", detail: "Public sources mention layoffs." });
  if (/\b(unpaid|no salary|equity only|deferred salary)\b/i.test(text))
    flags.push({
      type: "unpaid",
      detail: "Public sources mention unpaid or deferred pay.",
    });
  if (/\b(overtime|burnout|toxic|attrition)\b/i.test(text))
    flags.push({
      type: "culture",
      detail: "Public sources mention culture concerns.",
    });
  if (/\b(lawsuit|investigation|fraud|non[- ]compliance)\b/i.test(text))
    flags.push({
      type: "legal",
      detail: "Public sources mention legal or compliance issues.",
    });
  return {
    company,
    flags,
    sourcesReviewed: publicSources.length,
    advisoryOnly: true,
  };
}

/** Offer tools: clause walk, salary gap, total comp, negotiation draft. Not legal advice. */
export function walkOfferClauses({ offerText = "" } = {}) {
  const text = String(offerText || "");
  const clauses = [
    {
      name: "base_salary",
      pattern: /\b(base salary|fixed pay|ctc|annual salary)\b/i,
    },
    {
      name: "variable_pay",
      pattern: /\b(bonus|variable|incentive|commission)\b/i,
    },
    { name: "equity", pattern: /\b(esop|equity|stock options|rsu)\b/i },
    { name: "joining_bonus", pattern: /\b(joining bonus|sign[- ]on)\b/i },
    { name: "notice_period", pattern: /\bnotice period\b/i },
    { name: "probation", pattern: /\bprobation\b/i },
    { name: "bond", pattern: /\b(bond|service agreement|minimum service)\b/i },
    { name: "non_compete", pattern: /\b(non[- ]compete|non[- ]solicit)\b/i },
    { name: "clawback", pattern: /\b(clawback|recovery|repay)\b/i },
    {
      name: "work_location",
      pattern: /\b(remote|hybrid|work from office|relocation)\b/i,
    },
  ];
  return {
    disclaimer:
      "Not legal advice. Review with a qualified professional before signing.",
    clauses: clauses.map((clause) => ({
      name: clause.name,
      present: clause.pattern.test(text),
    })),
    missing: clauses
      .filter((clause) => !clause.pattern.test(text))
      .map((clause) => clause.name),
  };
}

export function salaryGap({ offerCtc = 0, floor = 0, currency = "INR" } = {}) {
  const gap = Number(offerCtc) - Number(floor);
  return {
    currency,
    offerCtc: Number(offerCtc),
    floor: Number(floor),
    gap,
    percent: floor ? Math.round((gap / floor) * 100) : 0,
    status: gap >= 0 ? "meets_floor" : "below_floor",
  };
}

export function totalComp({
  base = 0,
  bonus = 0,
  equity = 0,
  joiningBonus = 0,
  currency = "INR",
} = {}) {
  const total =
    Number(base) + Number(bonus) + Number(equity) + Number(joiningBonus);
  return {
    currency,
    base: Number(base),
    bonus: Number(bonus),
    equity: Number(equity),
    joiningBonus: Number(joiningBonus),
    total,
  };
}

export function negotiationDraft({
  company = "",
  role = "",
  offer = {},
  target = 0,
  currency = "INR",
  profile = {},
} = {}) {
  return {
    draftOnly: true,
    sent: false,
    requiresApproval: true,
    subject: `Offer discussion: ${role} at ${company}`,
    body: `Hi,\n\nThank you for the offer for ${role} at ${company}. I am excited about the team. Based on my confirmed experience and the market range, I would like to discuss a base of ${currency} ${Number(target).toLocaleString("en-IN")} (current offer: ${currency} ${Number(offer.base || offer.ctc || 0).toLocaleString("en-IN")}). I am confident I can contribute quickly.\n\nBest,\n${profile.name || ""}`,
  };
}

/** Upskill: skill-gap heatmap from tracked/ranked jobs + study plan blocks. */
export function upskillHeatmap({ jobs = [], profile = {} } = {}) {
  const known = new Set(
    (profile.skills || []).map((skill) => String(skill).toLowerCase()),
  );
  const counts = new Map();
  for (const job of jobs) {
    const text = `${job.title || ""} ${job.description || ""}`.toLowerCase();
    for (const skill of [
      "python",
      "java",
      "javascript",
      "typescript",
      "react",
      "node",
      "sql",
      "docker",
      "kubernetes",
      "aws",
      "fastapi",
      "django",
      "spring",
      "pytorch",
      "machine learning",
      "system design",
      "dsa",
      "go",
      "rust",
      "c++",
    ]) {
      if (text.includes(skill)) counts.set(skill, (counts.get(skill) || 0) + 1);
    }
  }
  const total = jobs.length || 1;
  const heatmap = [...counts.entries()]
    .map(([skill, count]) => ({
      skill,
      jobs: count,
      demandPercent: Math.round((count / total) * 100),
      have: known.has(skill),
      gap: !known.has(skill),
      heat:
        count / total >= 0.5 ? "hot" : count / total >= 0.25 ? "warm" : "low",
    }))
    .sort((a, b) => b.jobs - a.jobs);
  const studyPlan = heatmap
    .filter(
      (item) => item.gap && item.jobs >= Math.max(2, Math.ceil(total * 0.2)),
    )
    .slice(0, 4)
    .map((item, index) => ({
      skill: item.skill,
      week: index + 1,
      blocks: [
        { day: "Mon", minutes: 45, task: `Learn ${item.skill} basics` },
        {
          day: "Wed",
          minutes: 45,
          task: `Build a small ${item.skill} exercise`,
        },
        {
          day: "Sat",
          minutes: 60,
          task: `Add ${item.skill} evidence to a project or story`,
        },
      ],
    }));
  return { heatmap, studyPlan, totalJobs: jobs.length };
}
