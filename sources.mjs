/**
 * Public job discovery adapters for Greenhouse, Lever, Remotive and Arbeitnow.
 *
 * These adapters only read employer-hosted public job-board endpoints. They do
 * not sign in, scrape credentialed pages, or submit applications.
 */

const DEFAULT_TIMEOUT_MS = 12_000;
const USER_AGENT = "LocalJobSearchAgent/0.1 (public job-board discovery)";
const HTTP_CACHE = new Map();
const CIRCUITS = new Map();
const MAX_CACHE_ITEMS = 500;
const MAX_ATTEMPTS = 3;

export const JOB_SOURCE_NAMES = Object.freeze([
  "Greenhouse",
  "Lever",
  "Ashby",
  "SmartRecruiters",
  "Remotive",
  "Arbeitnow",
  "We Work Remotely",
  "Hacker News Who is Hiring",
]);

/** A source adapter implements search(config, options) and returns normalized jobs. */
export class JobSource {
  constructor(name, search) {
    if (!JOB_SOURCE_NAMES.includes(name) || typeof search !== "function") {
      throw new TypeError(
        "JobSource needs a supported name and search function",
      );
    }
    this.name = name;
    this.search = search;
  }
}

function requireSlug(value, provider) {
  const slug = String(value ?? "").trim();
  if (!slug || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(slug)) {
    throw new TypeError(
      `${provider} board slug must be a non-empty URL-safe slug`,
    );
  }
  return slug;
}

export function parseBoardInput(value) {
  const input = String(value || "").trim();
  const match = input.match(/^([a-z]+):(.+)$/i);
  if (
    match &&
    ["greenhouse", "lever", "ashby", "smartrecruiters"].includes(
      match[1].toLowerCase(),
    )
  ) {
    const board = match[2]
      .trim()
      .replace(/^\/+|\/+$/g, "")
      .split("/")[0];
    if (/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(board))
      return { provider: match[1].toLowerCase(), board };
  }
  try {
    const url = new URL(input);
    if (url.protocol !== "https:") return null;
    const hosts = {
      "boards.greenhouse.io": "greenhouse",
      "job-boards.greenhouse.io": "greenhouse",
      "jobs.lever.co": "lever",
      "jobs.ashbyhq.com": "ashby",
      "jobs.smartrecruiters.com": "smartrecruiters",
    };
    const provider = hosts[url.hostname.toLowerCase()];
    const board = url.pathname.split("/").filter(Boolean)[0] || "";
    if (provider && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(board))
      return { provider, board };
  } catch {
    /* plain text is not a URL */
  }
  return null;
}

export function removeDeadBoards(sources, boardResults = []) {
  const dead = new Set(
    boardResults
      .filter((result) => [404, 410].includes(Number(result.error?.status)))
      .map((result) => `${result.provider}:${result.board}`),
  );
  return (Array.isArray(sources) ? sources : []).filter(
    (source) => !dead.has(`${source.provider}:${source.board}`),
  );
}

function safeText(value) {
  if (value == null) return "";
  return String(value)
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function resolveDate(value) {
  if (value == null || value === "") return null;
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? null : date.toISOString();
}

function normalizeJob({ provider, boardSlug, company, raw, fetchedAt }) {
  const title = safeText(raw.title);
  const locationValue =
    provider === "greenhouse" ? raw.location?.name : raw.categories?.location;
  const descriptionValue =
    provider === "greenhouse"
      ? raw.content
      : raw.descriptionPlain || raw.description;
  const url =
    raw.absolute_url || raw.hostedUrl || raw.applyUrl || raw.url || "";

  return {
    id: `${provider}:${boardSlug}:${String(raw.id ?? raw.requisitionId ?? url)}`,
    title,
    company: safeText(company || raw.company || boardSlug),
    location: safeText(locationValue),
    description: safeText(descriptionValue),
    url: String(url),
    postedAt: resolveDate(raw.updated_at ?? raw.createdAt ?? raw.created_at),
    source: provider[0].toUpperCase() + provider.slice(1),
    sourceName: provider[0].toUpperCase() + provider.slice(1),
    sourceUrl: String(url),
    sourceId: `${provider}:${boardSlug}`,
    fetchedAt,
  };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function fetchJson(
  url,
  {
    timeoutMs = DEFAULT_TIMEOUT_MS,
    fetchImpl = fetch,
    cacheTtlMs = 0,
    retryBaseMs = 200,
    sleep = wait,
    random = Math.random,
    now = Date.now,
  } = {},
) {
  if (typeof fetchImpl !== "function")
    throw new TypeError("fetchImpl must be a function");
  const timeout = Number(timeoutMs);
  if (!Number.isFinite(timeout) || timeout < 1)
    throw new TypeError("timeoutMs must be a positive number");
  const cache = HTTP_CACHE;
  const key = String(url);
  const origin = new URL(key).origin;
  const cached = cache.get(key);
  if (cached && cacheTtlMs > 0 && now() - cached.savedAt < cacheTtlMs)
    return cached.body;
  const circuit = CIRCUITS.get(origin);
  if (circuit?.openUntil > now())
    throw new Error(`Source circuit is open for ${origin}`);

  let lastError;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    try {
      const headers = { Accept: "application/json", "User-Agent": USER_AGENT };
      if (cached?.etag) headers["If-None-Match"] = cached.etag;
      if (cached?.lastModified)
        headers["If-Modified-Since"] = cached.lastModified;
      const response = await fetchImpl(key, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(timeout),
      });
      if (response.status === 304 && cached) {
        cached.savedAt = now();
        CIRCUITS.delete(origin);
        return cached.body;
      }
      if (!response.ok) {
        const error = new Error(
          `Public job source returned HTTP ${response.status}`,
        );
        error.status = response.status;
        if (response.status < 500 && response.status !== 429) throw error;
        lastError = error;
        const retryAfter = Number(response.headers?.get?.("retry-after"));
        const backoff =
          Number.isFinite(retryAfter) && retryAfter > 0
            ? Math.min(retryAfter * 1000, 30_000)
            : retryBaseMs * 2 ** attempt * (0.75 + random() * 0.5);
        if (attempt < MAX_ATTEMPTS - 1) await sleep(backoff);
        continue;
      }
      const body = await response.json();
      cache.set(key, {
        body,
        etag: response.headers?.get?.("etag") || null,
        lastModified: response.headers?.get?.("last-modified") || null,
        savedAt: now(),
      });
      while (cache.size > MAX_CACHE_ITEMS)
        cache.delete(cache.keys().next().value);
      CIRCUITS.delete(origin);
      return body;
    } catch (error) {
      lastError = error;
      if (error.status && error.status < 500 && error.status !== 429) break;
      if (attempt < MAX_ATTEMPTS - 1) {
        await sleep(retryBaseMs * 2 ** attempt * (0.75 + random() * 0.5));
      }
    }
  }
  const failures = (CIRCUITS.get(origin)?.failures || 0) + 1;
  CIRCUITS.set(origin, {
    failures,
    openUntil: failures >= 3 ? now() + 60_000 : 0,
  });
  throw lastError || new Error("Public job source request failed");
}

export async function fetchText(url, options = {}) {
  const {
    timeoutMs = DEFAULT_TIMEOUT_MS,
    fetchImpl = fetch,
    cacheTtlMs = 0,
    retryBaseMs = 200,
    sleep = wait,
    random = Math.random,
    now = Date.now,
  } = options;
  const key = String(url);
  const origin = new URL(key).origin;
  const cached = HTTP_CACHE.get(key);
  if (cached && cacheTtlMs > 0 && now() - cached.savedAt < cacheTtlMs)
    return cached.body;
  if (CIRCUITS.get(origin)?.openUntil > now())
    throw new Error(`Source circuit is open for ${origin}`);
  let lastError;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    try {
      const headers = {
        Accept: "application/rss+xml, application/xml, text/xml",
        "User-Agent": USER_AGENT,
      };
      if (cached?.etag) headers["If-None-Match"] = cached.etag;
      if (cached?.lastModified)
        headers["If-Modified-Since"] = cached.lastModified;
      const response = await fetchImpl(key, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status === 304 && cached) {
        cached.savedAt = now();
        return cached.body;
      }
      if (!response.ok) {
        const error = new Error(
          `Public job source returned HTTP ${response.status}`,
        );
        error.status = response.status;
        if (response.status < 500 && response.status !== 429) throw error;
        lastError = error;
        if (attempt < MAX_ATTEMPTS - 1)
          await sleep(retryBaseMs * 2 ** attempt * (0.75 + random() * 0.5));
        continue;
      }
      const body = await response.text();
      HTTP_CACHE.set(key, {
        body,
        etag: response.headers?.get?.("etag") || null,
        lastModified: response.headers?.get?.("last-modified") || null,
        savedAt: now(),
      });
      CIRCUITS.delete(origin);
      return body;
    } catch (error) {
      lastError = error;
      if (error.status && error.status < 500 && error.status !== 429) break;
      if (attempt < MAX_ATTEMPTS - 1)
        await sleep(retryBaseMs * 2 ** attempt * (0.75 + random() * 0.5));
    }
  }
  const failures = (CIRCUITS.get(origin)?.failures || 0) + 1;
  CIRCUITS.set(origin, {
    failures,
    openUntil: failures >= 3 ? now() + 60_000 : 0,
  });
  throw lastError || new Error("Public job source request failed");
}

function xmlText(value = "") {
  return safeText(
    String(value)
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
      .replace(/&apos;/gi, "'")
      .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n))),
  );
}

export async function fetchWeWorkRemotely(options = {}) {
  const xml = await fetchText(
    "https://weworkremotely.com/categories/remote-programming-jobs.rss",
    { ...options, cacheTtlMs: options.cacheTtlMs ?? 6 * 60 * 60 * 1000 },
  );
  const entries = [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)]
    .map(([, item]) => {
      const read = (tag) =>
        xmlText(
          item.match(
            new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"),
          )?.[1] || "",
        );
      const url = read("link");
      const title = read("title");
      const [company, ...roleParts] = title.split(":");
      return {
        id: `weworkremotely:${url}`,
        title: roleParts.join(":").trim() || title,
        company: company?.trim() || "",
        location: "Remote — confirm eligible countries",
        description: read("description"),
        url,
        source: "We Work Remotely",
        sourceName: "We Work Remotely",
        sourceUrl: url,
        postedAt: resolveDate(read("pubDate")),
        remote: true,
        demo: false,
        status: "new",
        updatedAt: new Date().toISOString(),
      };
    })
    .filter((job) => job.title && /^https:\/\//i.test(job.url));
  return entries;
}

export async function fetchHackerNewsHiring(options = {}) {
  const root = "https://hn.algolia.com/api/v1";
  const threads = await fetchJson(
    `${root}/search?tags=story&query=${encodeURIComponent("Ask HN: Who is hiring")}&hitsPerPage=10`,
    { ...options, cacheTtlMs: options.cacheTtlMs ?? 6 * 60 * 60 * 1000 },
  );
  const thread = (threads.hits || [])
    .filter((hit) => /who is hiring/i.test(hit.title || ""))
    .sort((a, b) => Number(b.created_at_i) - Number(a.created_at_i))[0];
  if (!thread?.objectID) return [];
  const results = [];
  for (let page = 0; page < 5; page += 1) {
    const payload = await fetchJson(
      `${root}/search?tags=comment,story_${thread.objectID}&hitsPerPage=100&page=${page}`,
      options,
    );
    for (const hit of payload.hits || []) {
      const description = xmlText(hit.comment_text || "");
      if (
        !/engineer|developer|machine learning|backend|devops|software/i.test(
          description,
        )
      )
        continue;
      const firstLine = description.split(/[\n<]/, 1)[0].trim();
      const url = `https://news.ycombinator.com/item?id=${hit.objectID}`;
      results.push({
        id: `hn:${hit.objectID}`,
        title: firstLine.slice(0, 160) || "Hiring post",
        company: firstLine.split(/\s[-|—]\s/)[0].slice(0, 100),
        location: "See hiring post",
        description,
        url,
        source: "Hacker News Who is Hiring",
        sourceName: "Hacker News Who is Hiring",
        sourceUrl: url,
        postedAt: resolveDate(hit.created_at),
        remote: /remote|anywhere|worldwide/i.test(description),
        demo: false,
        status: "new",
        updatedAt: new Date().toISOString(),
      });
    }
    if (
      results.length >= Number(payload.nbHits || 0) ||
      (payload.hits || []).length < 100
    )
      break;
  }
  return results;
}

/** Fetch and normalize jobs from one public Greenhouse board. */
export async function fetchGreenhouseBoard(boardSlug, options = {}) {
  const slug = requireSlug(boardSlug, "Greenhouse");
  const endpoint = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs?content=true`;
  const fetchedAt = new Date().toISOString();
  const payload = await fetchJson(endpoint, options);
  if (!payload || !Array.isArray(payload.jobs)) {
    throw new Error(`Greenhouse board ${slug} returned an unexpected response`);
  }
  const company = options.company || payload.name || slug;
  return payload.jobs
    .map((raw) =>
      normalizeJob({
        provider: "greenhouse",
        boardSlug: slug,
        company,
        raw,
        fetchedAt,
      }),
    )
    .filter((job) => job.title && job.url);
}

/** Fetch and normalize jobs from one public Lever postings site. */
export async function fetchLeverBoard(boardSlug, options = {}) {
  const slug = requireSlug(boardSlug, "Lever");
  const endpoint = `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`;
  const fetchedAt = new Date().toISOString();
  const payload = await fetchJson(endpoint, options);
  if (!Array.isArray(payload)) {
    throw new Error(`Lever board ${slug} returned an unexpected response`);
  }
  const company = options.company || slug;
  return payload
    .map((raw) =>
      normalizeJob({
        provider: "lever",
        boardSlug: slug,
        company,
        raw,
        fetchedAt,
      }),
    )
    .filter((job) => job.title && job.url);
}

/** Fetch published jobs from an employer's public Ashby job board. */
export async function fetchAshbyBoard(boardSlug, options = {}) {
  const slug = requireSlug(boardSlug, "Ashby");
  const endpoint = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}?includeCompensation=true`;
  const payload = await fetchJson(endpoint, options);
  if (!payload || !Array.isArray(payload.jobs)) {
    throw new Error(`Ashby board ${slug} returned an unexpected response`);
  }
  return payload.jobs
    .filter((raw) => raw.isListed !== false)
    .map((raw) => ({
      id: `ashby:${slug}:${raw.id || raw.jobUrl || raw.title}`,
      title: safeText(raw.title),
      company: safeText(options.company || slug),
      location: safeText(raw.location),
      description: safeText(raw.descriptionPlain || raw.descriptionHtml),
      url: String(raw.jobUrl || raw.applyUrl || ""),
      applyUrl: String(raw.applyUrl || raw.jobUrl || ""),
      compensation: safeText(
        payload.compensation?.scrapeableCompensationSalarySummary ||
          payload.compensation?.compensationTierSummary ||
          "",
      ),
      postedAt: resolveDate(raw.publishedAt),
      source: "Ashby",
      sourceName: "Ashby",
      sourceUrl: String(raw.jobUrl || ""),
      sourceId: `ashby:${slug}`,
      employmentType: safeText(raw.employmentType),
      remote: Boolean(raw.isRemote),
      workplaceType: safeText(raw.workplaceType),
      fetchedAt: new Date().toISOString(),
    }))
    .filter((job) => job.title && job.url);
}

/** Fetch public postings from a SmartRecruiters company board. */
export async function fetchSmartRecruitersBoard(boardSlug, options = {}) {
  const slug = requireSlug(boardSlug, "SmartRecruiters");
  const jobs = [];
  for (let offset = 0; offset < 300; offset += 100) {
    const endpoint = `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(slug)}/postings?destination=PUBLIC&limit=100&offset=${offset}`;
    const payload = await fetchJson(endpoint, options);
    if (!payload || !Array.isArray(payload.content)) {
      throw new Error(
        `SmartRecruiters board ${slug} returned an unexpected response`,
      );
    }
    jobs.push(
      ...payload.content
        .map((raw) => ({
          id: `smartrecruiters:${slug}:${raw.id}`,
          title: safeText(raw.name),
          company: safeText(options.company || raw.company?.name || slug),
          location: safeText(
            raw.location?.fullLocation ||
              raw.location?.city ||
              raw.location?.country,
          ),
          description: safeText(
            raw.jobAd?.sections?.jobDescription?.text || "",
          ),
          url: String(
            raw.ref || `https://jobs.smartrecruiters.com/${slug}/${raw.id}`,
          ),
          compensation: safeText(raw.compensation?.salary || ""),
          postedAt: resolveDate(raw.releasedDate),
          source: "SmartRecruiters",
          sourceName: "SmartRecruiters",
          sourceUrl: String(raw.ref || ""),
          sourceId: `smartrecruiters:${slug}`,
          employmentType: safeText(raw.typeOfEmployment?.label || ""),
          remote: /remote/i.test(
            String(raw.location?.remote || raw.location?.fullLocation || ""),
          ),
          fetchedAt: new Date().toISOString(),
        }))
        .filter((job) => job.title && job.url),
    );
    if (
      payload.content.length < 100 ||
      jobs.length >= Number(payload.totalFound || 0)
    )
      break;
  }
  return jobs;
}

function inferredRole(text = "") {
  const value = String(text).toLowerCase();
  if (/devops|site reliability|\bsre\b|platform engineer/.test(value))
    return "DevOps / SRE";
  if (/generative ai|\bgenai\b|\bllm\b|large language model/.test(value))
    return "GenAI / LLM";
  if (
    /machine learning|\bml engineer|\bai engineer|artificial intelligence/.test(
      value,
    )
  )
    return "AI / ML";
  if (/software engineer|backend|back-end|\bswe\b/.test(value))
    return "Software Engineering";
  return "Other";
}
function normalizeRemotive(raw) {
  const title = safeText(raw.title),
    company = safeText(raw.company_name),
    description = safeText(raw.description);
  return {
    id: `remotive:${raw.id}`,
    title,
    company,
    role: inferredRole(`${title} ${raw.category} ${raw.tags?.join(" ")}`),
    location: safeText(
      raw.candidate_required_location || "Remote — hiring locations not stated",
    ),
    description,
    url: String(raw.url || ""),
    compensation: safeText(raw.salary || ""),
    postedAt: resolveDate(raw.publication_date),
    skills: Array.isArray(raw.tags) ? raw.tags.join(", ") : "",
    source: "Remotive",
    sourceName: "Remotive",
    sourceUrl: String(raw.url || ""),
    employmentType: safeText(raw.job_type || ""),
    remote: true,
    demo: false,
    status: "new",
    updatedAt: new Date().toISOString(),
  };
}
function normalizeArbeitnow(raw) {
  const title = safeText(raw.title),
    company = safeText(raw.company_name),
    description = safeText(raw.description);
  return {
    id: `arbeitnow:${raw.slug || raw.url}`,
    title,
    company,
    role: inferredRole(`${title} ${raw.tags?.join(" ")}`),
    location: safeText(
      raw.location ||
        (raw.remote
          ? "Remote — hiring locations not stated"
          : "Location not stated"),
    ),
    description,
    url: String(raw.url || ""),
    compensation: "",
    postedAt: resolveDate(
      raw.created_at ? Number(raw.created_at) * 1000 : null,
    ),
    skills: Array.isArray(raw.tags) ? raw.tags.join(", ") : "",
    source: "Arbeitnow",
    sourceName: "Arbeitnow",
    sourceUrl: String(raw.url || ""),
    employmentType: Array.isArray(raw.job_types)
      ? raw.job_types.join(", ")
      : "",
    remote: !!raw.remote,
    demo: false,
    status: "new",
    updatedAt: new Date().toISOString(),
  };
}
const SEARCH_STOP_WORDS = new Set(
  "find search look for me some a an the in on at to from that which who roles role jobs job opening openings position positions work working remote hybrid onsite in india india-based based anywhere worldwide global entry level graduate junior senior salary pay paying paid over above more than with and or".split(
    " ",
  ),
);
export function promptTerms(prompt = "") {
  return (
    String(prompt)
      .toLowerCase()
      .replace(/india-based/g, " ")
      .match(/[a-z0-9+#.-]{2,}/g)
      ?.filter((x) => !SEARCH_STOP_WORDS.has(x) && !/^\d/.test(x))
      .slice(0, 12) || []
  );
}
export function rankJobForPrompt(job, terms = []) {
  const title = String(job.title || "").toLowerCase(),
    text =
      `${title} ${job.role || ""} ${job.skills || ""} ${job.description || ""} ${job.location || ""}`.toLowerCase();
  const normalizedTerms = [
    ...new Set(
      terms
        .map((term) => String(term).toLowerCase())
        .filter((term) => term.length > 1),
    ),
  ];
  const titleMatches = normalizedTerms.filter((term) => title.includes(term));
  const textMatches = normalizedTerms.filter(
    (term) => !title.includes(term) && text.includes(term),
  );
  const titleScore = Math.min(60, titleMatches.length * 12);
  const descriptionScore = Math.min(24, textMatches.length * 4);
  const exactPhrase = String(terms.join(" ")).trim().toLowerCase();
  const phraseScore =
    exactPhrase.length > 7 &&
    (title.includes(exactPhrase) ||
      String(job.role || "")
        .toLowerCase()
        .includes(exactPhrase))
      ? 16
      : 0;
  return {
    score: Math.min(100, titleScore + descriptionScore + phraseScore),
    reasons: [
      ...titleMatches.slice(0, 4).map((term) => `Title matches “${term}”`),
      ...textMatches.slice(0, 4).map((term) => `Posting mentions “${term}”`),
      ...(phraseScore ? ["Exact role phrase match"] : []),
    ],
  };
}
/** Search public no-key feeds, merge selected first-party boards, rank against a free-text user request. */
export async function searchPublicJobs(
  { prompt, providers = ["remotive", "arbeitnow"], boards = [] } = {},
  options = {},
) {
  const terms = promptTerms(prompt);
  if (!terms.length)
    throw new TypeError("Describe a role, skill, or location to search.");
  const tasks = [];
  if (providers.includes("remotive"))
    tasks.push(
      (async () => {
        const url = "https://remotive.com/api/remote-jobs?limit=100";
        const payload = await fetchJson(url, {
          ...options,
          cacheTtlMs: options.remotiveCacheTtlMs ?? 6 * 60 * 60 * 1000,
        });
        return {
          source: "Remotive",
          jobs: (payload.jobs || []).map(normalizeRemotive),
          error: null,
        };
      })().catch((error) => ({
        source: "Remotive",
        jobs: [],
        error: error.message,
      })),
    );
  if (providers.includes("arbeitnow"))
    tasks.push(
      (async () => {
        const pages = [];
        let url = "https://www.arbeitnow.com/api/job-board-api";
        for (let i = 0; i < 3 && url; i++) {
          const payload = await fetchJson(url, options);
          pages.push(...(payload.data || []));
          url = payload.links?.next || "";
        }
        return {
          source: "Arbeitnow",
          jobs: pages.map(normalizeArbeitnow),
          error: null,
        };
      })().catch((error) => ({
        source: "Arbeitnow",
        jobs: [],
        error: error.message,
      })),
    );
  if (providers.includes("weworkremotely"))
    tasks.push(
      fetchWeWorkRemotely(options).then(
        (jobs) => ({ source: "We Work Remotely", jobs, error: null }),
        (error) => ({
          source: "We Work Remotely",
          jobs: [],
          error: error.message,
        }),
      ),
    );
  if (providers.includes("hackernews"))
    tasks.push(
      fetchHackerNewsHiring(options).then(
        (jobs) => ({ source: "Hacker News Who is Hiring", jobs, error: null }),
        (error) => ({
          source: "Hacker News Who is Hiring",
          jobs: [],
          error: error.message,
        }),
      ),
    );
  const firstParty = boards.filter((x) =>
    ["greenhouse", "lever", "ashby", "smartrecruiters"].includes(x.provider),
  );
  if (firstParty.length)
    tasks.push(
      discoverJobs(
        {
          greenhouse: firstParty
            .filter((x) => x.provider === "greenhouse")
            .map((x) => ({ slug: x.board, company: x.company })),
          lever: firstParty
            .filter((x) => x.provider === "lever")
            .map((x) => ({ slug: x.board, company: x.company })),
          ashby: firstParty
            .filter((x) => x.provider === "ashby")
            .map((x) => ({ slug: x.board, company: x.company })),
          smartrecruiters: firstParty
            .filter((x) => x.provider === "smartrecruiters")
            .map((x) => ({ slug: x.board, company: x.company })),
        },
        options,
      ).then((result) => ({
        source: "Configured company boards",
        jobs: result.jobs,
        error:
          result.boards
            .filter((x) => x.error)
            .map((x) => `${x.provider}:${x.board} ${x.error.message}`)
            .join("; ") || null,
      })),
    );
  const results = await Promise.all(tasks);
  const byUrl = new Map();
  for (const result of results)
    for (const job of result.jobs) {
      if (!job.url) continue;
      const relevance = rankJobForPrompt(job, terms);
      if (relevance.score <= 0) continue;
      const prior = byUrl.get(job.url);
      if (!prior || relevance.score > prior.searchRank)
        byUrl.set(job.url, {
          ...job,
          searchRank: relevance.score,
          searchMatchReasons: relevance.reasons,
        });
    }
  return {
    jobs: [...byUrl.values()]
      .sort((a, b) => b.searchRank - a.searchRank)
      .slice(0, 100),
    sources: results.map(({ source, error, jobs }) => ({
      source,
      error,
      count: jobs.length,
    })),
    terms,
  };
}

/**
 * Fetch configured boards concurrently. Per-board errors are returned instead
 * of failing the entire run. Config shape:
 * { greenhouse|lever|ashby|smartrecruiters: [{ slug, company? }] }
 */
export async function discoverJobs(config = {}, options = {}) {
  const boards = [
    ...(config.greenhouse ?? []).map((board) => ({
      provider: "greenhouse",
      ...board,
    })),
    ...(config.lever ?? []).map((board) => ({ provider: "lever", ...board })),
    ...(config.ashby ?? []).map((board) => ({ provider: "ashby", ...board })),
    ...(config.smartrecruiters ?? []).map((board) => ({
      provider: "smartrecruiters",
      ...board,
    })),
  ];
  const results = await Promise.all(
    boards.map(async (board) => {
      try {
        const fetchBoard =
          board.provider === "greenhouse"
            ? fetchGreenhouseBoard
            : board.provider === "lever"
              ? fetchLeverBoard
              : board.provider === "ashby"
                ? fetchAshbyBoard
                : board.provider === "smartrecruiters"
                  ? fetchSmartRecruitersBoard
                  : null;
        if (!fetchBoard)
          throw new TypeError(`Unsupported public source: ${board.provider}`);
        const jobs = await fetchBoard(board.slug, {
          ...options,
          company: board.company,
        });
        return {
          board: board.slug,
          provider: board.provider,
          jobs,
          error: null,
        };
      } catch (cause) {
        return {
          board: board.slug ?? null,
          provider: board.provider ?? null,
          jobs: [],
          error: {
            name: cause?.name || "Error",
            message: cause?.message || "Job source request failed",
            status: cause?.status ?? null,
          },
        };
      }
    }),
  );

  const jobs = results.flatMap((result) => result.jobs);
  const seen = new Set();
  const uniqueJobs = jobs.filter((job) => {
    const key = job.url.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return {
    jobs: uniqueJobs,
    boards: results,
    fetchedAt: new Date().toISOString(),
  };
}

export default {
  fetchGreenhouseBoard,
  fetchLeverBoard,
  discoverJobs,
  searchPublicJobs,
};
