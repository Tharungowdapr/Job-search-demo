import fs from "node:fs/promises";
import path from "node:path";
import { appendAudit } from "../core/audit.mjs";
import { addCampusDrive, campusOverview } from "../intake/campus.mjs";
import {
  EARLY_CAREER_PRESETS,
  LANES,
  parseAlertEmail,
} from "../intake/parsers.mjs";
import {
  captureJob,
  extractFirstUrl,
  parseCaptureCommand,
  verifyCaptureAuth,
} from "../intake/quick-capture.mjs";
import {
  addWatchlistCompany,
  removeWatchlistCompany,
} from "../core/watchlist.mjs";
import {
  addContact,
  draftOutreach,
  logOutreachEvent,
  mondayPlan,
  outreachAnalytics,
  startupLane,
  targetBuilder,
  updateContact,
  warmNudges,
  weeklyReferralProgress,
} from "../outreach/engine.mjs";

async function readAssistToken(DATA_DIR) {
  try {
    return (
      await fs.readFile(path.join(DATA_DIR, "assist-token"), "utf8")
    ).trim();
  } catch {
    return "";
  }
}

const MAX_HTML = 200_000;

async function fetchPageHtml(url) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(8000),
    redirect: "follow",
    headers: { "user-agent": "NorthstarJobAgent/1.0 (owner capture)" },
  });
  if (!response.ok) return null;
  const type = response.headers.get("content-type") || "";
  if (!/text\/html|text\/plain/i.test(type)) return null;
  const html = (await response.text()).slice(0, MAX_HTML);
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "";
  return {
    html,
    title: title.replace(/\s+/g, " ").trim().slice(0, 160),
    text: html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
  };
}

export async function handleIntake(ctx, req, res, url) {
  const { send, readJson, readState, writeState, DATA_DIR } = ctx;
  const p = url.pathname;

  if (p === "/api/intake/presets" && req.method === "GET") {
    return send(res, 200, {
      presets: EARLY_CAREER_PRESETS,
      lanes: LANES,
      note: "Official alerts and manual links only. No scraping or login automation.",
    });
  }

  if (p === "/api/intake/alert-email" && req.method === "POST") {
    const body = (await readJson(req)) || {};
    const parsed = parseAlertEmail(body);
    return send(res, 200, parsed);
  }

  if (p === "/api/intake/capture" && req.method === "POST") {
    const body = (await readJson(req)) || {};
    const data = await readState();
    if (!data) return send(res, 404, { error: "Workspace not found." });
    const channel = body.channel || "browser";
    const auth = verifyCaptureAuth({
      channel,
      chatId: body.chatId,
      topic: body.topic,
      from: body.from,
      token: req.headers["x-northstar-assist-token"] || body.token || "",
      text: body.text || "",
      settings: data.settings || {},
      assistToken: channel === "browser" ? await readAssistToken(DATA_DIR) : "",
    });
    if (!auth.ok) return send(res, 403, { error: auth.reason });
    const command = parseCaptureCommand(body.text || "", data.settings || {});
    const targetUrl =
      body.url || command?.url || extractFirstUrl(body.text || "");
    const result = await captureJob({
      data,
      text: body.text || "",
      url: targetUrl,
      channel,
      fetchPage: fetchPageHtml,
    });
    if (result.ok) {
      appendAudit(data, {
        actor: "owner",
        action: "quick_capture",
        detail: `Captured ${result.job.url} via ${channel}`,
      });
      await writeState(data);
    }
    return send(res, result.ok ? 200 : result.duplicate ? 200 : 400, result);
  }

  if (p === "/api/campus" && req.method === "GET") {
    const data = await readState();
    return send(
      res,
      200,
      campusOverview({
        data: data || {},
        profile: data?.structuredProfile || {},
      }),
    );
  }

  if (p === "/api/campus/drives" && req.method === "POST") {
    const body = (await readJson(req)) || {};
    const data = await readState();
    if (!data) return send(res, 404, { error: "Workspace not found." });
    const drive = addCampusDrive(data, body);
    appendAudit(data, {
      actor: "owner",
      action: "campus_drive_added",
      detail: drive.company,
    });
    await writeState(data);
    return send(
      res,
      200,
      campusOverview({ data, profile: data.structuredProfile || {} }),
    );
  }

  if (p === "/api/watchlist" && req.method === "GET") {
    const data = await readState();
    return send(res, 200, {
      watchlist: data?.watchlist || [],
      lastPolledAt: data?.watchlistLastPolledAt || null,
    });
  }

  if (p === "/api/watchlist" && req.method === "POST") {
    const body = (await readJson(req)) || {};
    const data = await readState();
    if (!data) return send(res, 404, { error: "Workspace not found." });
    const entry = addWatchlistCompany(data, body);
    appendAudit(data, {
      actor: "owner",
      action: "watchlist_add",
      detail: entry.name,
    });
    await writeState(data);
    return send(res, 200, { watchlist: data.watchlist, added: entry });
  }

  if (p === "/api/watchlist/remove" && req.method === "POST") {
    const body = (await readJson(req)) || {};
    const data = await readState();
    if (!data) return send(res, 404, { error: "Workspace not found." });
    const removed = removeWatchlistCompany(data, body.id || body.name);
    await writeState(data);
    return send(res, 200, { removed, watchlist: data.watchlist || [] });
  }

  if (p === "/api/outreach/plan" && req.method === "GET") {
    const data = (await readState()) || {};
    const now = new Date();
    return send(res, 200, {
      progress: weeklyReferralProgress(data, now),
      plan: mondayPlan({ data, jobs: data.jobs || [], now }),
      nudges: warmNudges({ data, now }),
      analytics: outreachAnalytics(data),
      startup: startupLane({ data, jobs: data.jobs || [] }),
      contacts: data.contacts || [],
      events: (data.outreachEvents || []).slice(-25).reverse(),
    });
  }

  if (p === "/api/outreach/targets" && req.method === "POST") {
    const body = (await readJson(req)) || {};
    const data = await readState();
    return send(
      res,
      200,
      targetBuilder({
        job: { company: body.company, title: body.title, id: body.jobId },
        profile: data?.structuredProfile || {},
      }),
    );
  }

  if (p === "/api/outreach/drafts" && req.method === "POST") {
    const body = (await readJson(req)) || {};
    const data = await readState();
    if (!data) return send(res, 404, { error: "Workspace not found." });
    const job =
      (data.jobs || []).find((item) => item.id === body.jobId) ||
      body.job ||
      {};
    const profile = data.structuredProfile || {};
    const projects = data.projects || profile.projects || [];
    const draft = draftOutreach({
      kind: body.kind || "referral",
      variant: body.variant || "A",
      job,
      contact: body.contact || {},
      profile,
      projects,
    });
    appendAudit(data, {
      actor: "owner",
      action: "outreach_draft_created",
      detail: `${draft.kind} draft for ${job.company || "unknown"}`,
    });
    await writeState(data);
    return send(res, 200, draft);
  }

  if (p === "/api/outreach/events" && req.method === "POST") {
    const body = (await readJson(req)) || {};
    const data = await readState();
    if (!data) return send(res, 404, { error: "Workspace not found." });
    const event = logOutreachEvent(data, body);
    appendAudit(data, {
      actor: "owner",
      action: "outreach_event_logged",
      detail: `${event.type} ${event.template}`,
    });
    await writeState(data);
    return send(res, 200, { event, analytics: outreachAnalytics(data) });
  }

  if (p === "/api/outreach/contacts" && req.method === "POST") {
    const body = (await readJson(req)) || {};
    const data = await readState();
    if (!data) return send(res, 404, { error: "Workspace not found." });
    if (body.id && body.patch) {
      const contact = updateContact(data, body.id, body.patch);
      await writeState(data);
      return send(res, 200, contact);
    }
    const contact = addContact(data, body);
    await writeState(data);
    return send(res, 200, contact);
  }

  return false;
}
