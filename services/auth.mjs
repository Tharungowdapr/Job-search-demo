import {
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";

export function hashPassword(password, salt = randomBytes(16).toString("hex")) {
  const hash = scryptSync(String(password), salt, 32).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password, stored) {
  const [scheme, salt, hash] = String(stored || "").split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  const actual = scryptSync(String(password), salt, 32);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Decode(value) {
  const clean = String(value || "")
    .toUpperCase()
    .replace(/=+$/, "")
    .replace(/\s+/g, "");
  let bits = 0;
  let buffer = 0;
  const bytes = [];
  for (const char of clean) {
    const index = BASE32.indexOf(char);
    if (index < 0) throw new Error("Invalid base32 secret.");
    buffer = (buffer << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((buffer >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotp(
  secret,
  { time = Date.now(), step = 30, digits = 6 } = {},
) {
  const counter = Math.floor(time / 1000 / step);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 2 ** 32), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = createHmac("sha1", base32Decode(secret)).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    (((hmac[offset] & 0x7f) << 24) |
      (hmac[offset + 1] << 16) |
      (hmac[offset + 2] << 8) |
      hmac[offset + 3]) %
    10 ** digits;
  return String(code).padStart(digits, "0");
}

export function verifyTotp(
  secret,
  token,
  { time = Date.now(), window = 1 } = {},
) {
  const clean = String(token || "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(clean)) return false;
  for (let offset = -window; offset <= window; offset += 1) {
    const expected = generateTotp(secret, { time: time + offset * 30_000 });
    if (timingSafeEqual(Buffer.from(expected), Buffer.from(clean))) return true;
  }
  return false;
}

export const SESSION_COOKIE = "northstar_session";

/**
 * Hosted-UI auth: scrypt password + optional TOTP, signed session cookie.
 * Disabled when no password hash/TOTP secret is configured (local mode).
 */
export function createAuth({ env = process.env, now = () => Date.now() } = {}) {
  const passwordHash = String(env.NORTHSTAR_PASSWORD_HASH || "").trim();
  const totpSecret = String(env.NORTHSTAR_TOTP_SECRET || "").trim();
  const sessionSecret =
    String(env.SESSION_SECRET || env.APPROVAL_LINK_SECRET || "").trim() ||
    (passwordHash ? passwordHash.split("$")[2] || "northstar" : "");
  const enabled = Boolean(passwordHash || totpSecret);
  const ttlMs = 12 * 3600_000;

  function sign(value) {
    return createHmac("sha256", sessionSecret).update(value).digest("hex");
  }
  function makeSession() {
    const expires = now() + ttlMs;
    const payload = `v1.${expires}`;
    return `${payload}.${sign(payload)}`;
  }
  function verifySession(cookieHeader = "") {
    if (!enabled) return true;
    const cookies = Object.fromEntries(
      String(cookieHeader || "")
        .split(";")
        .map((part) => {
          const index = part.indexOf("=");
          return index > 0
            ? [part.slice(0, index).trim(), part.slice(index + 1).trim()]
            : null;
        })
        .filter(Boolean),
    );
    const token = cookies[SESSION_COOKIE];
    if (!token) return false;
    const parts = token.split(".");
    if (parts.length !== 3) return false;
    const payload = `${parts[0]}.${parts[1]}`;
    const expected = Buffer.from(sign(payload));
    const actual = Buffer.from(parts[2]);
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual))
      return false;
    return Number(parts[1]) > now();
  }
  function login({ password = "", totp = "" } = {}) {
    if (!enabled) return { ok: true };
    if (passwordHash && !verifyPassword(password, passwordHash))
      return { ok: false, error: "Invalid password." };
    if (totpSecret && !verifyTotp(totpSecret, totp, { time: now() }))
      return { ok: false, error: "Invalid authenticator code." };
    return {
      ok: true,
      cookie: `${SESSION_COOKIE}=${makeSession()}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(ttlMs / 1000)}`,
    };
  }
  return { enabled, login, verifySession };
}
