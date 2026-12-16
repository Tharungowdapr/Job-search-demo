import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export function pkcePair() {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge, method: "S256" };
}

export function createMcpState({
  now = () => Date.now(),
  ttlMs = 600_000,
} = {}) {
  const pending = new Map();
  return {
    start({
      connectorId,
      redirectUri,
      metadata,
      clientId,
      scopes = [],
      resource,
    }) {
      const state = randomBytes(16).toString("base64url");
      const pkce = pkcePair();
      pending.set(state, {
        connectorId,
        redirectUri,
        metadata,
        clientId,
        verifier: pkce.verifier,
        resource,
        scopes,
        expiresAt: now() + ttlMs,
      });
      const url = new URL(metadata.authorization_endpoint);
      url.searchParams.set("response_type", "code");
      url.searchParams.set("client_id", clientId);
      url.searchParams.set("redirect_uri", redirectUri);
      url.searchParams.set("state", state);
      url.searchParams.set("code_challenge", pkce.challenge);
      url.searchParams.set("code_challenge_method", "S256");
      if (scopes.length) url.searchParams.set("scope", scopes.join(" "));
      if (resource) url.searchParams.set("resource", resource);
      return { state, authorizeUrl: url.href };
    },
    consume({ state, code }) {
      const entry = pending.get(String(state || ""));
      if (!entry) return { ok: false, error: "Unknown or reused OAuth state." };
      pending.delete(state);
      if (entry.expiresAt < now())
        return { ok: false, error: "OAuth state expired." };
      if (!code) return { ok: false, error: "Missing authorization code." };
      return { ok: true, entry };
    },
  };
}

export function validateOAuthState(expected, actual) {
  if (typeof expected !== "string" || typeof actual !== "string") return false;
  const left = Buffer.from(expected);
  const right = Buffer.from(actual);
  return left.length === right.length && timingSafeEqual(left, right);
}

async function fetchJson(fetchImpl, url, options = {}) {
  const response = await fetchImpl(url, options);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(
      `OAuth request failed (${response.status}) at ${new URL(url).pathname}: ${payload.error_description || payload.error || "unknown error"}`,
    );
  return payload;
}

/**
 * MCP OAuth 2.1 discovery: protected-resource metadata first, then the
 * authorization server metadata document.
 */
export async function discoverOAuthMetadata(
  serverUrl,
  { fetchImpl = fetch } = {},
) {
  const origin = new URL(serverUrl).origin;
  const candidates = [
    `${origin}/.well-known/oauth-protected-resource`,
    `${origin}/.well-known/oauth-protected-resource${new URL(serverUrl).pathname}`,
  ];
  let resourceMetadata = null;
  for (const candidate of candidates) {
    try {
      resourceMetadata = await fetchJson(fetchImpl, candidate);
      if (resourceMetadata?.authorization_servers?.[0]) break;
    } catch {
      // Try the next discovery location.
    }
  }
  const issuer = resourceMetadata?.authorization_servers?.[0] || origin;
  const asUrl = new URL(issuer);
  const discoveryDocs = [
    `${asUrl.origin}/.well-known/oauth-authorization-server${asUrl.pathname === "/" ? "" : asUrl.pathname}`,
    `${asUrl.origin}/.well-known/openid-configuration`,
    `${asUrl.origin}/.well-known/oauth-authorization-server`,
  ];
  let asMetadata = null;
  for (const candidate of discoveryDocs) {
    try {
      asMetadata = await fetchJson(fetchImpl, candidate);
      if (asMetadata?.authorization_endpoint && asMetadata?.token_endpoint)
        break;
    } catch {
      // Continue.
    }
  }
  if (!asMetadata?.authorization_endpoint || !asMetadata?.token_endpoint)
    throw new Error("OAuth authorization server metadata was not found.");
  return {
    resource: serverUrl,
    resourceMetadata,
    issuer,
    authorization_endpoint: asMetadata.authorization_endpoint,
    token_endpoint: asMetadata.token_endpoint,
    registration_endpoint:
      asMetadata.registration_endpoint ||
      resourceMetadata?.registration_endpoint ||
      null,
    scopes_supported: asMetadata.scopes_supported || [],
    code_challenge_methods_supported:
      asMetadata.code_challenge_methods_supported || ["S256"],
    resource_metadata: resourceMetadata,
  };
}

export async function registerClient(
  registrationEndpoint,
  {
    clientName = "Northstar",
    redirectUris = [],
    scopes = [],
    fetchImpl = fetch,
  } = {},
) {
  if (!registrationEndpoint)
    throw new Error(
      "The server does not advertise dynamic client registration.",
    );
  const payload = await fetchJson(fetchImpl, registrationEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: clientName,
      redirect_uris: redirectUris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      ...(scopes.length ? { scope: scopes.join(" ") } : {}),
    }),
  });
  if (!payload.client_id)
    throw new Error("Dynamic client registration did not return a client_id.");
  return {
    clientId: payload.client_id,
    clientSecret: payload.client_secret || null,
    clientIdIssuedAt: payload.client_id_issued_at || null,
  };
}

export async function exchangeMcpCode({
  tokenEndpoint,
  clientId,
  clientSecret = null,
  code,
  codeVerifier,
  redirectUri,
  resource = null,
  fetchImpl = fetch,
}) {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    code_verifier: codeVerifier,
    redirect_uri: redirectUri,
    client_id: clientId,
  });
  if (clientSecret) body.set("client_secret", clientSecret);
  if (resource) body.set("resource", resource);
  const payload = await fetchJson(fetchImpl, tokenEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!payload.access_token)
    throw new Error("Token endpoint did not return an access token.");
  return {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token || null,
    expiresAt: Date.now() + Number(payload.expires_in || 3600) * 1000,
    scope: payload.scope || "",
    tokenType: payload.token_type || "Bearer",
  };
}

/** Refresh access token and rotate the refresh token when a new one is returned. */
export async function refreshMcpToken({
  tokenEndpoint,
  clientId,
  clientSecret = null,
  refreshToken,
  resource = null,
  fetchImpl = fetch,
}) {
  if (!refreshToken) throw new Error("No refresh token is stored.");
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: clientId,
  });
  if (clientSecret) body.set("client_secret", clientSecret);
  if (resource) body.set("resource", resource);
  const payload = await fetchJson(fetchImpl, tokenEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!payload.access_token)
    throw new Error("Refresh did not return an access token.");
  return {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token || refreshToken,
    rotated: Boolean(payload.refresh_token),
    expiresAt: Date.now() + Number(payload.expires_in || 3600) * 1000,
    scope: payload.scope || "",
  };
}
