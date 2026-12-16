/**
 * robots.mjs — fail-closed robots.txt checker (RFC 9309).
 * Adapted (MIT) for Northstar from career-ops `robots-check.mjs`
 * (Copyright (c) 2026 Santiago Fernández de Valderrama) and
 * ai-job-search `tools/robots_check.py`
 * (Copyright (c) 2026 Mads Lorentzen and ai-job-search contributors).
 * See NOTICE.md and docs/ATTRIBUTION.md.
 *
 * Rules: longest-match wins; on equal length Disallow wins; supports `*`
 * wildcards and `$` end anchor; 24h cache; network error or 5xx = disallow
 * (fail closed); 4xx (except 429) = allow all per RFC 9309.
 */
export const PRODUCT_TOKEN = "northstar";
export const ROBOTS_TTL_MS = 24 * 60 * 60 * 1000;
export const ROBOTS_MAX_BYTES = 500 * 1024;

function normalizePattern(pattern) {
  return pattern.replace(/%2[fF]/g, "/").replace(/\/{2,}/g, "/");
}

function patternToRegex(pattern) {
  const anchoredEnd = pattern.endsWith("$");
  const body = anchoredEnd ? pattern.slice(0, -1) : pattern;
  let out = "";
  for (const char of body) {
    if (char === "*") out += ".*";
    else if (/[.+?^${}()|[\]\\]/.test(char)) out += `\\${char}`;
    else out += char;
  }
  return new RegExp(`^${out}${anchoredEnd ? "$" : ""}`);
}

function pathOf(target) {
  try {
    const url = new URL(target, "https://example.invalid");
    return normalizePattern(`${url.pathname}${url.search}`);
  } catch {
    return "/";
  }
}

/** Parse robots.txt into groups. */
export function parseRobots(text = "") {
  const groups = [];
  let current = null;
  let lastWasAgent = false;
  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const separator = line.indexOf(":");
    if (separator < 0) continue;
    const key = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();
    if (key === "user-agent") {
      if (!lastWasAgent || !current) {
        current = { agents: [], rules: [], crawlDelay: null };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current) continue;
    if (key === "allow" || key === "disallow") {
      if (value === "") continue; // empty Disallow means allow all
      current.rules.push({ type: key, pattern: value });
    } else if (key === "crawl-delay") {
      const delay = Number(value);
      if (Number.isFinite(delay) && delay >= 0)
        current.crawlDelay = delay * 1000;
    }
  }
  return groups;
}

export function isAllowedByRules(rules, path) {
  const target = normalizePattern(path);
  let best = null;
  for (const rule of rules) {
    const pattern = normalizePattern(rule.pattern);
    if (!patternToRegex(pattern).test(target)) continue;
    const length = pattern.replace(/\*|\$$/g, "").length;
    if (
      !best ||
      length > best.length ||
      (length === best.length &&
        rule.type === "disallow" &&
        best.type !== "disallow")
    )
      best = { type: rule.type, pattern, length };
  }
  if (!best) return true;
  return best.type !== "disallow";
}

export function evaluateRobots(groups, target, token = PRODUCT_TOKEN) {
  const tokenLower = String(token).toLowerCase();
  const specific = groups.filter((group) =>
    group.agents.some((agent) => agent !== "*" && tokenLower.includes(agent)),
  );
  const wildcard = groups.filter((group) => group.agents.includes("*"));
  const chosen = specific.length ? specific : wildcard;
  const rules = chosen.flatMap((group) => group.rules);
  const crawlDelays = chosen
    .map((group) => group.crawlDelay)
    .filter((value) => value != null);
  return {
    allowed: isAllowedByRules(rules, pathOf(target)),
    matchedGroups: chosen.length,
    crawlDelayMs: crawlDelays.length ? Math.max(...crawlDelays) : null,
    rules,
  };
}

export function createRobotsChecker({
  fetchRobots = null,
  userAgent = `NorthstarJobAgent/1.0 (+https://github.com/northstar-job-agent)`,
  cacheTtlMs = ROBOTS_TTL_MS,
  now = () => Date.now(),
} = {}) {
  const cache = new Map();
  const fetchImpl =
    fetchRobots ||
    (async (url) => {
      const response = await fetch(url, {
        headers: { "user-agent": userAgent, accept: "text/plain" },
        redirect: "follow",
        signal: AbortSignal.timeout(8000),
      });
      const text = response.ok
        ? (await response.text()).slice(0, ROBOTS_MAX_BYTES)
        : "";
      return { status: response.status, text };
    });

  async function robotsFor(origin) {
    const cached = cache.get(origin);
    if (cached && cached.expiresAt > now()) return cached;
    let entry;
    try {
      const response = await fetchImpl(`${origin}/robots.txt`);
      const status = Number(response?.status ?? 0);
      if (status >= 200 && status < 300) {
        const groups = parseRobots(response.text || "");
        entry = { status, groups, allowAll: false, failClosed: false };
      } else if (status >= 300 && status < 500 && status !== 429) {
        // RFC 9309: unavailable (4xx) means no restrictions.
        entry = { status, groups: [], allowAll: true, failClosed: false };
      } else {
        // 429, 5xx, unexpected status: fail closed for this request, short cache.
        entry = { status, groups: [], allowAll: false, failClosed: true };
        cache.set(origin, {
          ...entry,
          expiresAt: now() + Math.min(cacheTtlMs, 10 * 60_000),
        });
        return cache.get(origin);
      }
    } catch (error) {
      entry = {
        status: 0,
        groups: [],
        allowAll: false,
        failClosed: true,
        error: error.message,
      };
      cache.set(origin, {
        ...entry,
        expiresAt: now() + Math.min(cacheTtlMs, 10 * 60_000),
      });
      return cache.get(origin);
    }
    entry.expiresAt = now() + cacheTtlMs;
    cache.set(origin, entry);
    return entry;
  }

  return {
    async check(target, { token = PRODUCT_TOKEN } = {}) {
      let url;
      try {
        url = new URL(target);
      } catch {
        return { allowed: false, reason: "invalid_url", failClosed: true };
      }
      if (url.protocol !== "https:" && url.protocol !== "http:")
        return {
          allowed: false,
          reason: "unsupported_scheme",
          failClosed: true,
        };
      const entry = await robotsFor(url.origin);
      if (entry.failClosed)
        return {
          allowed: false,
          reason: "robots_unreachable_fail_closed",
          status: entry.status,
          failClosed: true,
        };
      if (entry.allowAll)
        return {
          allowed: true,
          reason: "robots_missing_or_4xx",
          status: entry.status,
        };
      const evaluated = evaluateRobots(entry.groups, target, token);
      return {
        allowed: evaluated.allowed,
        reason: evaluated.allowed
          ? "allowed_by_robots"
          : "disallowed_by_robots",
        crawlDelayMs: evaluated.crawlDelayMs,
        status: entry.status,
      };
    },
    clearCache() {
      cache.clear();
    },
  };
}

const defaultChecker = createRobotsChecker();
export function checkRobots(target, options) {
  return defaultChecker.check(target, options);
}
export function clearRobotsCache() {
  defaultChecker.clearCache();
}
