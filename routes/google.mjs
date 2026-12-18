// Google sign-in (loopback + PKCE), live status and mail sync entry points.
import { appendAudit } from "../core/audit.mjs";
import {
  accessTokenFor,
  findGoogleToken,
  readStoredGoogle,
  storeGoogleToken,
  syncGmail,
} from "../services/gmail-sync.mjs";
import {
  GOOGLE_SCOPES,
  buildGoogleAuthUrl,
  createOAuthStateStore,
  exchangeGoogleCode,
  loopbackRedirectUri,
} from "../services/google-oauth.mjs";
import { getGoogleConfig, setGoogleConfig } from "../services/app-secrets.mjs";

const stateStore = createOAuthStateStore();
const REQUESTED_SCOPES = [
  GOOGLE_SCOPES.gmailRead,
  GOOGLE_SCOPES.gmailCompose,
  GOOGLE_SCOPES.calendar,
];

const GOOGLE_CONSOLE = "https://console.cloud.google.com";

function redirectPort(hostValue) {
  const value = String(hostValue || "127.0.0.1:8765");
  const match = value.match(/:(\d+)\s*$/);
  const port = Number(match?.[1] || 8765);
  return Number.isFinite(port) && port > 0 ? port : 8765;
}

export async function handleGoogleCallback(ctx, req, res, url) {
  const { secretVault, readState, writeState } = ctx;
  const redirect = (query) => {
    res.writeHead(302, {
      Location: `/?${query}#settings`,
      "Cache-Control": "no-store",
    });
    res.end();
    return true;
  };
  try {
    const googleError = url.searchParams.get("error");
    if (googleError) {
      const reason =
        googleError === "access_denied" ? "access_denied" : googleError;
      return redirect(`google=error&reason=${encodeURIComponent(reason)}`);
    }
    const state = url.searchParams.get("state");
    const code = url.searchParams.get("code");
    const consumed = stateStore.consume({ state, code });
    if (!consumed.ok) return redirect("google=error&reason=state");
    const dataForConfig = await readState();
    const cfg = await getGoogleConfig(secretVault, dataForConfig);
    if (!cfg.clientId) return redirect("google=error&reason=config");
    const entry = consumed.entry;
    const tokens = await exchangeGoogleCode({
      clientId: cfg.clientId,
      clientSecret: cfg.clientSecret || undefined,
      code,
      codeVerifier: entry.verifier,
      redirectUri: entry.redirectUri,
    });
    let email = "";
    try {
      const userinfo = await fetch(
        "https://www.googleapis.com/oauth2/v2/userinfo",
        { headers: { Authorization: `Bearer ${tokens.accessToken}` } },
      );
      if (userinfo.ok) email = String((await userinfo.json()).email || "");
    } catch {
      // Email is only a label; connection still works without it.
    }
    await storeGoogleToken(secretVault, {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken || null,
      expiresAt: tokens.expiresAt,
      scope: tokens.scope,
      email,
      connectedAt: new Date().toISOString(),
    });
    const data = await readState();
    if (data) {
      data.settings ||= {};
      data.settings.googleConnectedEmail = email;
      appendAudit(data, {
        actor: "owner",
        action: "google_connected",
        details: { email },
      });
      await writeState(data);
    }
    return redirect("google=connected");
  } catch (error) {
    const message = String(error?.message || error);
    console.error("Google token exchange failed:", message);
    if (/client_secret is missing/i.test(message))
      return redirect("google=error&reason=secret");
    return redirect("google=error&reason=exchange");
  }
}

export async function handleGoogle(ctx, req, res, url) {
  const { send, readState, writeState, DATA_DIR, secretVault, modelRouter } =
    ctx;
  const p = url.pathname;
  if (p === "/api/google/status" && req.method === "GET") {
    const { payload } = await readStoredGoogle(secretVault);
    const data = await readState();
    const cfg = await getGoogleConfig(secretVault, data);
    return send(res, 200, {
      configured: Boolean(cfg.clientId),
      connected: Boolean(
        payload && (payload.refreshToken || payload.accessToken),
      ),
      email: payload?.email || "",
      scopes: String(payload?.scope || "")
        .split(/\s+/)
        .filter(Boolean),
      connectedAt: payload?.connectedAt || null,
      lastSyncAt: data?.settings?.googleLastSyncAt || null,
      calendarConnected: Boolean(
        payload?.scope && payload.scope.includes("calendar"),
      ),
      consoleLinks: {
        consent: `${GOOGLE_CONSOLE}/apis/credentials/consent`,
        credentials: `${GOOGLE_CONSOLE}/apis/credentials`,
        audience: `${GOOGLE_CONSOLE}/apis/credentials/consent`,
      },
    });
  }
  if (p === "/api/google/credentials" && req.method === "POST") {
    const input = (await readJsonSafe(req)) || {};
    if (
      typeof input.clientId === "string" &&
      input.clientId.trim() &&
      !/^[0-9]+-[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(
        input.clientId.trim(),
      )
    )
      return send(res, 400, {
        error:
          "That does not look like a Google OAuth client ID. Copy the value that ends with .apps.googleusercontent.com.",
      });
    try {
      const data = await readState();
      const result = await setGoogleConfig(secretVault, data, input);
      if (data) {
        appendAudit(data, {
          actor: "owner",
          action: "google_credentials_saved",
        });
        await writeState(data);
      }
      return send(res, 200, {
        ok: true,
        configured: result.configured,
        clientId: result.clientId,
      });
    } catch (error) {
      return send(res, 400, { error: error.message });
    }
  }
  if (p === "/api/google/connect" && req.method === "POST") {
    const data = await readState();
    const cfg = await getGoogleConfig(secretVault, data);
    if (!cfg.clientId)
      return send(res, 400, {
        error:
          "Google sign-in is not set up yet. Save a Google client ID in Settings, Connections, or add GMAIL_CLIENT_ID to .env.",
      });
    const redirectUri = loopbackRedirectUri(
      redirectPort(req.headers.host || ctx.HOST),
    );
    const created = stateStore.create({ redirectUri });
    const authUrl = buildGoogleAuthUrl({
      clientId: cfg.clientId,
      redirectUri,
      scopes: REQUESTED_SCOPES,
      state: created.state,
      codeChallenge: created.challenge,
    });
    return send(res, 200, { url: authUrl, redirectUri });
  }
  if (p === "/api/google/disconnect" && req.method === "POST") {
    const token = await findGoogleToken(secretVault);
    if (token) await secretVault.remove(token.id).catch(() => {});
    const data = await readState();
    if (data) {
      appendAudit(data, { actor: "owner", action: "google_disconnected" });
      await writeState(data);
    }
    return send(res, 200, { ok: true });
  }
  if (p === "/api/google/sync" && req.method === "POST") {
    const data = await readState();
    const cfg = await getGoogleConfig(secretVault, data);
    if (!cfg.clientId)
      return send(res, 400, { error: "Google sign-in is not set up yet." });
    if (!data)
      return send(res, 404, {
        error: "Save your workspace before syncing email.",
      });
    try {
      const result = await syncGmail({
        data,
        clientId: cfg.clientId,
        clientSecret: cfg.clientSecret,
        vault: secretVault,
        dataDir: DATA_DIR,
        modelRouter,
      });
      await writeState(data);
      return send(res, 200, result);
    } catch (error) {
      return send(res, 502, {
        error: String(error?.message || "Gmail sync failed.").slice(0, 300),
      });
    }
  }
  if (p === "/api/google/drafts" && req.method === "GET") {
    const data = await readState();
    return send(res, 200, { drafts: data?.outreachDrafts || [] });
  }
  return false;
}

async function readJsonSafe(req) {
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    return {};
  }
}

export { accessTokenFor };
