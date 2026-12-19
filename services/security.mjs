import { randomBytes, timingSafeEqual } from "node:crypto";

export const CSRF_COOKIE = "northstar_csrf";
export const CSRF_HEADER = "x-northstar-csrf";
const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);

export function isMutation(method) {
  return MUTATING.has(String(method || "").toUpperCase());
}

export function parseCookies(header = "") {
  const cookies = {};
  for (const part of String(header).split(";")) {
    const index = part.indexOf("=");
    if (index < 1) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key) cookies[key] = decodeURIComponent(value);
  }
  return cookies;
}

export function isAllowedHost(hostHeader, port, allowedHosts = null) {
  const host = String(hostHeader || "")
    .trim()
    .toLowerCase();
  if (!host || host.includes(" ") || host.includes("/") || host.includes("@"))
    return false;
  const match = host.match(/^([^:]+)(?::(\d+))?$/);
  if (!match) return false;
  const [, hostname, hostPort] = match;
  if (!LOCAL_HOSTS.has(hostname) && allowedHosts?.includes(hostname)) {
    return hostPort === undefined || Number.isInteger(Number(hostPort));
  }
  if (!LOCAL_HOSTS.has(hostname)) return false;
  const expected = Number(port);
  if (hostPort === undefined) return expected === 80;
  return Number(hostPort) === expected;
}

export function isAllowedOrigin(origin, port) {
  if (!origin) return false;
  try {
    const url = new URL(origin);
    return (
      LOCAL_HOSTS.has(url.hostname) && Number(url.port || 80) === Number(port)
    );
  } catch {
    return false;
  }
}

export function csrfTokenEquals(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Validate a local API request. Host must be loopback on our port, Origin (when
 * present) must match, and mutating calls need the double-submit CSRF token.
 */
export function validateRequest(
  req,
  { port, allowedHosts = null, skipLocalChecks = false } = {},
) {
  if (!isAllowedHost(req.headers?.host, port, allowedHosts))
    return {
      ok: false,
      status: 400,
      error: "Unknown Host header is not allowed.",
    };
  if (skipLocalChecks) return { ok: true };
  const origin = req.headers?.origin;
  const host = String(req.headers?.host || "").toLowerCase();
  const remote = !LOCAL_HOSTS.has(host.split(":")[0]);
  if (origin && !(remote ? origin === `https://${host}` : isAllowedOrigin(origin, port)))
    return {
      ok: false,
      status: 403,
      error: "Cross-origin requests are not allowed.",
    };
  if (!isMutation(req.method)) return { ok: true };
  const cookies = parseCookies(req.headers?.cookie || "");
  const cookieToken = cookies[CSRF_COOKIE];
  const headerToken = req.headers?.[CSRF_HEADER];
  if (
    !cookieToken ||
    !headerToken ||
    !csrfTokenEquals(cookieToken, headerToken)
  )
    return {
      ok: false,
      status: 403,
      error: "Missing or invalid CSRF token. Reload the Northstar page.",
    };
  return { ok: true };
}

export function issueCsrfCookie(req) {
  const existing = parseCookies(req.headers?.cookie || "")[CSRF_COOKIE];
  if (existing && existing.length >= 16) return null;
  const token = randomBytes(24).toString("hex");
  return `${CSRF_COOKIE}=${token}; Path=/; SameSite=Strict`;
}
