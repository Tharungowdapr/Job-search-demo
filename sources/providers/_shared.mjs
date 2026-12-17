/**
 * Shared HTTP/parser helpers for job-board providers.
 * Adapted (MIT) for Northstar from career-ops `providers/_http.mjs`,
 * `providers/_http-cache.mjs`, `providers/_host-pacing.mjs`,
 * `providers/_html-to-text.mjs` and `providers/_safe-url.mjs`
 * (Copyright (c) 2026 Santiago Fernández de Valderrama) and ai-job-search
 * `tools/security_guards.py` (Copyright (c) 2026 Mads Lorentzen and
 * ai-job-search contributors). See NOTICE.md and docs/ATTRIBUTION.md.
 */
import { guardedFetch, headerValue } from "../../security/fetch-guard.mjs";
import { createRobotsChecker } from "../../security/robots.mjs";
import { parsePay } from "../../core/pay.mjs";

const hostQueues = new Map();
const httpCache = new Map();

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function htmlToText(html = "") {
  return String(html || "")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6])>/gi, "\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** India-aware location + remote normalizer. */
export function normalizeLocation(raw = "", extra = "") {
  const source = `${raw || ""} ${extra || ""}`.trim();
  const lower = source.toLowerCase();
  const aliases = [
    ["bengaluru", /\bbengaluru\b|\bbangalore\b|\bblr\b/],
    ["hyderabad", /\bhyderabad\b|\bsecunderabad\b/],
    ["pune", /\bpune\b/],
    ["mumbai", /\bmumbai\b|\bbombay\b|\bnavi mumbai\b/],
    ["chennai", /\bchennai\b|\bmadras\b/],
    ["gurugram", /\bgurugram\b|\bgurgaon\b/],
    ["noida", /\bnoida\b/],
    ["delhi", /\bnew delhi\b|\bdelhi\b/],
    ["kolkata", /\bkolkata\b|\bcalcutta\b/],
    ["ahmedabad", /\bahmedabad\b/],
    ["kochi", /\bkochi\b|\bcochin\b/],
    ["jaipur", /\bjaipur\b/],
    ["indore", /\bindore\b/],
    ["chandigarh", /\bchandigarh\b/],
  ];
  let city = aliases.find(([, pattern]) => pattern.test(lower))?.[0] || "";
  if (!city && /india|bharat/.test(lower)) city = "";
  let remote =
    /\bremote\b|\banywhere\b|\bwork from home\b|\bwfh\b|\bdistributed\b/.test(
      lower,
    );
  let country = "";
  if (
    /\bindia\b|\bistanbul\b/.test(lower) &&
    !/us only|usa only|united states only/.test(lower)
  )
    country = "India";
  if (/\b(usa|united states|us only|us-remote)\b/.test(lower))
    country = country || "United States";
  if (/\b(uk|united kingdom)\b/.test(lower))
    country = country || "United Kingdom";
  if (/\b(eu|europe)\b/.test(lower)) country = country || "Europe";
  // "Remote - US only" is not India-remote.
  const indiaRemote =
    remote &&
    /\(\s*india\b|india[ -]remote|remote[ -]*(?:in|india)\b|anywhere in india/.test(
      lower,
    );
  const usOnly =
    remote &&
    /remote[^\n]{0,20}\b(?:us|usa|united states|canada|uk)\b[^\n]{0,12}(?:only|based)\b/.test(
      lower,
    );
  if (remote && usOnly && !indiaRemote) country = country || "United States";
  if (indiaRemote) {
    country = "India";
    remote = true;
  }
  const displayCity = city ? city.charAt(0).toUpperCase() + city.slice(1) : "";
  const normalized =
    [displayCity, country].filter(Boolean).join(", ") ||
    (remote ? "Remote" : source.slice(0, 80));
  return { location: normalized, city, country, remote, indiaRemote, usOnly };
}

export function normalizeSalaryText(text = "") {
  if (!text) return "";
  const value = String(text).replace(/\s+/g, " ").trim().slice(0, 220);
  return parsePay(value) ? value : value;
}

/** RSS/Atom item parser (dependency-free). */
export function parseRss(
  xml = "",
  { source = "rss", sourceName = "RSS" } = {},
) {
  const items = [];
  const blocks = String(xml).match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) || [];
  const decode = (value = "") =>
    htmlToText(
      String(value)
        .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
        .replace(/&amp;/g, "&"),
    );
  for (const block of blocks) {
    const pick = (tag) =>
      new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i").exec(
        block,
      )?.[1] || "";
    const linkTag = pick("link");
    const linkHref = /<link[^>]*href=["']([^"']+)["']/i.exec(block)?.[1];
    const url = decode(linkTag).match(/https?:\/\/\S+/)?.[0] || linkHref || "";
    const title = decode(pick("title")).split("\n")[0];
    if (!title || !url) continue;
    const description = decode(
      pick("description") || pick("content") || pick("summary"),
    );
    const dated = pick("pubDate") || pick("published") || pick("updated");
    const posted = dated ? new Date(decode(dated)).toISOString() : null;
    const region = pick("region") || pick("country") || "";
    const loc = normalizeLocation(decode(region) || description.slice(0, 120));
    items.push({
      externalId: decode(pick("guid")) || url,
      title,
      company:
        decode(pick("company") || pick("author") || pick("tt:company") || "") ||
        title.split(" at ")[1] ||
        sourceName,
      location: loc.location,
      remote: loc.remote,
      url,
      applyUrl: url,
      postedAt:
        posted && !Number.isNaN(new Date(posted).getTime())
          ? posted
          : undefined,
      description,
      salaryText: normalizeSalaryText(
        description.match(
          /(?:[$₹€£]|USD|INR|EUR)\s?[\d,.]+\s?(?:k|lpa|lakhs?|cr(?:ore)?|per month|\/month|\/yr|per year)?/i,
        )?.[0] || "",
      ),
      employmentType: "",
      ats: source,
    });
  }
  return items;
}

/** Per-host pacing with jitter, default 1 req/sec/host (career-ops style). */
export async function paceHost(
  host,
  {
    minIntervalMs = 1000,
    jitterMs = 250,
    now = () => Date.now(),
    sleepImpl = sleep,
    random = Math.random,
  } = {},
) {
  if (!host) return;
  const last = hostQueues.get(host) || 0;
  const wait = last + minIntervalMs + Math.floor(random() * jitterMs) - now();
  if (wait > 0) await sleepImpl(wait);
  hostQueues.set(host, Math.max(now(), last + minIntervalMs));
}

export function createHttpClient({
  fetchImpl = fetch,
  resolver = null,
  robots = createRobotsChecker({
    fetchRobots: async (url) => {
      const r = await guardedFetch(url, {
        fetchImpl,
        resolver,
        allowedHosts: null,
      });
      return { status: r.status || 0, text: r.text || "" };
    },
  }),
  allowedHosts = null,
  userAgent = null,
  maxBytes = 2 * 1024 * 1024,
  timeoutMs = 20_000,
  pacing = true,
  retries = 2,
  now = () => Date.now(),
  sleepImpl = sleep,
  cacheStore = httpCache,
} = {}) {
  async function request(
    url,
    {
      method = "GET",
      headers = {},
      body = null,
      kind = "api",
      maxRedirects,
      useCache = true,
      source: _source = "",
    } = {},
  ) {
    const parsed = new URL(url);
    if (pacing) await paceHost(parsed.hostname, { now, sleepImpl });
    if (kind !== "api") {
      const verdict = await robots.check(url);
      if (!verdict.allowed) {
        const error = new Error(
          `robots.txt disallows ${url} (${verdict.reason})`,
        );
        error.code = "ROBOTS_DISALLOWED";
        throw error;
      }
    }
    const cacheKey = `${method} ${url}`;
    const cached = useCache ? cacheStore.get(cacheKey) : null;
    if (cached && cached.expiresAt > now()) return { ...cached, cached: true };
    const requestHeaders = { ...headers };
    if (cached?.etag) requestHeaders["if-none-match"] = cached.etag;
    if (cached?.lastModified)
      requestHeaders["if-modified-since"] = cached.lastModified;
    if (userAgent) requestHeaders["user-agent"] = userAgent;
    let lastError;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      const result = await guardedFetch(url, {
        fetchImpl,
        resolver,
        allowedHosts,
        method,
        headers: requestHeaders,
        body,
        timeoutMs,
        maxBytes,
        maxRedirects,
      });
      if (result.status === 304 && cached) {
        const refreshed = { ...cached, expiresAt: now() + 10 * 60_000 };
        cacheStore.set(cacheKey, refreshed);
        return { ...refreshed, cached: true };
      }
      if (result.ok) {
        const etag = headerValue(result.headers, "etag");
        const lastModified = headerValue(result.headers, "last-modified");
        const cacheControl = String(
          headerValue(result.headers, "cache-control") || "",
        );
        const maxAge = Number(cacheControl.match(/max-age=(\d+)/)?.[1] || 0);
        const ttl = maxAge ? maxAge * 1000 : 5 * 60_000;
        cacheStore.set(cacheKey, {
          text: result.text,
          status: result.status,
          etag,
          lastModified,
          expiresAt: now() + ttl,
        });
        return result;
      }
      lastError = Object.assign(
        new Error(
          `HTTP ${result.status || 0} for ${url}${result.reason ? ` (${result.reason})` : ""}`,
        ),
        {
          status: result.status || 0,
          reason: result.reason,
          blocked: result.blocked,
          body: result.text,
        },
      );
      const retryable =
        result.status === 429 || (result.status >= 500 && result.status < 600);
      if (result.blocked || !retryable || attempt === retries) break;
      const retryAfter = Number(headerValue(result.headers, "retry-after"));
      const waitMs =
        Number.isFinite(retryAfter) && retryAfter > 0
          ? Math.min(retryAfter * 1000, 30_000)
          : Math.min(1000 * 2 ** attempt, 8000);
      await sleepImpl(waitMs);
    }
    throw lastError;
  }
  return {
    async json(url, options = {}) {
      const result = await request(url, options);
      try {
        return JSON.parse(result.text);
      } catch {
        const error = new Error(`Invalid JSON from ${url}`);
        error.code = "INVALID_JSON";
        throw error;
      }
    },
    async text(url, options = {}) {
      return (await request(url, options)).text;
    },
  };
}

export function absoluteUrl(base, value) {
  try {
    return new URL(value, base).toString();
  } catch {
    return value;
  }
}

export function isCloudflareBlocked(status, body = "") {
  return (
    [403, 503, 520, 521, 522, 523, 524].includes(status) &&
    /cloudflare|cf-chl|challenge-platform|just a moment|attention required/i.test(
      String(body || ""),
    )
  );
}
