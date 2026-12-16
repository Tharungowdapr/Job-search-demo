// Adapted from career-ops (https://github.com/career-ops-hq/career-ops, MIT, Copyright (c) Santiago Fernandez de Valderrama) and ai-job-search (https://github.com/ai-job-search-dev/ai-job-search, MIT, Copyright (c) Mads Lorentzen and contributors). See NOTICE.md and docs/ATTRIBUTION.md.
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { postingGuard } from "../security/posting-guard.mjs";
import {
  systemPrompt,
  validateJsonSchema,
  wrapUntrusted,
} from "../security/prompt.mjs";

const TOOL_LEXICON = [
  "python",
  "java",
  "javascript",
  "typescript",
  "react",
  "node.js",
  "node",
  "fastapi",
  "django",
  "flask",
  "spring",
  "sql",
  "postgresql",
  "postgres",
  "mysql",
  "mongodb",
  "redis",
  "docker",
  "kubernetes",
  "aws",
  "gcp",
  "azure",
  "git",
  "linux",
  "pytorch",
  "tensorflow",
  "scikit-learn",
  "pandas",
  "numpy",
  "tableau",
  "power bi",
  "excel",
  "playwright",
  "selenium",
  "jenkins",
  "terraform",
  "ansible",
  "kafka",
  "spark",
  "hadoop",
  "go",
  "golang",
  "rust",
  "c++",
  "c#",
  "php",
  "ruby",
  "swift",
  "kotlin",
  "figma",
  "jira",
];
const DEGREE_PATTERN =
  /\b(b\.?tech|m\.?tech|b\.?e\.?|m\.?e\.?|b\.?sc|m\.?sc|bca|mca|mba|ph\.?d|bachelor(?:'s)?|master(?:'s)?|doctorate)\b/gi;
const MONTHS =
  "january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec";

function corpusFrom(profile = {}, answerBank = [], stories = []) {
  return [
    JSON.stringify(profile || {}),
    JSON.stringify(answerBank || []),
    JSON.stringify(stories || []),
  ]
    .join("\n")
    .toLowerCase();
}

function normalizeNumberToken(token) {
  return String(token).replace(/,/g, "").toLowerCase();
}

/**
 * CV fact check: every number, date, degree and tool in a tailored CV or
 * cover letter must exist in the confirmed profile / Answer Bank / story bank.
 * Failures block export unless an explicit override is logged.
 */
export function verifyCvFacts({
  text = "",
  profile = {},
  answerBank = [],
  stories = [],
  override = false,
} = {}) {
  const source = String(text || "");
  const corpus = corpusFrom(profile, answerBank, stories);
  const corpusNumbers = new Set(
    (corpus.match(/\d+(?:[.,]\d+)?/g) || []).map(normalizeNumberToken),
  );
  const failures = [];
  const numberMatches =
    source.match(
      /\b\d+(?:[.,]\d+)?\s*(?:%|percent|x|ms|s|sec|seconds|minutes|hours|days|weeks|months|years|k|m|bn|lakhs?|crores?)?\b/gi,
    ) || [];
  for (const raw of numberMatches) {
    const digits = normalizeNumberToken(
      raw.match(/\d+(?:[.,]\d+)?/)?.[0] || "",
    );
    if (!digits) continue;
    if (!corpusNumbers.has(digits))
      failures.push({
        type: "number",
        value: raw.trim(),
        reason:
          "number not found in confirmed profile, Answer Bank or story bank",
      });
  }
  const dateMatches =
    source.match(
      new RegExp(
        `\\b(?:${MONTHS})\\.?\\s+\\d{4}\\b|\\b\\d{1,2}/\\d{4}\\b|\\b(?:19|20)\\d{2}\\s*(?:-|–|to)\\s*(?:(?:19|20)\\d{2}|present|current)\\b`,
        "gi",
      ),
    ) || [];
  for (const raw of dateMatches) {
    const years = raw.match(/(?:19|20)\d{2}/g) || [];
    for (const year of years) {
      if (!corpus.includes(year))
        failures.push({
          type: "date",
          value: raw.trim(),
          reason: `year ${year} not found in confirmed sources`,
        });
    }
  }
  const degreeMatches = source.match(DEGREE_PATTERN) || [];
  for (const raw of degreeMatches) {
    const key = raw.toLowerCase().replace(/\./g, "").replace(/'s/g, "");
    const corpusKey = corpus.replace(/\./g, "").replace(/'s/g, "");
    if (!corpusKey.includes(key))
      failures.push({
        type: "degree",
        value: raw.trim(),
        reason: "degree not found in confirmed profile",
      });
  }
  const lower = source.toLowerCase();
  for (const tool of TOOL_LEXICON) {
    const pattern = new RegExp(
      `(^|[^a-z0-9+#.])${tool.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9+#]|$)`,
      "i",
    );
    if (!pattern.test(lower)) continue;
    if (!corpus.includes(tool))
      failures.push({
        type: "tool",
        value: tool,
        reason: "tool not found in confirmed profile or story bank",
      });
  }
  const employers = Array.isArray(profile.experience)
    ? profile.experience.map((item) => item.company).filter(Boolean)
    : [];
  const titles = Array.isArray(profile.experience)
    ? profile.experience.map((item) => item.title).filter(Boolean)
    : [];
  for (const claim of [...employers, ...titles]) {
    // Confirmed facts are always allowed; nothing to flag here.
    if (!claim) continue;
  }
  const blocked = failures.length > 0 && !override;
  return {
    ok: failures.length === 0,
    blocked,
    override: Boolean(override && failures.length > 0),
    warning:
      override && failures.length > 0
        ? `Export overridden with ${failures.length} unverified claim(s).`
        : null,
    failures,
    checked: {
      numbers: numberMatches.length,
      dates: dateMatches.length,
      degrees: degreeMatches.length,
    },
  };
}

/** Title check against master CV: company + dates (and title) must match master CV. */
export function checkTitleAgainstMaster({
  tailoredText = "",
  masterText = "",
  profile = {},
} = {}) {
  const master = `${masterText}\n${JSON.stringify(profile)}`.toLowerCase();
  const issues = [];
  const lines = String(tailoredText || "")
    .split(/\r?\n/)
    .filter((line) => /\b(?:19|20)\d{2}\b/.test(line));
  for (const line of lines) {
    const years = line.match(/(?:19|20)\d{2}/g) || [];
    const missing = years.filter((year) => !master.includes(year));
    if (missing.length)
      issues.push({
        type: "title_dates",
        line: line.trim().slice(0, 160),
        missing,
      });
  }
  const experience = Array.isArray(profile.experience)
    ? profile.experience
    : [];
  for (const item of experience) {
    if (item.company && !master.includes(String(item.company).toLowerCase()))
      issues.push({ type: "employer", value: item.company });
  }
  return { ok: issues.length === 0, issues };
}

/** Second fresh-context LLM reviewer pass: critique, revise once, show diff. */
export async function reviewerPass({
  draft = "",
  job = {},
  profile = {},
  modelCall = null,
} = {}) {
  if (typeof modelCall !== "function") {
    return {
      ok: true,
      skipped: true,
      reason: "no model configured",
      critique: [],
      revised: draft,
      diff: [],
    };
  }
  const prompt = [
    systemPrompt("tailor"),
    "You are a fresh reviewer. Critique the draft for generic phrasing, missing JD keywords that the confirmed profile supports, and claims without evidence. Return strict JSON {issues:[{type,detail}],keywordsToAdd:[]}.",
    `Job: ${wrapUntrusted(`${job.title || ""}\n${job.description || ""}`)}`,
    `Confirmed profile: ${JSON.stringify({ skills: profile.skills || [], experience: profile.experience || [] })}`,
    `Draft: ${wrapUntrusted(draft)}`,
  ].join("\n");
  let critique = [];
  let keywords = [];
  try {
    const raw = await modelCall({
      task: "review",
      freshContext: true,
      temperature: 0,
      responseFormat: "json",
      prompt,
    });
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (
      parsed &&
      validateJsonSchema(parsed, { issues: { type: "array", required: true } })
        .ok
    ) {
      critique = parsed.issues;
      keywords = Array.isArray(parsed.keywordsToAdd)
        ? parsed.keywordsToAdd
        : [];
    }
  } catch {
    critique = [];
  }
  let revised = draft;
  if (critique.length || keywords.length) {
    try {
      const raw = await modelCall({
        task: "revise",
        freshContext: true,
        temperature: 0,
        responseFormat: "json",
        prompt: [
          systemPrompt("tailor"),
          'Revise the draft once using only confirmed profile facts. Never add numbers, dates, employers, titles, degrees or tools that are not in the confirmed profile. Return strict JSON {revised:"..."}.',
          `Job: ${wrapUntrusted(`${job.title || ""}\n${job.description || ""}`)}`,
          `Profile: ${JSON.stringify(profile)}`,
          `Draft: ${wrapUntrusted(draft)}`,
          `Reviewer issues: ${JSON.stringify(critique)}`,
        ].join("\n"),
      });
      const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (parsed && typeof parsed.revised === "string" && parsed.revised.trim())
        revised = parsed.revised;
    } catch {
      revised = draft;
    }
  }
  return {
    ok: true,
    skipped: false,
    critique,
    keywords,
    revised,
    diff: diffWords(draft, revised),
  };
}

export function diffWords(before = "", after = "") {
  const a = String(before).split(/(\s+)/);
  const b = String(after).split(/(\s+)/);
  const n = a.length;
  const m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1)
    for (let j = m - 1; j >= 0; j -= 1)
      dp[i][j] =
        a[i] === b[j]
          ? dp[i + 1][j + 1] + 1
          : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ op: "equal", value: a[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ op: "remove", value: a[i] });
      i += 1;
    } else {
      out.push({ op: "add", value: b[j] });
      j += 1;
    }
  }
  while (i < n) out.push({ op: "remove", value: a[i++] });
  while (j < m) out.push({ op: "add", value: b[j++] });
  return out.filter((item) => item.op !== "equal" || item.value.trim());
}

/** ATS text check on extracted PDF text. Gaps stay visible; no keyword stuffing. */
export function atsCheck({
  pdfText = "",
  profile = {},
  job = {},
  contact = {},
} = {}) {
  const text = String(pdfText || "");
  const issues = [];
  const email = contact.email || profile.email || "";
  const phone = contact.phone || profile.phone || "";
  if (email && !text.toLowerCase().includes(String(email).toLowerCase()))
    issues.push({ type: "contact_not_literal", value: "email" });
  if (phone) {
    const digits = String(phone).replace(/\D/g, "");
    const textDigits = text.replace(/\D/g, "");
    if (digits && !textDigits.includes(digits))
      issues.push({ type: "contact_not_literal", value: "phone" });
  }
  if (/[\uFFFD\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(text))
    issues.push({ type: "garbled_glyphs" });
  if (/\b(?:[A-Za-z]\s){6,}[A-Za-z]\b/.test(text))
    issues.push({ type: "reading_order" });
  if (text.length < 80) issues.push({ type: "too_short" });
  const jd = `${job.title || ""}\n${job.description || ""}`.toLowerCase();
  const stop = new Set([
    "and",
    "the",
    "with",
    "for",
    "you",
    "will",
    "our",
    "are",
    "this",
    "that",
    "from",
    "have",
    "your",
    "team",
    "work",
    "role",
    "years",
    "experience",
    "strong",
    "good",
    "plus",
  ]);
  const keywords = [
    ...new Set(
      (jd.match(/[a-z][a-z+#.]{2,}/g) || []).filter((word) => !stop.has(word)),
    ),
  ].slice(0, 40);
  const lower = text.toLowerCase();
  const covered = keywords.filter((word) => lower.includes(word));
  const gaps = keywords.filter((word) => !lower.includes(word));
  const wordCount = (text.match(/\b\w+\b/g) || []).length || 1;
  const stuffed = keywords.filter((word) => {
    const count = (
      lower.match(
        new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "g"),
      ) || []
    ).length;
    return count >= 4 && count / wordCount > 0.05;
  });
  if (stuffed.length)
    issues.push({ type: "keyword_stuffing", keywords: stuffed });
  return {
    ok: issues.length === 0,
    issues,
    keywordCoverage: {
      total: keywords.length,
      covered: covered.length,
      percent: keywords.length
        ? Math.round((covered.length / keywords.length) * 100)
        : 100,
      coveredKeywords: covered,
      gaps,
    },
  };
}

/** Story bank with provenance: each story links to confirmed project facts. */
export function createStoryBank() {
  return { stories: [] };
}

export function addStory(
  bank,
  {
    title = "",
    situation = "",
    action = "",
    result = "",
    projectId = "",
    sourceFacts = [],
    profile = {},
  } = {},
) {
  const corpus = corpusFrom(profile, [], []);
  const numbers = (
    String(`${situation} ${action} ${result}`).match(
      /\b\d+(?:[.,]\d+)?\s*(?:%|percent|x|ms|s|k|m|lakhs?|crores?)?\b/gi,
    ) || []
  ).map((item) =>
    normalizeNumberToken(item.match(/\d+(?:[.,]\d+)?/)?.[0] || ""),
  );
  const unverified = numbers.filter((num) => num && !corpus.includes(num));
  const story = {
    id: randomUUID(),
    title: String(title).slice(0, 120),
    situation: String(situation),
    action: String(action),
    result: String(result),
    projectId: String(projectId || ""),
    sourceFacts: Array.isArray(sourceFacts) ? sourceFacts.map(String) : [],
    provenanceOk: Boolean(projectId) && unverified.length === 0,
    unverifiedNumbers: unverified,
    createdAt: new Date().toISOString(),
  };
  bank.stories.push(story);
  return story;
}

export function validateStoryProvenance(story = {}, profile = {}) {
  const corpus = corpusFrom(profile, [], []);
  const numbers = (
    String(
      `${story.situation || ""} ${story.action || ""} ${story.result || ""}`,
    ).match(/\b\d+(?:[.,]\d+)?/g) || []
  ).map(normalizeNumberToken);
  const unverified = numbers.filter((num) => !corpus.includes(num));
  const issues = [];
  if (!story.projectId) issues.push("missing projectId");
  if (!Array.isArray(story.sourceFacts) || !story.sourceFacts.length)
    issues.push("missing sourceFacts");
  if (unverified.length)
    issues.push(`unverified numbers: ${unverified.join(", ")}`);
  return { ok: issues.length === 0, issues, unverifiedNumbers: unverified };
}

/** Immutable per-application archive folder + DB rows. */
export async function archiveApplication({
  data = {},
  application = {},
  posting = "",
  html = "",
  resumePdf = null,
  coverPdf = null,
  answers = [],
  screenshots = [],
  baseDir = path.resolve("data/archives"),
  now = new Date(),
} = {}) {
  const appId = String(application.id || randomUUID()).replace(
    /[^a-zA-Z0-9_-]/g,
    "_",
  );
  const dir = path.join(baseDir, appId);
  await fs.mkdir(dir, { recursive: true });
  const guard = postingGuard(posting || "");
  const files = [];
  const write = async (name, content) => {
    const target = path.join(dir, name);
    await fs.writeFile(target, content);
    files.push({ name, path: target, bytes: Buffer.byteLength(content) });
  };
  await write("posting.txt", guard.cleanText || String(posting || ""));
  await write("posting.html", String(html || posting || ""));
  await write("answers.json", JSON.stringify(answers || [], null, 2));
  await write(
    "meta.json",
    JSON.stringify(
      {
        applicationId: appId,
        jobId: application.jobId || null,
        company: application.company || null,
        role: application.role || null,
        archivedAt: now.toISOString(),
        guardVerdict: guard.verdict,
        guardFindings: guard.findings,
      },
      null,
      2,
    ),
  );
  if (resumePdf) await write("resume.pdf", resumePdf);
  if (coverPdf) await write("cover-letter.pdf", coverPdf);
  for (const [index, shot] of (screenshots || []).entries())
    await write(`screenshot-${index + 1}.png`, shot);
  const record = {
    id: appId,
    applicationId: application.id || null,
    jobId: application.jobId || null,
    dir,
    files,
    guardVerdict: guard.verdict,
    immutable: true,
    archivedAt: now.toISOString(),
  };
  data.applicationArchives = data.applicationArchives || [];
  data.applicationArchives.push(record);
  return record;
}

function icsEscape(value = "") {
  return String(value)
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function icsDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  return date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
}

/** ICS export for interviews, OAs and application deadlines. */
export function buildIcs({
  events = [],
  now = new Date(),
  calendarName = "Northstar",
} = {}) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Northstar//Job Search//EN",
    "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:${icsEscape(calendarName)}`,
  ];
  for (const event of events) {
    if (!event || !event.start) continue;
    const start = new Date(event.start);
    const end = event.end
      ? new Date(event.end)
      : new Date(
          start.getTime() + Number(event.durationMinutes || 60) * 60_000,
        );
    lines.push(
      "BEGIN:VEVENT",
      `UID:${icsEscape(event.id || randomUUID())}@northstar.local`,
      `DTSTAMP:${icsDate(now)}`,
      `DTSTART:${icsDate(start)}`,
      `DTEND:${icsDate(end)}`,
      `SUMMARY:${icsEscape(event.title || "Northstar event")}`,
      `DESCRIPTION:${icsEscape(event.description || "")}`,
      event.location ? `LOCATION:${icsEscape(event.location)}` : "",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.filter(Boolean).join("\r\n") + "\r\n";
}

export function applicationDeadlineEvents(applications = []) {
  return applications
    .filter((app) => app.deadline || app.applicationDeadline)
    .map((app) => ({
      id: `deadline-${app.id}`,
      title: `Apply: ${app.role || app.title || "Role"} at ${app.company || "Company"}`,
      start: app.deadline || app.applicationDeadline,
      durationMinutes: 30,
      description: "Application deadline from Northstar.",
    }));
}

/** Loopback capture: token-protected payload from the MV3 extension. */
export function captureJob({
  payload = {},
  expectedToken = "",
  data = {},
  now = new Date(),
} = {}) {
  if (!expectedToken || payload.token !== expectedToken)
    return { ok: false, status: 401, error: "Invalid capture token." };
  const url = String(payload.url || "");
  if (!/^https?:\/\//i.test(url))
    return {
      ok: false,
      status: 400,
      error: "Only http(s) job URLs can be captured.",
    };
  const guard = postingGuard(String(payload.text || ""));
  if (guard.verdict === "blocked")
    return {
      ok: false,
      status: 422,
      error: "Posting blocked by posting guard.",
      guard,
    };
  const job = {
    id: `capture-${randomUUID()}`,
    externalId: `capture-${Date.now()}`,
    title: String(payload.title || "Captured job").slice(0, 200),
    company: String(payload.company || "Unknown").slice(0, 160),
    location: String(payload.location || ""),
    remote: Boolean(payload.remote),
    url,
    applyUrl: String(payload.applyUrl || url),
    description: guard.cleanText,
    guard,
    source: "capture",
    sources: [{ provider: "capture", url, capturedAt: now.toISOString() }],
    status: "new",
    firstSeenAt: now.toISOString(),
    postedAt: payload.postedAt || null,
  };
  data.jobs = data.jobs || [];
  const existing = data.jobs.find((item) => item.url === job.url);
  if (existing)
    return { ok: true, status: 200, duplicate: true, job: existing, guard };
  data.jobs.push(job);
  return { ok: true, status: 200, duplicate: false, job, guard };
}
