// Google token handling and Gmail sync shared by the web route and the daemon.
// Never sends email: only reads job-related messages and proposes updates.
import { appendAudit } from "../core/audit.mjs";
import { processMailMessage } from "../mail/classifier.mjs";
import { buildTaskCaller } from "../llm/task-call.mjs";
import { refreshGoogleToken } from "./google-oauth.mjs";
import { readNamedSecret } from "./app-secrets.mjs";

const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me";
const CALENDAR_API =
  "https://www.googleapis.com/calendar/v3/calendars/primary/events";

export function googleClientId() {
  return String(process.env.GMAIL_CLIENT_ID || "").trim();
}

function envClientSecret() {
  return String(
    process.env.GMAIL_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET || "",
  ).trim();
}

export async function findGoogleToken(vault) {
  if (!vault) return null;
  const keys = await vault.list();
  const google = keys
    .filter((key) => key.provider === "google" && !key.disabled)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return google[0] || null;
}

export async function readStoredGoogle(vault) {
  const token = await findGoogleToken(vault);
  if (!token) return { meta: null, payload: null };
  try {
    const secret = await vault.getSecret(token.id);
    return { meta: token, payload: secret ? JSON.parse(secret) : null };
  } catch {
    return { meta: token, payload: null };
  }
}

export async function storeGoogleToken(vault, payload) {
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

export async function accessTokenFor({ vault, clientId, clientSecret = "" }) {
  const { payload } = await readStoredGoogle(vault);
  if (!payload || (!payload.accessToken && !payload.refreshToken))
    throw new Error("Google is not connected yet. Press Connect Google first.");
  if (!clientSecret)
    clientSecret =
      (await readNamedSecret(vault, "google-oauth", "clientSecret")) ||
      envClientSecret();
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
    clientSecret: clientSecret || undefined,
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

export function gmailMessageToMail(raw) {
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

export async function fetchGmailMessages(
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

export async function buildPrepPackForEvent({
  data,
  application,
  event,
  category,
  now = new Date(),
}) {
  const job =
    (data.jobs || []).find((item) => item.id === application.jobId) || {};
  const { buildPrepPack } = await import("../interview/prep.mjs");
  const profile = data.structuredProfile || {};
  const pack = await buildPrepPack({
    company: application.company || job.company || "Company",
    role: application.jobTitle || job.title || "Role",
    jobDescription: job.description || "",
    profile,
    projects: profile.projects || [],
    now,
  });
  return {
    id: `prep-${event.id}`,
    applicationId: application.id || null,
    calendarEventId: event.id,
    company: application.company || job.company || "Company",
    role: application.jobTitle || job.title || "Role",
    category,
    createdAt: now.toISOString(),
    pack,
  };
}

/**
 * Read job-related Gmail messages, classify replies (rules first, local model
 * fallback), match to applications, propose or apply status updates and
 * create de-duplicated calendar events plus prep packs.
 */
export async function syncGmail({
  data,
  clientId = googleClientId(),
  clientSecret = envClientSecret(),
  vault,
  dataDir = null,
  modelRouter = null,
  fetchImpl = fetch,
  now = new Date(),
} = {}) {
  if (!clientId)
    throw new Error(
      "Google sign-in is not set up yet. Add GMAIL_CLIENT_ID first.",
    );
  if (!data) throw new Error("Save your workspace before syncing email.");
  const accessToken = await accessTokenFor({ vault, clientId, clientSecret });
  const settings = data.settings || {};
  const query =
    settings.gmailSyncQuery ||
    "newer_than:14d -in:spam -in:trash (application OR interview OR assessment OR offer OR recruiter OR hiring OR position)";
  const mails = await fetchGmailMessages(
    accessToken,
    query,
    Number(settings.gmailSyncLimit) || 20,
    fetchImpl,
  );
  const known = new Set((data.mailMessages || []).map((item) => item.id));
  const fresh = mails.filter((mail) => !known.has(mail.id));
  const caller = modelRouter
    ? buildTaskCaller({ modelRouter, dataDir, settings })
    : null;
  const llmFallback = async ({ subject, body }) => {
    if (!caller) return null;
    try {
      return await caller.json("mail_classify", {
        system:
          'You classify email about job applications. Reply with strict JSON only: {"category":"application_received|assessment_oa|interview_invite|rejection|offer|recruiter_outreach|referral_reply|other","confidence":0.0}. Never invent a category if unsure: use other.',
        prompt: `Subject: ${subject || ""}\n\n${String(body || "").slice(0, 1500)}`,
        pii: true,
      });
    } catch {
      return null;
    }
  };
  let proposals = 0;
  let statusUpdated = 0;
  let prepPacks = 0;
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
    if (result.statusUpdated) statusUpdated += 1;
    if (result.suggestion) proposals += 1;
    if (result.calendar?.event) {
      const event = result.calendar.event;
      if (event.startAt && !event.googleEventId) calendarToPush.push(event);
      if (
        result.match?.id &&
        ["interview_invite", "assessment_oa"].includes(
          result.classification.category,
        )
      ) {
        try {
          const application = (data.applications || []).find(
            (item) => item.id === result.match.id,
          );
          if (application) {
            const entry = await buildPrepPackForEvent({
              data,
              application,
              event,
              category: result.classification.category,
              now,
            });
            data.prepPacks = [
              entry,
              ...(data.prepPacks || []).filter((item) => item.id !== entry.id),
            ].slice(0, 50);
            event.prepPackId = entry.id;
            prepPacks += 1;
          }
        } catch (error) {
          syncErrors.push(String(error?.message || error).slice(0, 160));
        }
      }
    }
  }
  let calendarPushed = 0;
  const { payload } = await readStoredGoogle(vault);
  const scope = String(payload?.scope || "");
  if (scope.includes("calendar")) {
    for (const event of calendarToPush) {
      try {
        const googleEventId = await pushEventToGoogle(
          accessToken,
          event,
          fetchImpl,
        );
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
      prepPacks,
    },
  });
  const parts = [
    `Checked ${mails.length} emails (${fresh.length} new).`,
    statusUpdated ? `${statusUpdated} status updates applied.` : "",
    proposals
      ? `${proposals} updates wait for your OK on the Applications page.`
      : "",
    calendarPushed
      ? `${calendarPushed} calendar events added to Google Calendar.`
      : "",
    prepPacks ? `${prepPacks} interview prep pack(s) created.` : "",
    syncErrors.length
      ? `${syncErrors.length} item(s) had a problem: ${syncErrors[0]}`
      : "",
  ].filter(Boolean);
  return {
    ok: true,
    fetched: mails.length,
    newMessages: fresh.length,
    proposals,
    statusUpdated,
    calendarPushed,
    prepPacks,
    errors: syncErrors,
    message: parts.join(" "),
  };
}
