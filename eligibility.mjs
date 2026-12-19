/** Conservative, evidence-based eligibility checks for normalized job records. */

const DEFAULTS = Object.freeze({
  roles: [
    "software development",
    "software engineer",
    "backend",
    "devops",
    "site reliability",
    "sre",
    "machine learning",
    "ml engineer",
    "artificial intelligence",
    "ai engineer",
    "generative ai",
    "genai",
    "llm engineer",
  ],
  entryLevelOnly: true,
  indiaAuthorized: true,
  openToOverseasRelocation: true,
  requiresVisaSponsorshipForRelocation: true,
  remoteFromIndiaAllowed: true,
  minimumIndiaTotalCompensationINR: 2_000_000,
  minimumIndiaBaseCompensationINR: 1_500_000,
  preferredIndiaBaseCompensationINR: 1_800_000,
  minimumOverseasAnnualUSD: 90_000,
  minimumOverseasAnnualEUR: 90_000,
});

const ENTRY_TERMS =
  /\b(entry[ -]?level|new[ -]?grad(?:uate)?|graduate|junior|early[ -]?career|associate|fresher|trainee|apprentice|intern(?:ship)?|working student|student|0\s*[-–to]+\s*[12]\s*years?|1\s*[-–to]+\s*2\s*years?)\b/i;
const SENIOR_TERMS =
  /\b(senior|sr\.?|staff|principal|lead|manager|director|head of|architect|vp|vice president|chief|cto)\b/i;
const MID_TERMS = /\b(intermediate|mid[- ]?level|midlevel)\b/i;
const MID_LEVEL_ROLE_RE =
  /\b(?:engineer|developer|analyst|scientist|consultant|programmer|architect|specialist)\s*(?:ii|iii|2|3)\b/i;
const INDIA_TERMS =
  /\b(india|bengaluru|bangalore|hyderabad|pune|mumbai|delhi|gurugram|noida|chennai|kolkata)\b/i;
const WORLDWIDE_TERMS =
  /\b(worldwide|work from anywhere|anywhere in the world|global remote|remote[ -]?(?:worldwide|global)|open to all locations)\b/i;
const INDIA_REMOTE_TERMS =
  /\b(remote from india|remote[ -]india|india[ -]remote|work remotely from india|based in india|india based|india only|anywhere in india)\b/i;
const REMOTE_TERMS = /\b(remote|distributed|work from home)\b/i;
const VISA_NO_TERMS =
  /\b(no sponsorship|not (?:able|willing) to sponsor|cannot sponsor|unable to sponsor|without sponsorship|must (?:already )?be authorized|must have (?:existing )?(?:unrestricted )?work authorization|no visa support)\b/i;
const VISA_YES_TERMS =
  /\b(visa sponsorship|sponsor(?:ship)? (?:available|provided|offered)|will sponsor|sponsorship available|relocation (?:and )?visa support)\b/i;
const INDIA_AUTH_REQUIRED =
  /\b(must be authorized to work in (?:the )?(?:united states|u\.?s\.?|canada|uk|united kingdom|europe|germany|france|netherlands|australia)|existing (?:u\.?s\.?|uk|eu|local) work authorization required|no sponsorship)\b/i;

function textOf(job) {
  return [
    job?.title,
    job?.company,
    job?.location,
    job?.description,
    job?.employmentType,
    job?.workArrangement,
  ]
    .filter(Boolean)
    .join("\n");
}

function gate(status, reason, evidence = "") {
  return {
    status,
    reason,
    evidence: evidence || "No explicit evidence found in the posting.",
  };
}

function roleGate(job, config, body) {
  const title = String(job?.title ?? "");
  const roleText = title;
  const configuredRoles = config.roleFamilies ?? config.roles;
  const requested = Array.isArray(configuredRoles)
    ? configuredRoles
    : typeof configuredRoles === "string" && configuredRoles.trim()
      ? configuredRoles
          .split(/[,;\n]+/)
          .map((term) => term.trim())
          .filter(Boolean)
      : DEFAULTS.roles;
  const hit = requested.find((term) => {
    const normalized = String(term)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
    const aliases = {
      "software development engineer": [
        "software engineer",
        "software developer",
        "backend engineer",
        "sde",
      ],
      "software engineer": [
        "software development engineer",
        "software developer",
        "software engineering",
        "backend engineer",
        "full stack engineer",
        "sde",
        "swe",
      ],
      "software developer": [
        "software engineer",
        "software development engineer",
        "backend engineer",
      ],
      backend: [
        "backend engineer",
        "back end engineer",
        "server side engineer",
      ],
      "backend engineer": [
        "back end engineer",
        "backend developer",
        "back end developer",
        "backend software engineer",
        "server side engineer",
      ],
      "backend engineering": [
        "backend engineer",
        "back end engineer",
        "server side engineer",
      ],
      devops: ["site reliability engineer", "sre", "platform engineer"],
      "machine learning": [
        "machine learning engineer",
        "ml engineer",
        "ai engineer",
      ],
      "machine learning engineer": [
        "ml engineer",
        "ai engineer",
        "ai ml engineer",
        "aiml engineer",
      ],
      "ml engineer": [
        "machine learning engineer",
        "ai engineer",
        "ai ml engineer",
        "aiml engineer",
      ],
      "ai engineer": [
        "machine learning engineer",
        "ml engineer",
        "ai ml engineer",
        "aiml engineer",
        "artificial intelligence engineer",
      ],
      "ai ml engineer": [
        "aiml engineer",
        "ai/ml engineer",
        "ai ml engineer",
        "machine learning engineer",
        "ml engineer",
        "ai engineer",
      ],
      "aiml engineer": [
        "ai ml engineer",
        "ai/ml engineer",
        "aiml developer",
        "ai ml developer",
        "ai developer",
        "ml developer",
        "ai software engineer",
        "machine learning engineer",
        "ml engineer",
        "ai engineer",
        "artificial intelligence engineer",
      ],
      "ai ml": [
        "artificial intelligence",
        "machine learning",
        "ml engineer",
        "ai engineer",
      ],
      "generative ai": ["genai", "llm engineer", "generative ai engineer"],
      "llm engineer": [
        "genai engineer",
        "generative ai engineer",
        "ai engineer",
      ],
    };
    return [normalized, ...(aliases[normalized] || [])].some((candidate) => {
      const escaped = candidate.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const flexible = escaped
        .replace(/\\?\s+/g, "[\\s/-]+")
        .replace(/aiml/g, "ai[\\s/-]*ml");
      return (
        new RegExp(`\\b${escaped}\\b`, "i").test(title) ||
        new RegExp(`\\b${flexible}\\b`, "i").test(title)
      );
    });
  });
  if (hit)
    return gate("pass", `Role title matches target area “${hit}”.`, title);
  if (
    /(software|backend|platform|infrastructure|cloud|machine learning|\bml\b|\bai\b|gen(?:erative)?\s*ai|llm|devops|sre)/i.test(
      roleText,
    )
  ) {
    return gate(
      "review",
      "The posting may fit a target area, but the title does not clearly match a configured role.",
      title,
    );
  }
  return gate(
    "fail",
    "No evidence that this role matches the configured target areas.",
    title || body.slice(0, 180),
  );
}

function requiredYearsInPosting(body) {
  const re = /(\d{1,2})\s*(?:\+|\s*(?:-|–|to)\s*\d{1,2}\s*\+?)?\s*years?\b/gi;
  let best = null;
  for (const match of String(body || "").matchAll(re)) {
    const min = Number(match[1]);
    if (!Number.isFinite(min)) continue;
    const index = match.index ?? 0;
    const context = String(body).slice(
      Math.max(0, index - 90),
      index + match[0].length + 45,
    );
    if (
      !/(?:experience|years? of experience|minimum|at least|required|must have|you have)/i.test(
        context,
      )
    )
      continue;
    if (best === null || min > best.min) best = { min, raw: match[0] };
  }
  return best;
}

function seniorityGate(job, config, body) {
  const title = String(job?.title ?? "");
  // Seniority words in the job title are the reliable signal; body text often
  // mentions "senior stakeholders" or "leadership" for junior roles.
  if (SENIOR_TERMS.test(title))
    return gate(
      "fail",
      "Job title signals seniority beyond the entry-level target.",
      title.match(SENIOR_TERMS)?.[0] ?? title,
    );
  const maxYears = Number.isFinite(Number(config.maxYearsExperience))
    ? Number(config.maxYearsExperience)
    : config.entryLevelOnly
      ? 2
      : null;
  if (
    maxYears !== null &&
    maxYears <= 2 &&
    (MID_TERMS.test(title) || MID_LEVEL_ROLE_RE.test(title))
  )
    return gate(
      "fail",
      "Job title is intermediate or mid-level, above your fresher target.",
      title.match(MID_TERMS)
        ? title.match(MID_TERMS)[0]
        : title.match(MID_LEVEL_ROLE_RE)?.[0] || title,
    );
  const required = requiredYearsInPosting(body);
  if (required && maxYears !== null && required.min > maxYears)
    return gate(
      "fail",
      `Posting asks for ${required.min}+ years of experience, above the ${maxYears}-year target.`,
      required.raw,
    );
  if (ENTRY_TERMS.test(title) || ENTRY_TERMS.test(body.slice(0, 2000)))
    return gate(
      "pass",
      "Posting explicitly signals entry-level, graduate, junior, or early-career hiring.",
      (title.match(ENTRY_TERMS) ||
        body.slice(0, 2000).match(ENTRY_TERMS))?.[0] ?? "",
    );
  if (required && maxYears !== null && required.min <= maxYears)
    return gate(
      "pass",
      `Posting asks for ${required.min}+ years, within the ${maxYears}-year target.`,
      required.raw,
    );
  if (!config.entryLevelOnly || maxYears === null)
    return gate(
      "pass",
      "Entry-level-only filtering is disabled.",
      "Profile setting",
    );
  return gate(
    "review",
    "Seniority is not explicit; check required years of experience and level.",
  );
}

function locationGate(job, config, body) {
  const location = String(job?.location ?? "");
  const text = `${location}\n${body}`;
  if (INDIA_TERMS.test(location))
    return gate(
      "pass",
      "Role is listed in India, where the candidate is authorized to work.",
      location,
    );
  if (INDIA_REMOTE_TERMS.test(text))
    return gate(
      "pass",
      "Posting explicitly permits remote work from India.",
      text.match(INDIA_REMOTE_TERMS)?.[0] ?? location,
    );
  if (WORLDWIDE_TERMS.test(text))
    return gate(
      "pass",
      "Posting explicitly says the remote role is worldwide.",
      text.match(WORLDWIDE_TERMS)?.[0] ?? location,
    );
  if (
    REMOTE_TERMS.test(location) ||
    (REMOTE_TERMS.test(text) &&
      !/\b(remote only in|remote within|remote from)\s+(?:the )?(?:united states|u\.?s\.?|canada|uk|united kingdom|europe|germany|france|netherlands|australia)\b/i.test(
        text,
      ))
  ) {
    return gate(
      "review",
      "Remote is mentioned, but eligibility to work from India is not explicit.",
      location || "Remote mentioned in description",
    );
  }
  if (config.openToOverseasRelocation === false)
    return gate(
      "fail",
      "Role is outside India and overseas relocation is disabled.",
      location || "Non-India location",
    );
  if (!location)
    return gate("review", "Work location is missing from the posting.");
  return gate(
    "review",
    "Role appears outside India; location fit depends on sponsorship and relocation details.",
    location,
  );
}

function visaGate(job, config, body, location) {
  if (
    location.status === "pass" &&
    /India|worldwide|remote from India|India remote/i.test(
      `${job?.location ?? ""} ${location.evidence}`,
    )
  ) {
    return gate(
      "pass",
      "India work authorization is sufficient for this explicit India/worldwide remote location.",
      location.evidence,
    );
  }
  if (
    config.requiresVisaSponsorshipForRelocation === false ||
    config.indiaAuthorized === false
  ) {
    return gate(
      "review",
      "Visa/work-authorization settings do not establish eligibility for this overseas role.",
    );
  }
  if (VISA_NO_TERMS.test(body) || INDIA_AUTH_REQUIRED.test(body)) {
    return gate(
      "fail",
      "Posting explicitly excludes sponsorship or requires existing local work authorization.",
      body.match(VISA_NO_TERMS)?.[0] ??
        body.match(INDIA_AUTH_REQUIRED)?.[0] ??
        "",
    );
  }
  if (VISA_YES_TERMS.test(body))
    return gate(
      "pass",
      "Posting explicitly mentions visa sponsorship or visa support.",
      body.match(VISA_YES_TERMS)?.[0] ?? "",
    );
  return gate(
    "review",
    "Overseas relocation requires sponsorship, but the posting does not confirm sponsorship or India-based eligibility.",
  );
}

function parseCompensation(job) {
  const raw = [
    job?.salaryText,
    job?.compensation,
    job?.salary,
    job?.salaryRange,
    job?.description,
  ]
    .filter((v) => typeof v === "string" || typeof v === "number")
    .join(" ");
  const text = raw.replace(/,/g, "");
  const currency = /\bINR\b|₹|\bLPA\b|\blakhs?\b/i.test(text)
    ? "INR"
    : /\bEUR\b|€/i.test(text)
      ? "EUR"
      : /\bUSD\b|\$|\bUS\s*dollars?\b/i.test(text)
        ? "USD"
        : /\bGBP\b|£/i.test(text)
          ? "GBP"
          : null;
  if (!currency)
    return {
      raw,
      currency: null,
      minAnnual: null,
      maxAnnual: null,
      basis: null,
    };

  let basis = /\b(hour|hourly|per hour|\/hr)\b/i.test(text)
    ? "hour"
    : /\b(month|monthly|per month|\/month)\b/i.test(text)
      ? "month"
      : /\b(annual|annually|year|yearly|per year|\/year|LPA|lakhs? per annum)\b/i.test(
            text,
          )
        ? "year"
        : null;

  const amountRe =
    /(₹|\$|€|£)?\s*(\d+(?:\.\d+)?)\s*(k|m|lpa|lakhs?|crore|cr)?/gi;
  const currencyContext =
    /\b(?:salary|compensation|ctc|pay|per annum|annual|package|stipend|inr|usd|eur|gbp)\b|₹|\$|€|£/i;
  const values = [];
  for (const match of text.matchAll(amountRe)) {
    const n = Number(match[2]);
    if (!Number.isFinite(n)) continue;
    const symbol = match[1] || "";
    const suffix = (match[3] ?? "").toLowerCase();
    const index = match.index ?? 0;
    const nearCurrency = currencyContext.test(
      text.slice(Math.max(0, index - 45), index + match[0].length + 25),
    );
    // Ignore bare numbers from dates, counts and project metrics.
    if (!symbol && !suffix && !nearCurrency) continue;
    if (!symbol && !suffix && n < 100) continue;
    let multiplier = 1;
    if (suffix === "k") multiplier = 1_000;
    if (suffix === "m") multiplier = 1_000_000;
    if (["lpa", "lakh", "lakhs"].includes(suffix)) {
      multiplier = 100_000;
      basis = "year";
    }
    if (["cr", "crore"].includes(suffix)) {
      multiplier = 10_000_000;
      basis = "year";
    }
    values.push(n * multiplier);
  }
  if (values.length === 0)
    return { raw, currency, minAnnual: null, maxAnnual: null, basis };
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (currency === "INR" && /\bLPA\b/i.test(text)) {
    min *= 1;
    max *= 1;
  }
  if (basis === "month") {
    min *= 12;
    max *= 12;
    basis = "annualized from monthly amount";
  }
  return { raw, currency, minAnnual: min, maxAnnual: max, basis };
}

function compensationGate(job, config, location = {}) {
  const comp = parseCompensation(job);
  if (!comp.currency || comp.minAnnual == null)
    return gate(
      "review",
      "Compensation is not stated clearly enough to verify the target.",
      comp.raw.slice(0, 180),
    );
  if (comp.basis === "hour")
    return gate(
      "review",
      "Hourly compensation needs an explicit schedule/hours assumption before annual comparison.",
      comp.raw.slice(0, 180),
    );

  let threshold;
  let label;
  if (comp.currency === "INR") {
    threshold = Number(
      config.minimumIndiaTotalCompensationINR ??
        DEFAULTS.minimumIndiaTotalCompensationINR,
    );
    label = `INR ${threshold.toLocaleString("en-IN")} annual total compensation`;
    const baseFloor = Number(
      config.minimumIndiaBaseCompensationINR ??
        DEFAULTS.minimumIndiaBaseCompensationINR,
    );
    const baseEvidence = /\b(base|fixed)\b/i.test(comp.raw);
    if (baseEvidence)
      return gate(
        "review",
        `Base pay is mentioned, but the posting's total-compensation and base-pay amounts cannot be safely separated to verify INR ${threshold.toLocaleString("en-IN")} total and INR ${baseFloor.toLocaleString("en-IN")} base.`,
        comp.raw.slice(0, 180),
      );
    if (comp.minAnnual < threshold)
      return gate(
        "fail",
        `Stated compensation lower bound is below the target of ${label}.`,
        comp.raw.slice(0, 180),
      );
    return gate(
      "review",
      `Stated compensation meets ${label}, but base pay cannot be verified against INR ${baseFloor.toLocaleString("en-IN")} annual.`,
      comp.raw.slice(0, 180),
    );
  }
  const indiaRemote =
    location.status === "pass" &&
    (WORLDWIDE_TERMS.test(location.evidence) ||
      INDIA_REMOTE_TERMS.test(location.evidence));
  if (comp.currency === "USD") {
    threshold = Number(
      indiaRemote
        ? (config.minimumRemoteIndiaAnnualUSD ?? 25_000)
        : (config.minimumOverseasAnnualUSD ??
            DEFAULTS.minimumOverseasAnnualUSD),
    );
    label = `USD ${threshold.toLocaleString("en-US")} annual`;
  } else if (comp.currency === "EUR") {
    threshold = Number(
      indiaRemote
        ? (config.minimumRemoteIndiaAnnualEUR ?? 25_000)
        : (config.minimumOverseasAnnualEUR ??
            DEFAULTS.minimumOverseasAnnualEUR),
    );
    label = `EUR ${threshold.toLocaleString("en-US")} annual`;
  } else {
    return gate(
      "review",
      "Salary currency is outside the configured comparison currencies; no exchange-rate conversion is assumed.",
      comp.raw.slice(0, 180),
    );
  }
  if (comp.basis !== "year" && comp.basis !== "annualized from monthly amount")
    return gate(
      "review",
      "Pay period is not explicitly annual, so it cannot be compared to the annual target.",
      comp.raw.slice(0, 180),
    );
  if (comp.minAnnual < threshold)
    return gate(
      "fail",
      `Stated lower bound is below the target of ${label}.`,
      comp.raw.slice(0, 180),
    );
  return gate(
    "pass",
    `Stated lower bound meets ${indiaRemote ? "remote-from-India target" : "overseas target"} of ${label}.`,
    comp.raw.slice(0, 180),
  );
}

/**
 * @param {object} job A normalized job record (for example from sources.mjs).
 * @param {object} profile Optional explicit candidate facts.
 * @param {object} settings Optional search criteria overriding DEFAULTS.
 * @returns {{decision:'pass'|'review'|'fail', gates:object, summary:string}}
 */
export function evaluateEligibility(job, profile = {}, settings = {}) {
  const config = { ...DEFAULTS, ...profile, ...settings };
  const body = textOf(job);
  const gates = {
    role: roleGate(job, config, body),
    seniority: seniorityGate(job, config, body),
    location: locationGate(job, config, body),
  };
  gates.visaSponsorship = visaGate(job, config, body, gates.location);
  gates.compensation = compensationGate(job, config, gates.location);

  const statuses = Object.values(gates).map((item) => item.status);
  const decision = statuses.includes("fail")
    ? "fail"
    : statuses.includes("review")
      ? "review"
      : "pass";
  const failed = Object.entries(gates)
    .filter(([, item]) => item.status === "fail")
    .map(([name]) => name);
  const review = Object.entries(gates)
    .filter(([, item]) => item.status === "review")
    .map(([name]) => name);
  const summary =
    decision === "pass"
      ? "All configured eligibility gates pass with explicit evidence."
      : decision === "fail"
        ? `Fails eligibility gate${failed.length > 1 ? "s" : ""}: ${failed.join(", ")}.`
        : `Needs review for: ${review.join(", ")}.`;
  return { decision, gates, summary };
}

export { DEFAULTS as DEFAULT_ELIGIBILITY_SETTINGS };
export default evaluateEligibility;
