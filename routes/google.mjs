// Google sign-in (loopback + PKCE), live status, Gmail sync with reply
// classification, and calendar push. Nothing is ever sent from here.
import { appendAudit } from "../core/audit.mjs";
import { processMailMessage } from "../mail/classifier.mjs";
import { buildTaskCaller } from "../llm/task-call.mjs";
import {
  GOOGLE_SCOPES,
  buildGoogleAuthUrl,
  createOAuthStateStore,
  exchangeGoogleCode,
  loopbackRedirectUri,
  refreshGoogleToken,
} from "../services/google-oauth.mjs";

const stateStore = createOAuthStateStore();
const REQUESTED_SCOPES = [
  GOOGLE_SCOPES.gmailRead,
  GOOGLE_SCOPES.gmailCompose,
  GOOGLE_SCOPES.calendar,
];
const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me";
const CALENDAR_API =
  "https://www.googleapis.com/calendar/v3/calendars/primary/events";

function clientSecret() {
  return String(
    process.env.GMAIL_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET || "",
  ).trim();
}

function redirectPort(hostValue) {
  const value = String(hostValue || "127.0.0.1:8765");
  const match = value.match(/:(\d+)\s*$/);
  const port = Number(match?.[1] || 8765);
  return Number.isFinite(port) && port > 0 ? port : 8765;
}

async function findGoogleToken(vault) {
  if (!vault) return null;
  const keys = await vault.list();
  const google = keys
    .filter((key) => key.provider === "google" && !key.disabled)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return google[0] || null;
}

async function readStoredGoogle(vault) {
  const token = await findGoogleToken(vault);
  if (!token) return { meta: null, payload: null };
  try {
    const secret = await vault.getSecret(token.id);
    return { meta: token, payload: secret ? JSON.parse(secret) : null };
  } catch {
    return { meta: token, payload: null };
  }
}

async function storeGoogleToken(vault, payload) {
  const existing = await findGoogleToken(vault);
  const secret = JSON.stringify(payload);
  if (existing && typeof vault.updateSecret === "function") {
    await vault.updateSecret(existing.id, secret);
    return existing.id;
  }
  const created = await vault.putRaw({
    provider: "google",
    label: "Google account",
    secret,
  });
  return created.id;
}

async function accessTokenFor({ vault, clientId }) {
  const { payload } = await readStoredGoogle(vault);
  if (!payload || (!payload.accessToken && !payload.refreshToken))
    throw new Error("Google is not connected yet. Press Connect Google first.");
  if (
    payload.accessToken &&
    Number(payload.expiresAt || 0) > Date.now() + 60_000
  )
    return payload.accessToken;
  if (!payload.refreshToken)
    throw new Error(
      "Google sign-in expired. Press Reconnect to sign in again.",
    );
  const refreshed = await refreshGoogleToken({
    clientId,
    clientSecret: clientSecret() || undefined,
    refreshToken: payload.refreshToken,
  });
  await storeGoogleToken(vault, {
    ...payload,
    accessToken: refreshed.accessToken,
    refreshToken: refreshed.refreshToken || payload.refreshToken,
    expiresAt: refreshed.expiresAt,
    scope: refreshed.scope || payload.scope || "",
  });
  return refreshed.accessToken;
}

function decodeBase64Url(value) {
  return Buffer.from(
    String(value || "")
      .replace(/-/g, "+")
      .replace(/_/g, "/"),
    "base64",
  ).toString("utf8");
}

function headerValue(payload, name) {
  const found = (payload?.headers || []).find(
    (header) => String(header.name).toLowerCase() === name.toLowerCase(),
  );
  return found?.value || "";
}

function extractMailBody(payload) {
  const texts = [];
  const walk = (part) => {
    if (!part) return;
    if (part.mimeType === "text/plain" && part.body?.data)
      texts.push(decodeBase64Url(part.body.data));
    else if (part.mimeType === "text/html" && part.body?.data && !texts.length)
      texts.push(
        decodeBase64Url(part.body.data)
          .replace(/<style[\s\S]*?<\/style>/gi, " ")
          .replace(/<script[\s\S]*?<\/script>/gi, " ")
          .replace(/<[^>]+>/g, " "),
      );
    (part.parts || []).forEach(walk);
  };
  walk(payload);
  return texts
    .join("\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 6000);
}

function gmailMessageToMail(raw) {
  const headers = raw.payload?.headers || [];
  const payloadHeaders = {
    headers: headers.map((header) => ({
      name: header.name,
      value: header.value,
    })),
  };
  const receivedAt = (() => {
    const internal = Number(raw.internalDate);
    if (Number.isFinite(internal) && internal > 0)
      return new Date(internal).toISOString();
    const parsed = Date.parse(headerValue(payloadHeaders, "Date"));
    return Number.isFinite(parsed)
      ? new Date(parsed).toISOString()
      : new Date().toISOString();
  })();
  const body =
    extractMailBody(raw.payload) || String(raw.snippet || "").slice(0, 1500);
  return {
    id: raw.id,
    threadId: raw.threadId || null,
    messageId: headerValue(payloadHeaders, "Message-ID") || raw.id,
    from: headerValue(payloadHeaders, "From"),
    subject: headerValue(payloadHeaders, "Subject"),
    body,
    snippet: String(raw.snippet || body).slice(0, 500),
    receivedAt,
  };
}

async function fetchGmailMessages(
  accessToken,
  query,
  limit,
  fetchImpl = fetch,
) {
  const listUrl = new URL(`${GMAIL_API}/messages`);
  listUrl.searchParams.set("q", query);
  listUrl.searchParams.set("maxResults", String(Math.min(limit, 30)));
  const listResponse = await fetchImpl(listUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const listPayload = await listResponse.json().catch(() => ({}));
  if (!listResponse.ok)
    throw new Error(
      `Gmail could not list email (${listResponse.status}): ${String(listPayload.error?.message || "check the connected Google account").slice(0, 180)}`,
    );
  const ids = (listPayload.messages || [])
    .map((item) => item.id)
    .filter(Boolean);
  const mails = [];
  for (const id of ids) {
    const detailResponse = await fetchImpl(
      `${GMAIL_API}/messages/${encodeURIComponent(id)}?format=full`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!detailResponse.ok) continue;
    const raw = await detailResponse.json().catch(() => null);
    if (raw) mails.push(gmailMessageToMail(raw));
  }
  return mails;
}

async function pushEventToGoogle(accessToken, event, fetchImpl = fetch) {
  const start = event.startAt;
  if (!start) return null;
  const durationMs = (Number(event.durationMinutes) || 30) * 60_000;
  const end =
    event.endAt ||
    new Date(new Date(start).getTime() + durationMs).toISOString();
  const response = await fetchImpl(CALENDAR_API, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      summary: event.title || "Northstar event",
      description: [event.prepNotes, event.link].filter(Boolean).join("\n"),
      location: event.location || undefined,
      start: { dateTime: new Date(start).toISOString() },
      end: { dateTime: new Date(end).toISOString() },
      extendedProperties: { private: { northstarEventId: event.id } },
    }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(
      `Calendar request failed (${response.status}): ${payload.error?.message || "unknown error"}`,
    );
  return payload.id || null;
}

export async function handleGoogleCallback(ctx, req, res, url) {
  const { send, GMAIL_CLIENT_ID, secretVault, readState, writeState } = ctx;
  const redirect = (query) => {
    res.writeHead(302, {
      Location: `/?${query}#settings`,
      "Cache-Control": "no-store",
    });
    res.end();
    return true;
  };
  try {
    if (url.searchParams.get("error")) return redirect("google=error");
    const state = url.searchParams.get("state");
    const code = url.searchParams.get("code");
    const consumed = stateStore.consume({ state, code });
    if (!consumed.ok) return redirect("google=error");
    if (!GMAIL_CLIENT_ID) return redirect("google=error");
    const entry = consumed.entry;
    const tokens = await exchangeGoogleCode({
      clientId: GMAIL_CLIENT_ID,
      clientSecret: clientSecret() || undefined,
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
    ctx.logger?.error?.("google_callback_failed", {
      error: String(error?.message || error),
    });
    void send;
    return redirect("google=error");
  }
}

export async function handleGoogle(ctx, req, res, url) {
  const {
    send,
    readJson,
    readState,
    writeState,
    DATA_DIR,
    GMAIL_CLIENT_ID,
    secretVault,
    modelRouter,
  } = ctx;
  const p = url.pathname;
  if (p === "/api/google/status" && req.method === "GET") {
    const { payload } = await readStoredGoogle(secretVault);
    const data = await readState();
    return send(res, 200, {
      configured: Boolean(GMAIL_CLIENT_ID),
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
    });
  }
  if (p === "/api/google/connect" && req.method === "POST") {
    if (!GMAIL_CLIENT_ID)
      return send(res, 400, {
        error:
          "Google sign-in is not set up yet. Add GMAIL_CLIENT_ID to the .env file in the app folder, then restart Northstar.",
      });
    const redirectUri = loopbackRedirectUri(
      redirectPort(ctx.HOST || req.headers.host),
    );
    const created = stateStore.create({ redirectUri });
    const authUrl = buildGoogleAuthUrl({
      clientId: GMAIL_CLIENT_ID,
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
    if (!GMAIL_CLIENT_ID)
      return send(res, 400, { error: "Google sign-in is not set up yet." });
    const data = await readState();
    if (!data)
      return send(res, 404, {
        error: "Save your workspace before syncing email.",
      });
    try {
      const accessToken = await accessTokenFor({
        vault: secretVault,
        clientId: GMAIL_CLIENT_ID,
      });
      const query =
        data.settings?.gmailSyncQuery ||
        "newer_than:14d -in:spam -in:trash (application OR interview OR assessment OR offer OR recruiter OR hiring OR position)";
      const mails = await fetchGmailMessages(
        accessToken,
        query,
        Number(data.settings?.gmailSyncLimit) || 20,
      );
      const known = new Set((data.mailMessages || []).map((item) => item.id));
      const fresh = mails.filter((mail) => !known.has(mail.id));
      const settings = data.settings || {};
      const caller = buildTaskCaller({
        modelRouter,
        dataDir: DATA_DIR,
        settings,
      });
      const llmFallback = async ({ subject, body }) => {
        try {
          return await caller.json("mail_classify", {
            system:
              'You classify email about job applications. Reply with strict JSON only: {"category":"application_received|assessment_oa|interview_invite|rejection|offer|recruiter_outreach|referral_reply|other","confidence":0.0}. Never invent a category if unsure: use other.',
            prompt: `Subject: ${subject || ""}\n\n${String(body || "").slice(0, 1500)}`,
          });
        } catch {
          return null;
        }
      };
      const now = new Date();
      let proposals = 0;
      let statusUpdated = 0;
      const touchedApplications = new Set();
      const calendarToPush = [];
      const syncErrors = [];
      for (const mail of fresh) {
        let result;
        try {
          result = await processMailMessage({
            data,
            message: mail,
            llmFallback,
            now,
            autoApply: settings.autoUpdateEmailStatuses === true,
          });
        } catch (error) {
          syncErrors.push(String(error?.message || error).slice(0, 160));
          continue;
        }
        if (result.classification.category === "other" && !result.match) {
          data.mailMessages = (data.mailMessages || []).filter(
            (item) => item.id !== result.record.id,
          );
          continue;
        }
        if (result.statusUpdated) {
          statusUpdated += 1;
          if (result.match?.id) touchedApplications.add(result.match.id);
        }
        if (result.suggestion) {
          proposals += 1;
          if (result.match?.id) touchedApplications.add(result.match.id);
        }
        if (
          result.calendar &&
          result.calendar.event?.startAt &&
          !result.calendar.event.googleEventId
        )
          calendarToPush.push(result.calendar.event);
      }
      let calendarPushed = 0;
      const { payload } = await readStoredGoogle(secretVault);
      const scope = String(payload?.scope || "");
      if (scope.includes("calendar")) {
        for (const event of calendarToPush) {
          try {
            const googleEventId = await pushEventToGoogle(accessToken, event);
            if (googleEventId) {
              event.googleEventId = googleEventId;
              calendarPushed += 1;
            }
          } catch (error) {
            syncErrors.push(String(error?.message || error).slice(0, 160));
          }
        }
      }
      data.settings ||= {};
      data.settings.googleLastSyncAt = now.toISOString();
      appendAudit(data, {
        actor: "agent",
        action: "gmail_sync",
        details: {
          fetched: mails.length,
          new: fresh.length,
          proposals,
          statusUpdated,
          calendarPushed,
        },
      });
      await writeState(data);
      const parts = [
        `Checked ${mails.length} emails (${fresh.length} new).`,
        statusUpdated ? `${statusUpdated} status updates applied.` : "",
        proposals
          ? `${proposals} updates wait for your OK on the Applications page.`
          : "",
        calendarPushed
          ? `${calendarPushed} calendar events added to Google Calendar.`
          : "",
        syncErrors.length
          ? `${syncErrors.length} item(s) had a problem: ${syncErrors[0]}`
          : "",
      ].filter(Boolean);
      return send(res, 200, {
        ok: true,
        fetched: mails.length,
        newMessages: fresh.length,
        proposals,
        statusUpdated,
        calendarPushed,
        errors: syncErrors,
        message: parts.join(" "),
      });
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
