import {
  buildCalendarEvent,
  upsertCalendarEvent,
} from "../calendar/events.mjs";
import { appendAudit } from "../core/audit.mjs";

export const MAIL_CATEGORIES = Object.freeze([
  "application_received",
  "assessment_oa",
  "interview_invite",
  "rejection",
  "offer",
  "recruiter_outreach",
  "referral_reply",
  "other",
]);

const RULES = [
  {
    category: "offer",
    patterns: [
      /\bjob offer\b/i,
      /\boffer letter\b/i,
      /\boffer of employment\b/i,
    ],
  },
  {
    category: "assessment_oa",
    patterns: [
      /\b(online assessment|coding test|coding challenge|hackerrank|codility|take[- ]home)\b/i,
      /\bassessment\b.*\b(link|invite|scheduled)\b/i,
    ],
  },
  {
    category: "interview_invite",
    patterns: [
      /\b(interview invite|invite you (to|for) (an )?interview|schedule (an )?interview|interview confirmation)\b/i,
      /\binterview\b.*\b(scheduled|on|at|confirm)\b/i,
    ],
  },
  {
    category: "rejection",
    patterns: [
      /\b(regret to inform|not move forward|not selected|unfortunately.*(decline|reject)|application.*unsuccessful)\b/i,
      /\bdecided to (move forward with other|pursue other)\b/i,
    ],
  },
  {
    category: "application_received",
    patterns: [
      /\b(thank you for applying|application received|we received your application|thanks for your interest)\b/i,
    ],
  },
  {
    category: "recruiter_outreach",
    patterns: [
      /\b(recruiter|talent acquisition|sourcing)\b.*\b(opportunity|role|position|reach out)\b/i,
      /\bopportunity\b.*\b(role|position)\b/i,
    ],
  },
  {
    category: "referral_reply",
    patterns: [/\breferral\b/i, /\breferred\b/i],
  },
];

const STATUS_BY_CATEGORY = {
  application_received: "tracking",
  assessment_oa: "tracking",
  interview_invite: "interview",
  rejection: "rejected_by_employer",
  offer: "offer",
  recruiter_outreach: "tracking",
  referral_reply: "tracking",
};

export function extractLinks(text = "") {
  return [
    ...new Set(
      (String(text).match(/https?:\/\/[^\s)>,]+/g) || [])
        .map((url) => url.replace(/[.,;]+$/, ""))
        .slice(0, 20),
    ),
  ];
}

const TIMEZONE_OFFSETS = {
  UTC: 0,
  GMT: 0,
  IST: 330,
  BST: 60,
  CET: 60,
  CEST: 120,
  EST: -300,
  EDT: -240,
  CST: -360,
  CDT: -300,
  PST: -480,
  PDT: -420,
  SGT: 480,
  JST: 540,
  AEST: 600,
};

function buildDate(year, monthIndex, day, hour = 9, minute = 0, tz = "UTC") {
  const offset = TIMEZONE_OFFSETS[String(tz || "UTC").toUpperCase()] ?? 0;
  const date = new Date(
    Date.UTC(year, monthIndex, day, hour, minute) - offset * 60_000,
  );
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function extractDates(text = "") {
  const dates = [];
  const value = String(text);
  const iso =
    value.match(
      /\b(20\d{2})-(\d{2})-(\d{2})(?:[T\s]+(?:at\s+)?(\d{1,2}):(\d{2})\s*(am|pm)?)?(?:\s*([A-Z]{2,4})\b)?/g,
    ) || [];
  for (const raw of iso) {
    const match = raw.match(
      /^(20\d{2})-(\d{2})-(\d{2})(?:[T\s]+(?:at\s+)?(\d{1,2}):(\d{2})\s*(am|pm)?)?(?:\s*([A-Z]{2,4}))?/,
    );
    if (!match) continue;
    const [, year, month, day, hour, minute, ampm, tz] = match;
    let hours = hour ? Number(hour) : 9;
    if (ampm && /pm/i.test(ampm) && hours < 12) hours += 12;
    if (ampm && /am/i.test(ampm) && hours === 12) hours = 0;
    const built = buildDate(
      Number(year),
      Number(month) - 1,
      Number(day),
      hours,
      Number(minute || 0),
      tz,
    );
    if (built) dates.push(built);
  }
  const monthNames = "(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*";
  const patterns = [
    new RegExp(
      `\\b(\\d{1,2})\\s+${monthNames}\\s+(20\\d{2})\\b(?:[,\\s]+(?:at\\s+)?(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?)?(?:\\s*([A-Z]{2,4})\\b)?`,
      "gi",
    ),
    new RegExp(
      `\\b${monthNames}\\s+(\\d{1,2}),?\\s+(20\\d{2})\\b(?:[,\\s]+(?:at\\s+)?(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?)?(?:\\s*([A-Z]{2,4})\\b)?`,
      "gi",
    ),
  ];
  const monthList = [
    "jan",
    "feb",
    "mar",
    "apr",
    "may",
    "jun",
    "jul",
    "aug",
    "sep",
    "oct",
    "nov",
    "dec",
  ];
  for (const [index, pattern] of patterns.entries()) {
    let match;
    while ((match = pattern.exec(value)) && dates.length < 20) {
      const parts =
        index === 0
          ? {
              day: match[1],
              month: match[2],
              year: match[3],
              hour: match[4],
              minute: match[5],
              ampm: match[6],
              tz: match[7],
            }
          : {
              month: match[1],
              day: match[2],
              year: match[3],
              hour: match[4],
              minute: match[5],
              ampm: match[6],
              tz: match[7],
            };
      const monthIndex = monthList.findIndex((name) =>
        parts.month.toLowerCase().startsWith(name),
      );
      if (monthIndex < 0) continue;
      let hours = parts.hour ? Number(parts.hour) : 9;
      if (parts.ampm && /pm/i.test(parts.ampm) && hours < 12) hours += 12;
      if (parts.ampm && /am/i.test(parts.ampm) && hours === 12) hours = 0;
      const built = buildDate(
        Number(parts.year),
        monthIndex,
        Number(parts.day),
        hours,
        Number(parts.minute || 0),
        parts.tz,
      );
      if (built) dates.push(built);
    }
  }
  return [...new Set(dates)].slice(0, 20);
}

export function extractDurationMinutes(text = "") {
  const value = String(text);
  const hourMatch = value.match(/\b(\d+(?:\.\d+)?)\s*(?:hour|hr)s?\b/i);
  if (hourMatch) return Math.round(Number(hourMatch[1]) * 60);
  const minMatch = value.match(/\b(\d{2,3})\s*(?:min|minute)s?\b/i);
  if (minMatch) return Number(minMatch[1]);
  return null;
}

export function classifyMailRules({ subject = "", body = "" } = {}) {
  const haystack = `${subject}\n${body}`;
  for (const rule of RULES) {
    if (rule.patterns.some((pattern) => pattern.test(haystack)))
      return { category: rule.category, confidence: 0.9, source: "rules" };
  }
  return { category: "other", confidence: 0.2, source: "rules" };
}

export async function classifyMail({
  subject = "",
  body = "",
  llmFallback = null,
} = {}) {
  const ruled = classifyMailRules({ subject, body });
  if (ruled.category !== "other" || typeof llmFallback !== "function")
    return ruled;
  try {
    const result = await llmFallback({ subject, body });
    if (result && MAIL_CATEGORIES.includes(result.category))
      return {
        category: result.category,
        confidence: Math.max(0, Math.min(1, Number(result.confidence) || 0.5)),
        source: "llm",
      };
  } catch {
    // Fall through to the rules result.
  }
  return ruled;
}

export function matchApplication(data, message = {}) {
  const applications = data.applications || [];
  const haystack =
    `${message.subject || ""}\n${message.body || ""}\n${message.snippet || ""}\n${message.from || ""}`.toLowerCase();
  let best = null;
  let bestScore = 0;
  for (const app of applications) {
    const job = (data.jobs || []).find((item) => item.id === app.jobId) || app;
    const company = String(app.company || job.company || "").toLowerCase();
    const title = String(app.jobTitle || job.title || "").toLowerCase();
    let score = 0;
    if (company && haystack.includes(company)) score += 2;
    if (title && haystack.includes(title)) score += 2;
    if (
      Array.isArray(message.threadIds) &&
      message.threadIds.includes(app.emailThreadId)
    )
      score += 2;
    if (
      app.emailThreadId &&
      message.threadId &&
      app.emailThreadId === message.threadId
    )
      score += 3;
    if (score > bestScore) {
      best = app;
      bestScore = score;
    }
  }
  return bestScore >= 2
    ? { application: best, score: bestScore }
    : { application: null, score: 0 };
}

/**
 * Process one mail message: classify, match to application, update status (if
 * high confidence and toggle on), create/dedupe calendar events for
 * interviews and assessments. Suggestions are queued when confidence is low.
 */
export async function processMailMessage({
  data,
  message = {},
  llmFallback = null,
  now = new Date(),
  autoApply = true,
} = {}) {
  const classification = await classifyMail({
    subject: message.subject,
    body: message.body || message.snippet,
    llmFallback,
  });
  const links = extractLinks(`${message.body || ""} ${message.snippet || ""}`);
  const dates = extractDates(
    `${message.body || ""} ${message.snippet || ""}`,
    now,
  );
  const durationMinutes = extractDurationMinutes(
    message.body || message.snippet || "",
  );
  const enriched = {
    ...classification,
    links,
    dates,
    date: dates[0] || null,
    durationMinutes,
  };
  const match = matchApplication(data, message);
  if (!Array.isArray(data.mailMessages)) data.mailMessages = [];
  const record = {
    id: message.id || message.messageId || `mail-${now.getTime()}`,
    threadId: message.threadId || null,
    messageId: message.messageId || null,
    from: message.from || "",
    subject: message.subject || "",
    snippet: String(message.snippet || message.body || "").slice(0, 500),
    receivedAt: message.receivedAt || now.toISOString(),
    category: classification.category,
    confidence: classification.confidence,
    source: classification.source,
    applicationId: match.application?.id || null,
    links,
    dates,
    durationMinutes,
    processedAt: now.toISOString(),
  };
  const existingIndex = data.mailMessages.findIndex(
    (item) => item.id === record.id,
  );
  if (existingIndex >= 0) data.mailMessages[existingIndex] = record;
  else data.mailMessages.push(record);

  let statusUpdated = false;
  let suggestion = null;
  const targetStatus = STATUS_BY_CATEGORY[classification.category];
  if (match.application && targetStatus) {
    const highConfidence =
      (classification.confidence >= 0.8 &&
        ["rules"].includes(classification.source)) ||
      classification.confidence >= 0.85;
    const autoEligible =
      autoApply &&
      highConfidence &&
      ["tracking", "interview"].includes(targetStatus);
    if (autoEligible) {
      match.application.previousState = match.application.state;
      match.application.state = targetStatus;
      match.application.emailThreadId ||= message.threadId || null;
      match.application.statusUpdatedAt = now.toISOString();
      match.application.statusSource = `mail:${classification.category}`;
      statusUpdated = true;
      record.appliedStatus = targetStatus;
      appendAudit(data, {
        actor: "agent",
        action: "mail_status_applied",
        entityType: "application",
        entityId: match.application.id,
        details: { category: classification.category, status: targetStatus },
      });
    } else {
      suggestion = {
        applicationId: match.application.id,
        suggestedStatus: targetStatus,
        category: classification.category,
        confidence: classification.confidence,
        messageId: record.id,
      };
      if (!Array.isArray(data.mailSuggestions)) data.mailSuggestions = [];
      data.mailSuggestions.push(suggestion);
    }
  }
  let calendar = null;
  if (
    match.application &&
    ["interview_invite", "assessment_oa"].includes(classification.category)
  ) {
    const event = buildCalendarEvent({
      application: {
        ...match.application,
        company:
          match.application.company ||
          (data.jobs || []).find((job) => job.id === match.application.jobId)
            ?.company,
        jobTitle:
          match.application.jobTitle ||
          (data.jobs || []).find((job) => job.id === match.application.jobId)
            ?.title,
      },
      message,
      classification: enriched,
      now,
    });
    calendar = upsertCalendarEvent({ data, event, now });
    appendAudit(data, {
      actor: "agent",
      action: "calendar_event_created",
      entityType: "calendar",
      entityId: calendar.event.id,
      details: { category: classification.category, dedupe: calendar.action },
    });
  }
  return {
    classification: enriched,
    record,
    match: match.application ? { id: match.application.id } : null,
    statusUpdated,
    suggestion,
    calendar,
  };
}

export { STATUS_BY_CATEGORY };
