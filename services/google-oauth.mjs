import { createHash, randomBytes } from "node:crypto";

export const GOOGLE_SCOPES = Object.freeze({
  gmailRead: "https://www.googleapis.com/auth/gmail.readonly",
  gmailCompose: "https://www.googleapis.com/auth/gmail.compose",
  gmailSend: "https://www.googleapis.com/auth/gmail.send",
  calendar: "https://www.googleapis.com/auth/calendar.events",
  sheets: "https://www.googleapis.com/auth/spreadsheets",
  driveFile: "https://www.googleapis.com/auth/drive.file",
});

export const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_REDIRECT_HOST = "127.0.0.1";

export function createPkce() {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge, method: "S256" };
}

export function loopbackRedirectUri(port) {
  return `http://${GOOGLE_REDIRECT_HOST}:${port}/oauth/google/callback`;
}

export function createOAuthStateStore({
  now = () => Date.now(),
  ttlMs = 600_000,
} = {}) {
  const states = new Map();
  return {
    create(extra = {}) {
      const state = randomBytes(16).toString("base64url");
      const pkce = createPkce();
      states.set(state, { ...pkce, ...extra, expiresAt: now() + ttlMs });
      return { state, ...pkce };
    },
    consume({ state, code }) {
      const entry = states.get(String(state || ""));
      if (!entry) return { ok: false, error: "Unknown OAuth state." };
      states.delete(state);
      if (entry.expiresAt < now())
        return { ok: false, error: "OAuth state expired." };
      if (!code) return { ok: false, error: "Missing authorization code." };
      return { ok: true, entry };
    },
  };
}

export function buildGoogleAuthUrl({
  clientId,
  redirectUri,
  scopes = [GOOGLE_SCOPES.gmailRead],
  state,
  codeChallenge,
  loginHint = "",
}) {
  if (!clientId) throw new Error("Google OAuth client ID is not configured.");
  if (!redirectUri) throw new Error("Google OAuth redirect URI is required.");
  if (!state || !codeChallenge)
    throw new Error("OAuth state and PKCE challenge are required.");
  const url = new URL(GOOGLE_AUTH_URL);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", [...new Set(scopes)].join(" "));
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  if (loginHint) url.searchParams.set("login_hint", loginHint);
  return url.href;
}

export async function exchangeGoogleCode({
  clientId,
  clientSecret = "",
  code,
  codeVerifier,
  redirectUri,
  fetchImpl = fetch,
}) {
  const body = new URLSearchParams({
    client_id: clientId,
    code,
    code_verifier: codeVerifier,
    grant_type: "authorization_code",
    redirect_uri: redirectUri,
  });
  if (clientSecret) body.set("client_secret", clientSecret);
  const response = await fetchImpl(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(
      `Google token exchange failed (${response.status}): ${payload.error || "unknown error"}`,
    );
  return {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token || null,
    expiresAt: Date.now() + Number(payload.expires_in || 3600) * 1000,
    scope: payload.scope || "",
  };
}

export async function refreshGoogleToken({
  clientId,
  clientSecret = "",
  refreshToken,
  fetchImpl = fetch,
}) {
  if (!refreshToken) throw new Error("No Google refresh token is stored.");
  const body = new URLSearchParams({
    client_id: clientId,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });
  if (clientSecret) body.set("client_secret", clientSecret);
  const response = await fetchImpl(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(
      `Google token refresh failed (${response.status}): ${payload.error || "unknown error"}`,
    );
  return {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token || refreshToken,
    expiresAt: Date.now() + Number(payload.expires_in || 3600) * 1000,
    scope: payload.scope || "",
  };
}
