// Shared, cheap, strict, explainable job matching helpers.

const COUNTRY_ALIASES = {
  india: "IN",
  bharat: "IN",
  us: "US",
  usa: "US",
  "united states": "US",
  uk: "GB",
  "united kingdom": "GB",
  britain: "GB",
  canada: "CA",
  germany: "DE",
  deutschland: "DE",
  netherlands: "NL",
  holland: "NL",
  singapore: "SG",
  uae: "AE",
  "united arab emirates": "AE",
  dubai: "AE",
  australia: "AU",
  france: "FR",
  ireland: "IE",
  switzerland: "CH",
  sweden: "SE",
  norway: "NO",
  denmark: "DK",
  japan: "JP",
  "new zealand": "NZ",
};

const CITY_TO_COUNTRY = {
  bengaluru: "IN",
  bangalore: "IN",
  hyderabad: "IN",
  pune: "IN",
  mumbai: "IN",
  delhi: "IN",
  "new delhi": "IN",
  chennai: "IN",
  kolkata: "IN",
  noida: "IN",
  gurgaon: "IN",
  gurugram: "IN",
  london: "GB",
  manchester: "GB",
  berlin: "DE",
  munich: "DE",
  amsterdam: "NL",
  singapore: "SG",
  dubai: "AE",
  "new york": "US",
  "san francisco": "US",
  seattle: "US",
  austin: "US",
  boston: "US",
  chicago: "US",
  toronto: "CA",
  vancouver: "CA",
  sydney: "AU",
  melbourne: "AU",
  paris: "FR",
  dublin: "IE",
  zurich: "CH",
  tokyo: "JP",
};

export function normalizeLocationDetailed(location = "", remoteHint = "") {
  const raw = `${location} ${remoteHint}`.trim();
  const lower = raw.toLowerCase();
  const countries = new Set();
  const cities = new Set();
  let remote = "none";
  let onsiteHybrid = false;

  // city detection
  for (const [city, country] of Object.entries(CITY_TO_COUNTRY)) {
    if (lower.includes(city)) {
      cities.add(city);
      countries.add(country);
    }
  }
  // country detection
  for (const [alias, code] of Object.entries(COUNTRY_ALIASES)) {
    const re = new RegExp(
      `\\b${alias.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&")}\\b`,
      "i",
    );
    if (re.test(lower)) countries.add(code);
  }

  if (/hybrid/i.test(lower)) onsiteHybrid = true;

  const remoteMatch = lower.match(
    /remote\s*[-–—:]?\s*(worldwide|global|anywhere|us only|usa only|eu only|europe only|india only|uk only|canada only)?/i,
  );
  if (/remote/i.test(lower)) {
    const scope = (remoteMatch?.[1] || "").toLowerCase();
    if (/worldwide|global|anywhere/.test(scope)) remote = "worldwide";
    else if (/us only|usa only/.test(scope))
      remote = "country"; // US
    else if (/eu only|europe only/.test(scope))
      remote = "country"; // EU
    else if (/india only/.test(scope))
      remote = "country"; // IN
    else if (/uk only/.test(scope)) remote = "country";
    else if (/canada only/.test(scope)) remote = "country";
    else if (countries.size === 1) remote = "country";
    else if (countries.size === 0) remote = "worldwide";
    else remote = "unknown";
  }
  // If "Remote - US only" but no country detected, mark US.
  if (/remote.*us only|remote.*usa only/i.test(lower)) countries.add("US");
  if (/remote.*eu only|remote.*europe only/i.test(lower)) {
    // treat as EU group; store none specific but remote country
  }
  if (/remote.*india only/i.test(lower)) countries.add("IN");
  if (/remote.*uk only/i.test(lower)) countries.add("GB");
  if (/remote.*canada only/i.test(lower)) countries.add("CA");

  if (countries.size === 0 && remote === "none") remote = "unknown";

  return {
    countries: [...countries],
    cities: [...cities],
    remote,
    onsiteHybrid,
    raw: raw.trim(),
  };
}

export function regionMatchesJob(region = {}, loc = {}) {
  const countries = new Set(loc.countries || []);
  const cities = new Set(loc.cities || []);
  const remote = loc.remote || "none";
  // city match
  if (Array.isArray(region.cities) && region.cities.length) {
    const regionCities = region.cities.map((c) => c.toLowerCase());
    if (cities.size && [...cities].some((c) => regionCities.includes(c)))
      return true;
  }
  // country match
  if (Array.isArray(region.countries) && region.countries.length) {
    const regionCountries = region.countries.map((c) => c.toUpperCase());
    if (
      countries.size &&
      [...countries].some((c) => regionCountries.includes(c))
    )
      return true;
  }
  // remote scope
  const scope = region.remoteScope || "none";
  if (scope === "worldwide" && remote === "worldwide") return true;
  if (scope === "country") {
    // compatible if remote country matches region countries
    if (remote === "country" || remote === "worldwide") {
      if (Array.isArray(region.countries) && region.countries.length) {
        // assume remote is for the detected country; check if region contains it
        if (
          countries.size &&
          [...countries].some((c) =>
            region.countries.map((x) => x.toUpperCase()).includes(c),
          )
        )
          return true;
        if (remote === "worldwide") return true;
      } else {
        return true;
      }
    }
  }
  if (scope === "none") return false;
  return false;
}

export function regionMatch(job = {}, regions = []) {
  const loc = normalizeLocationDetailed(
    job.location || "",
    job.remote ? "remote" : "",
  );
  const enabled = (regions || []).filter((r) => r.enabled !== false);
  const matched = [];
  const reasons = [];
  for (const r of enabled) {
    if (regionMatchesJob(r, loc)) matched.push(r);
  }
  if (!matched.length) {
    // unknown location -> keep but flag
    if (loc.countries.length === 0 && loc.remote === "unknown") {
      return { ok: true, matched: [], reasons: ["location_unclear"], loc };
    }
    reasons.push("region_mismatch");
  }
  return {
    ok:
      matched.length > 0 ||
      (loc.countries.length === 0 && loc.remote === "unknown"),
    matched,
    reasons,
    loc,
  };
}

const FX_DEFAULT = { USD: 83, EUR: 90, GBP: 105, INR: 1 };

export function annualizePay(text = "") {
  const t = String(text || "").toLowerCase();
  if (!t.trim()) return null;
  let amount = null;
  let currency = "INR";
  if (/\$|usd/.test(t)) currency = "USD";
  else if (/€|eur/.test(t)) currency = "EUR";
  else if (/£|gbp/.test(t)) currency = "GBP";
  else if (/inr|rs\.?|₹|lpa|lakh|crore/.test(t)) currency = "INR";
  const numMatch = t.match(/([\d,]+(?:\.\d+)?)/);
  if (!numMatch) return null;
  amount = Number(String(numMatch[1]).replace(/,/g, ""));
  if (!Number.isFinite(amount)) return null;
  // LPA
  if (/lpa/.test(t)) amount = amount * 100000;
  else if (/lakh/.test(t)) amount = amount * 100000;
  else if (/crore/.test(t)) amount = amount * 10000000;
  // monthly/stipend
  let period = "year";
  if (/month|\/mo|per month|stipend/.test(t)) period = "month";
  if (/hour|\/hr/.test(t)) period = "hour";
  let annual = amount;
  if (period === "month") annual = amount * 12;
  if (period === "hour") annual = amount * 2080;
  return { amount, currency, period, annual };
}

export function convertToInr(annual, currency, fx = FX_DEFAULT) {
  const rate = fx[currency] || FX_DEFAULT[currency] || 1;
  return annual * rate;
}

export function payMatch(job = {}, region = {}, fx = FX_DEFAULT) {
  const text = [job.salaryText, job.salary, job.compensation, job.pay]
    .filter(Boolean)
    .join(" ");
  const parsed = annualizePay(text);
  if (!parsed) return { ok: true, reason: "pay_not_listed", parsed: null };
  const jobAnnualInr = convertToInr(parsed.annual, parsed.currency, fx);
  const min = region?.minPay;
  if (!min || !Number.isFinite(Number(min.amount)))
    return { ok: true, reason: "no_floor", parsed };
  let floorAnnual = Number(min.amount);
  const period = min.period || "year";
  if (period === "month") floorAnnual = floorAnnual * 12;
  const floorCurrency = (min.currency || "INR").toUpperCase();
  const floorInr = floorAnnual * (fx[floorCurrency] || 1);
  if (jobAnnualInr < floorInr) {
    return {
      ok: false,
      reason: "pay_below_target",
      parsed,
      jobAnnualInr,
      floorInr,
    };
  }
  return { ok: true, reason: "pay_ok", parsed, jobAnnualInr, floorInr };
}

const ROLE_SYNONYMS = {
  "software-engineer": [
    "software engineer",
    "sde",
    "software development engineer",
    "software developer",
    "application developer",
    "programmer",
    "full stack",
    "fullstack",
    "full-stack",
  ],
  backend: [
    "backend",
    "back-end",
    "back end",
    "server-side",
    "server side",
    "api engineer",
    "api developer",
    "platform engineer",
  ],
  "ml-engineer": [
    "ml engineer",
    "machine learning",
    "machine-learning",
    "ai engineer",
    "artificial intelligence",
    "applied scientist",
    "mlops",
    "ml ops",
    "deep learning",
    "nlp engineer",
    "computer vision",
    "generative ai",
    "genai",
    "llm engineer",
    "large language model",
  ],
  devops: [
    "devops",
    "site reliability engineer",
    "sre",
    "platform engineer",
    "infrastructure engineer",
    "cloud engineer",
  ],
  data: [
    "data scientist",
    "data analyst",
    "data engineer",
    "analytics engineer",
    "data science",
  ],
  "full-stack": ["full stack", "fullstack", "full-stack"],
};

const SENIOR_TITLE_RE =
  /\b(senior|sr\.?|staff|principal|lead|manager|director|head of|architect|vp|vice president)\b/i;
const FRESHER_HINT_RE =
  /\b(fresher|new grad|new graduate|entry[- ]?level|junior|jr\.?|intern|internship|trainee|graduate|0\s*[-–]\s*2\s*years?|0\s*to\s*2\s*years?|2027 batch|batch of 2027)\b/i;

export function roleMatch(title = "", description = "", prefs = {}) {
  const t = String(title).toLowerCase();
  const d = String(description).toLowerCase();
  const families = Array.isArray(prefs.roleFamilies) ? prefs.roleFamilies : [];
  const titleKeywords = Array.isArray(prefs.titleKeywords)
    ? prefs.titleKeywords
    : [];
  const avoidTitle = Array.isArray(prefs.avoidTitleKeywords)
    ? prefs.avoidTitleKeywords
    : [
        "senior",
        "staff",
        "principal",
        "lead",
        "manager",
        "director",
        "head of",
        "architect",
      ];

  // avoid title keywords
  if (avoidTitle.some((kw) => kw && t.includes(String(kw).toLowerCase()))) {
    return {
      pass: false,
      score: 0,
      reason: "avoid_title_keyword",
      matchedIn: "title",
    };
  }

  // title-first family match
  const familyKeys = families.length ? families : Object.keys(ROLE_SYNONYMS);
  let titleHit = false;
  let matchedFamily = null;
  for (const fam of familyKeys) {
    const synonyms = ROLE_SYNONYMS[fam] || [fam];
    if (synonyms.some((s) => t.includes(s))) {
      titleHit = true;
      matchedFamily = fam;
      break;
    }
  }
  if (titleKeywords.some((kw) => kw && t.includes(String(kw).toLowerCase()))) {
    titleHit = true;
  }

  if (titleHit) {
    return {
      pass: true,
      score: 100,
      reason: "title_match",
      matchedFamily,
      matchedIn: "title",
    };
  }

  // ambiguous title -> secondary description check
  const ambiguous = /\b(engineer|developer|scientist|analyst)\b/i.test(t);
  if (ambiguous) {
    for (const fam of familyKeys) {
      const synonyms = ROLE_SYNONYMS[fam] || [fam];
      if (synonyms.some((s) => d.includes(s))) {
        return {
          pass: true,
          score: 60,
          reason: "description_secondary",
          matchedFamily: fam,
          matchedIn: "description",
        };
      }
    }
  }

  // description-only match -> not a pass (lower triage later)
  for (const fam of familyKeys) {
    const synonyms = ROLE_SYNONYMS[fam] || [fam];
    if (synonyms.some((s) => d.includes(s))) {
      return {
        pass: false,
        score: 30,
        reason: "description_only",
        matchedFamily: fam,
        matchedIn: "description",
      };
    }
  }
  return { pass: false, score: 0, reason: "role_mismatch", matchedIn: "none" };
}

export function seniorityCheck(
  title = "",
  description = "",
  maxYears = null,
  batchYear = "",
) {
  const t = String(title).toLowerCase();
  const d = `${title}\n${description}`.toLowerCase();
  const reasons = [];
  if (SENIOR_TITLE_RE.test(t)) reasons.push("senior_title");
  const years = extractYearsSimple(d);
  if (maxYears != null && years.min != null && years.min > maxYears) {
    reasons.push("experience_too_high");
  }
  if (batchYear) {
    const m = d.match(/batch of (\d{4})|graduat\w* (\d{4})|class of (\d{4})/i);
    const postedBatch = m?.[1] || m?.[2] || m?.[3];
    if (postedBatch && postedBatch !== String(batchYear)) {
      reasons.push("batch_year_mismatch");
    }
  }
  // fresher hint relaxes years
  if (FRESHER_HINT_RE.test(d) && reasons.includes("experience_too_high")) {
    // remove if min years <=2
    if (years.min != null && years.min <= 2) {
      const idx = reasons.indexOf("experience_too_high");
      if (idx >= 0) reasons.splice(idx, 1);
    }
  }
  return { ok: reasons.length === 0, reasons };
}

function extractYearsSimple(text = "") {
  const m = String(text).match(/(\d+)\s*[-–to]+\s*(\d+)\s*years?/i);
  if (m) return { min: Number(m[1]), max: Number(m[2]) };
  const m2 = String(text).match(/(\d+)\+?\s*years?/i);
  if (m2) return { min: Number(m2[1]), max: Number(m2[1]) };
  return { min: null, max: null };
}

export function extractYears(text = "") {
  return extractYearsSimple(text);
}

export function profileMatchV2(job = {}, profile = {}) {
  const prefs = (profile && (profile.preferences || profile)) || {};
  const regions = Array.isArray(prefs.regions) ? prefs.regions : [];
  const reasons = [];

  // role
  const rm = roleMatch(job.title || "", job.description || "", prefs);
  if (!rm.pass) reasons.push(rm.reason);
  // seniority
  const sm = seniorityCheck(
    job.title || "",
    job.description || "",
    prefs.maxYearsExperience ?? null,
    prefs.batchYear || "",
  );
  if (!sm.ok) reasons.push(...sm.reasons);

  // region
  const rmr = regionMatch(
    job,
    regions.length ? regions : defaultRegions(prefs),
  );
  if (!rmr.ok) reasons.push(...rmr.reasons);

  // pay per matched region
  if (rmr.matched && rmr.matched.length) {
    for (const r of rmr.matched) {
      const pm = payMatch(job, r);
      if (!pm.ok) reasons.push(pm.reason);
    }
  } else if (regions.length) {
    // unknown location already flagged; no pay filter
  }

  // abroad visa/relocation
  if (prefs.abroadOptions?.requireVisaOrRelocationMention) {
    const loc = rmr.loc;
    const isAbroad = (loc.countries || []).some((c) => c !== "IN");
    if (isAbroad && !loc.remote?.includes("worldwide")) {
      const text = `${job.title || ""}\n${job.description || ""}`.toLowerCase();
      if (
        !/visa|sponsor|relocation|open to international|global candidates/i.test(
          text,
        )
      ) {
        reasons.push("abroad_visa_or_relocation_missing");
      }
    }
  }

  // avoid/must-have
  const text = `${job.title || ""}\n${job.description || ""}`.toLowerCase();
  const avoid = Array.isArray(prefs.avoidKeywords) ? prefs.avoidKeywords : [];
  if (avoid.some((kw) => kw && text.includes(String(kw).toLowerCase().trim())))
    reasons.push("avoid_keyword");
  const mustHave = Array.isArray(prefs.mustHaveKeywords)
    ? prefs.mustHaveKeywords
    : [];
  if (
    mustHave.length &&
    !mustHave.every(
      (kw) => !kw || text.includes(String(kw).toLowerCase().trim()),
    )
  )
    reasons.push("missing_must_have");

  // dedupe reasons
  const unique = [...new Set(reasons)];
  return {
    ok: unique.length === 0,
    reasons: unique,
    role: rm,
    seniority: sm,
    region: rmr,
    pay: null,
  };
}

function defaultRegions(prefs) {
  // Back-compat single minimumCompensation -> India region
  const min = prefs.minimumCompensation;
  const regions = [];
  if (min && Number(min.amount) > 0) {
    regions.push({
      id: "india",
      label: "India",
      countries: ["IN"],
      cities: [],
      remoteScope: "country",
      minPay: {
        amount: min.amount,
        currency: min.currency || "INR",
        period: min.basis === "monthly" ? "month" : "year",
      },
      enabled: true,
    });
  }
  return regions;
}

export { ROLE_SYNONYMS, SENIOR_TITLE_RE, FRESHER_HINT_RE };
