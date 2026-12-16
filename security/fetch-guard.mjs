/**
 * fetch-guard.mjs — safe outbound HTTP for providers and page fetches.
 * Adapted (MIT) for Northstar from career-ops `providers/_http.mjs`,
 * `providers/_ip-guard.mjs` and `providers/_safe-url.mjs`
 * (Copyright (c) 2026 Santiago Fernández de Valderrama) and ai-job-search
 * `tools/security_guards.py` (Copyright (c) 2026 Mads Lorentzen and
 * ai-job-search contributors). See NOTICE.md and docs/ATTRIBUTION.md.
 *
 * HTTPS only, host allowlist, DNS resolution check against private/loopback/
 * link-local ranges on every hop, manual redirects, response size and time
 * caps, fixed User-Agent with contact URL, never sends cookies.
 */
import dns from "node:dns/promises";
import net from "node:net";

export const USER_AGENT =
  "NorthstarJobAgent/1.0 (+https://github.com/tharungowdapr/job-search-agent; public job feeds)";
export const MAX_REDIRECTS = 4;
export const MAX_BYTES = 2 * 1024 * 1024;
export const DEFAULT_TIMEOUT_MS = 20_000;

const PRIVATE_V4 = [
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];

function ipv4ToInt(ip) {
  return (
    ip.split(".").reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0
  );
}

export function isPrivateAddress(address) {
  if (!address) return true;
  const ip = String(address).replace(/^\[|\]$/g, "");
  const family = net.isIP(ip);
  if (family === 4) {
    const value = ipv4ToInt(ip);
    return PRIVATE_V4.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      return (value & mask) === (ipv4ToInt(base) & mask);
    });
  }
  if (family === 6) {
    const lower = ip.toLowerCase();
    if (lower === "::" || lower === "::1") return true;
    if (lower.startsWith("::ffff:")) return isPrivateAddress(lower.slice(7));
    return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(lower);
  }
  return true; // not an IP -> caller must resolve first
}

export function hostAllowed(hostname, allowedHosts = null) {
  if (!allowedHosts || allowedHosts.length === 0) return true;
  const host = hostname.toLowerCase();
  return allowedHosts.some((allowed) => {
    const rule = String(allowed).toLowerCase();
    if (rule.startsWith("*.")) return host.endsWith(rule.slice(1));
    return host === rule || host.endsWith(`.${rule}`);
  });
}

export function validateUrlShape(
  value,
  { allowedHosts = null, protocols = ["https:"] } = {},
) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, reason: "invalid_url" };
  }
  if (!protocols.includes(url.protocol))
    return { ok: false, reason: `blocked_protocol:${url.protocol}` };
  if (url.username || url.password)
    return { ok: false, reason: "credentials_in_url" };
  if (!hostAllowed(url.hostname, allowedHosts))
    return { ok: false, reason: `host_not_allowed:${url.hostname}` };
  if (net.isIP(url.hostname.replace(/^\[|\]$/g, ""))) {
    if (isPrivateAddress(url.hostname))
      return { ok: false, reason: `private_address:${url.hostname}` };
  }
  return { ok: true, url };
}

async function resolveHost(hostname, resolver) {
  if (net.isIP(hostname.replace(/^\[|\]$/g, "")))
    return [{ address: hostname }];
  const result = resolver
    ? await resolver(hostname)
    : await dns.lookup(hostname, { all: true, verbatim: true });
  return Array.isArray(result) ? result : [result];
}

/**
 * Fetch with SSRF protection. Injectable fetchImpl/resolver for offline tests.
 * Returns { ok, status, headers, text, buffer, url, attempts, blocked? }.
 */
export async function guardedFetch(
  value,
  {
    allowedHosts = null,
    protocols = ["https:"],
    fetchImpl = fetch,
    resolver = null,
    method = "GET",
    headers = {},
    body = null,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxBytes = MAX_BYTES,
    maxRedirects = MAX_REDIRECTS,
    now: _now = () => Date.now(),
  } = {},
) {
  let current = value;
  let attempts = 0;
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const shape = validateUrlShape(current, { allowedHosts, protocols });
    if (!shape.ok)
      return {
        ok: false,
        blocked: true,
        reason: shape.reason,
        url: current,
        attempts,
      };
    let addresses;
    try {
      addresses = await resolveHost(shape.url.hostname, resolver);
    } catch (error) {
      return {
        ok: false,
        reason: `dns_error:${error.message}`,
        url: current,
        attempts,
      };
    }
    if (!addresses.length)
      return { ok: false, reason: "dns_no_address", url: current, attempts };
    const bad = addresses.find((entry) => isPrivateAddress(entry.address));
    if (bad)
      return {
        ok: false,
        blocked: true,
        reason: `private_address_resolved:${bad.address}`,
        url: current,
        attempts,
      };
    attempts += 1;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
      response = await fetchImpl(shape.url.toString(), {
        method,
        headers: {
          "user-agent": USER_AGENT,
          accept: "application/json, text/html, application/xml, text/xml, */*",
          ...headers,
        },
        body,
        redirect: "manual",
        signal: controller.signal,
      });
    } catch (error) {
      clearTimeout(timer);
      return {
        ok: false,
        reason: controller.signal.aborted
          ? "timeout"
          : `fetch_error:${error.message}`,
        url: current,
        attempts,
      };
    }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      clearTimeout(timer);
      const location = response.headers?.get?.("location");
      if (!location)
        return {
          ok: false,
          reason: "redirect_without_location",
          status: response.status,
          url: current,
          attempts,
        };
      const next = new URL(location, shape.url).toString();
      if (hop === maxRedirects)
        return { ok: false, reason: "too_many_redirects", url: next, attempts };
      // Re-validate the redirect target on the next loop (same shape + DNS checks).
      current = next;
      continue;
    }
    // Read with a hard byte cap.
    let buffer = Buffer.alloc(0);
    try {
      if (response.body && typeof response.body.getReader === "function") {
        const reader = response.body.getReader();
        for (;;) {
          const { done, value: chunk } = await reader.read();
          if (done) break;
          if (buffer.length + chunk.length > maxBytes) {
            await reader.cancel().catch(() => {});
            clearTimeout(timer);
            return {
              ok: false,
              reason: "response_too_large",
              status: response.status,
              url: current,
              attempts,
            };
          }
          buffer = Buffer.concat([buffer, Buffer.from(chunk)]);
        }
      } else if (typeof response.arrayBuffer === "function") {
        const data = Buffer.from(await response.arrayBuffer());
        buffer = data.length > maxBytes ? data.subarray(0, maxBytes) : data;
      } else if (typeof response.text === "function") {
        buffer = Buffer.from((await response.text()).slice(0, maxBytes));
      }
    } finally {
      clearTimeout(timer);
    }
    const text = buffer.toString("utf8");
    return {
      ok: response.status >= 200 && response.status < 300,
      status: response.status,
      headers: response.headers,
      text,
      buffer,
      url: current,
      attempts,
    };
  }
  return { ok: false, reason: "redirect_loop", url: current, attempts };
}

export function headerValue(headers, name) {
  if (!headers) return null;
  if (typeof headers.get === "function") return headers.get(name);
  const key = Object.keys(headers).find(
    (item) => item.toLowerCase() === name.toLowerCase(),
  );
  return key ? headers[key] : null;
}
