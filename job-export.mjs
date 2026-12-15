const GATES = [
  "role",
  "seniority",
  "location",
  "visaSponsorship",
  "compensation",
];
const GATE_LABELS = {
  role: "Role",
  seniority: "Seniority",
  location: "Location",
  visaSponsorship: "Visa sponsorship",
  compensation: "Compensation",
};

const COLUMNS = [
  ["title", "Job title"],
  ["company", "Company"],
  ["role", "Role family"],
  ["location", "Location / arrangement"],
  ["compensation", "Compensation as posted"],
  ["status", "Application tracker status"],
  ["eligibilityDecision", "Eligibility decision"],
  ["eligibilitySummary", "Eligibility summary"],
  [
    "preferenceSnapshot",
    "Eligibility preference snapshot (value and provenance)",
  ],
  ["sourceName", "Source platform"],
  ["source", "Source"],
  ["sourceUrl", "Source listing URL"],
  ["url", "Application URL"],
  ["postedAt", "Posting date"],
  ["updatedAt", "Northstar record updated"],
  ["relevanceScore", "Profile relevance score / 100"],
  ["relevanceReasons", "Profile match reasons"],
  ["promptMatchReasons", "Search prompt match reasons"],
  ...GATES.flatMap((gate) => [
    [`${gate}Status`, `${GATE_LABELS[gate]} gate status`],
    [`${gate}Reason`, `${GATE_LABELS[gate]} gate reason`],
    [`${gate}Evidence`, `${GATE_LABELS[gate]} evidence excerpt`],
  ]),
  ["description", "Job description"],
];

function safeCell(value) {
  let text = String(value ?? "");
  // Prevent spreadsheets from evaluating imported content as a formula.
  if (
    /^[\s\u0000-\u001f]*[=+@]/.test(text) ||
    /^[\s\u0000-\u001f]*-\d/.test(text)
  )
    text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function rowForJob(job) {
  const gates = job.eligibilityReview?.gates || {};
  const reasons = job.profileRelevance?.reasons || [];
  const values = {
    title: job.title,
    company: job.company,
    role: job.role,
    location: job.location,
    compensation: job.compensation,
    status: job.status,
    eligibilityDecision:
      job.eligibilityReview?.decision ||
      (job.eligibility === "blocked"
        ? "fail"
        : job.eligibility === "unknown"
          ? "review"
          : "not assessed"),
    eligibilitySummary: job.eligibilityReview?.summary,
    preferenceSnapshot: JSON.stringify(
      job.eligibilityReview?.preferenceSnapshot || {},
    ),
    sourceName: job.sourceName,
    source: job.source,
    sourceUrl: job.sourceUrl,
    url: job.url,
    postedAt: job.postedAt,
    updatedAt: job.updatedAt,
    relevanceScore: Number.isFinite(job.profileRelevance?.score)
      ? job.profileRelevance.score
      : Number.isFinite(job.searchRank)
        ? job.searchRank
        : "",
    relevanceReasons: reasons.join("; "),
    promptMatchReasons: (job.searchMatchReasons || []).join("; "),
    description: job.description,
  };
  for (const name of GATES) {
    values[`${name}Status`] = gates[name]?.status;
    values[`${name}Reason`] = gates[name]?.reason;
    values[`${name}Evidence`] = gates[name]?.evidence;
  }
  return COLUMNS.map(([key]) => safeCell(values[key])).join(",");
}

export function exportJobsCsv(jobs = []) {
  const header = COLUMNS.map(([, label]) => safeCell(label)).join(",");
  return `\uFEFF${[header, ...jobs.map(rowForJob)].join("\r\n")}`;
}

export const JOB_EXPORT_COLUMNS = Object.freeze(
  COLUMNS.map(([, label]) => label),
);
