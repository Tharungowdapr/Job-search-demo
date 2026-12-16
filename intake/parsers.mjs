export const ALERT_SOURCES = [
  { id: "internshala", name: "Internshala", match: /internshala\.com/i },
  { id: "unstop", name: "Unstop", match: /unstop\.com/i },
  { id: "wellfound", name: "Wellfound", match: /wellfound\.com|angel\.co/i },
  {
    id: "yc",
    name: "YC Work at a Startup",
    match: /workatastartup\.com|ycombinator\.com/i,
  },
];

export const LANES = [
  "internship",
  "new-grad",
  "startup",
  "campus",
  "freelance",
  "standard",
];

export function inferLane({ text = "", source = "" } = {}) {
  const hay = `${text} ${source}`.toLowerCase();
  if (/\b(freelance|contract|part[- ]time gig)\b/.test(hay)) return "freelance";
  if (/\b(campus placement|placement drive|college drive)\b/.test(hay))
    return "campus";
  if (/\b(intern|internship|summer analyst)\b/.test(hay)) return "internship";
  if (/\b(new grad|new-grad|graduate|fresher|entry[- ]level)\b/.test(hay))
    return "new-grad";
  if (
    /(wellfound|workatastartup|ycombinator|\byc\b|early[- ]stage|startup)/.test(
      hay,
    )
  )
    return "startup";
  return "standard";
}

function stripHtml(html = "") {
  return String(html)
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>|<\/p>|<\/div>|<\/li>|<\/h[1-6]>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/[\t ]+/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

function cleanTitle(raw = "") {
  return String(raw)
    .replace(/^(job alert|new job|apply now|hiring)\s*[:\-–]\s*/i, "")
    .trim()
    .slice(0, 140);
}

/**
 * Parse a job-alert email from permitted sources into job records.
 * Alert-email parsing only: no scraping and no logging into job boards.
 */
export function parseAlertEmail({
  from = "",
  subject = "",
  body = "",
  html = "",
  receivedAt = new Date().toISOString(),
} = {}) {
  const text = stripHtml(html || body);
  const source = ALERT_SOURCES.find(
    (item) =>
      item.match.test(from) ||
      item.match.test(text) ||
      item.match.test(subject),
  );
  const urls = [...`${text} ${html}`.matchAll(/https?:\/\/[^\s"'<>)]+/g)]
    .map((match) => match[0].replace(/[.,;]+$/, ""))
    .filter(
      (url) =>
        !/unsubscribe|preferences|privacy|twitter|facebook|instagram|linkedin\.com\/company/i.test(
          url,
        ),
    );
  const jobs = [];
  const seen = new Set();
  const lines = text
    .split(/\n|•|·|\s{2,}|\|/)
    .map((line) => line.trim())
    .filter(Boolean);
  for (const line of lines) {
    const atMatch = line.match(
      /^(.{3,90}?)\s+(?:at|@)\s+([A-Za-z0-9][A-Za-z0-9 &.'-]{1,60})$/,
    );
    const isTitle =
      atMatch ||
      /\b(intern|internship|engineer|developer|analyst|scientist|designer|manager|associate|fresher|graduate)\b/i.test(
        line,
      );
    if (!isTitle || line.length > 160) continue;
    const title = cleanTitle(atMatch ? atMatch[1] : line);
    const company = atMatch ? atMatch[2].trim() : "";
    const key = `${title}|${company}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    jobs.push({
      title,
      company,
      url:
        urls.find((url) => new RegExp(source?.id || "jobs", "i").test(url)) ||
        urls[0] ||
        "",
      source: source?.id || "email-alert",
      sourceName: source?.name || "Email alert",
      lane: inferLane({
        text: `${subject} ${line} ${source?.id || ""}`,
        source: source?.id || "",
      }),
      postedAt: receivedAt,
      firstSeenAt: receivedAt,
      description: text.slice(0, 600),
      capturedFrom: "alert-email",
    });
    if (jobs.length >= 15) break;
  }
  if (!jobs.length && subject) {
    jobs.push({
      title: cleanTitle(subject),
      company: "",
      url: urls[0] || "",
      source: source?.id || "email-alert",
      sourceName: source?.name || "Email alert",
      lane: inferLane({
        text: `${subject} ${source?.id || ""}`,
        source: source?.id || "",
      }),
      postedAt: receivedAt,
      firstSeenAt: receivedAt,
      description: text.slice(0, 600),
      capturedFrom: "alert-email",
    });
  }
  return {
    source: source?.id || "unknown",
    sourceName: source?.name || "Unknown alert",
    supported: Boolean(source),
    jobs,
    note: "Parsed from alert email only. Public feeds/pages stay manual links.",
  };
}

export const EARLY_CAREER_PRESETS = [
  {
    id: "internshala",
    name: "Internshala alerts",
    lane: "internship",
    mode: "alert-email",
    note: "Enable job alert emails in your Internshala account. Forward them to your Northstar mail inbox.",
  },
  {
    id: "unstop",
    name: "Unstop alerts",
    lane: "new-grad",
    mode: "alert-email",
    note: "Use Unstop alert emails or add competition links manually.",
  },
  {
    id: "wellfound",
    name: "Wellfound alerts",
    lane: "startup",
    mode: "alert-email",
    note: "Wellfound job alert emails. No login automation.",
  },
  {
    id: "yc",
    name: "YC Work at a Startup alerts",
    lane: "startup",
    mode: "alert-email",
    note: "Work at a Startup alert emails.",
  },
  {
    id: "company-early-career",
    name: "Company early-career pages",
    lane: "new-grad",
    mode: "manual-link",
    note: "Open the company page and use browser capture to add a job.",
  },
];
