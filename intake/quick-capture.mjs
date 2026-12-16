import { jobHash } from "../core/jobs-quality.mjs";
import { postingGuard } from "../security/posting-guard.mjs";

const URL_RE = /https?:\/\/[^\s<>"']+/i;

export function extractFirstUrl(text = "") {
  const match = String(text).match(URL_RE);
  return match ? match[0].replace(/[.,;)]+$/, "") : null;
}

/**
 * Owner-only auth for quick capture channels.
 * Telegram: exact chat id and optional topic/secret prefix.
 * ntfy: topic secret must match configured topic.
 * email-to-self: sender must match owner email.
 * browser extension: loopback assist token.
 */
export function verifyCaptureAuth({
  channel = "",
  chatId = "",
  topic = "",
  from = "",
  token = "",
  text = "",
  settings = {},
  assistToken = "",
} = {}) {
  if (channel === "telegram") {
    const expected = String(settings.telegramChatId || "").trim();
    if (!expected || String(chatId).trim() !== expected)
      return { ok: false, reason: "Telegram chat id is not the owner." };
    const secret = settings.telegramCaptureSecret || "";
    if (secret && !String(text).trim().startsWith(secret))
      return { ok: false, reason: "Telegram capture secret is missing." };
    return { ok: true };
  }
  if (channel === "ntfy") {
    const expected = String(settings.ntfyTopic || "").trim();
    if (!expected || String(topic).trim() !== expected)
      return { ok: false, reason: "ntfy topic is not the owner topic." };
    return { ok: true };
  }
  if (channel === "email") {
    const owner = String(
      settings.ownerEmail || settings.email || settings.gmailAddress || "",
    )
      .trim()
      .toLowerCase();
    const sender = String(from).trim().toLowerCase();
    const senderAddress = sender.match(/<([^>]+)>/)?.[1] || sender;
    if (!owner || senderAddress !== owner)
      return { ok: false, reason: "Email sender is not the owner email." };
    return { ok: true };
  }
  if (channel === "browser") {
    if (!assistToken || String(token) !== String(assistToken))
      return { ok: false, reason: "Browser assist token is invalid." };
    return { ok: true };
  }
  return { ok: false, reason: "Unknown capture channel." };
}

export function parseCaptureCommand(text = "", settings = {}) {
  const raw = String(text || "").trim();
  const secret = settings.telegramCaptureSecret || "";
  const body =
    secret && raw.startsWith(secret) ? raw.slice(secret.length).trim() : raw;
  const url = extractFirstUrl(body);
  if (!url) return null;
  const command = body.replace(url, "").trim().toLowerCase();
  const allowed = ["", "apply", "add", "save"];
  if (!allowed.includes(command)) return null;
  return { url, command: command || "apply" };
}

function guessTitle(text = "") {
  const firstLine = String(text)
    .split(/\n|<br\s*\/?>|<\/h1>/i)
    .map((line) =>
      line
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .find((line) => line.length > 4);
  return (firstLine || "Captured job").slice(0, 120);
}

/**
 * Add a captured URL to the job queue with dedupe, extraction and optional
 * scoring. Uses injected fetch/extract/score functions so tests need no network.
 */
export async function captureJob({
  data,
  text = "",
  url = null,
  channel = "telegram",
  now = new Date(),
  fetchPage = async () => null,
  extract = async () => null,
  score = async () => null,
} = {}) {
  const targetUrl = url || extractFirstUrl(text);
  if (!targetUrl || !/^https?:\/\//i.test(targetUrl))
    return { ok: false, reason: "No valid URL found." };
  if (!Array.isArray(data.jobs)) data.jobs = [];
  const duplicate = data.jobs.find(
    (job) => job.url === targetUrl || job.capturedUrl === targetUrl,
  );
  if (duplicate)
    return {
      ok: false,
      duplicate: true,
      jobId: duplicate.id,
      reason: "Job already exists.",
    };
  const overallHash = jobHash({
    company: "",
    title: targetUrl,
    description: targetUrl,
  });
  if ((data.capturedUrlHashes || []).includes(overallHash))
    return { ok: false, duplicate: true, reason: "URL already captured." };

  const page = await fetchPage(targetUrl).catch(() => null);
  const pageText =
    typeof page === "string" ? page : page?.text || page?.html || "";
  const rawText = String(pathOr(page, ["text"]) || pageText || text);
  const guard = postingGuard(rawText);
  if (guard.verdict === "blocked")
    return {
      ok: false,
      reason: "Posting blocked by posting guard.",
      guard,
    };
  const visibleText = (guard.cleanText || rawText)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 8000);
  let extracted = null;
  try {
    extracted = await extract({ url: targetUrl, text: visibleText });
  } catch {
    extracted = null;
  }
  const job = {
    id: `capture-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    title:
      extracted?.title || pathOr(page, ["title"]) || guessTitle(visibleText),
    company: extracted?.company || "",
    url: targetUrl,
    capturedUrl: targetUrl,
    description: extracted?.description || visibleText.slice(0, 4000),
    guard,
    compensation: extracted?.compensation || "",
    location: extracted?.location || "",
    source: `quick-capture:${channel}`,
    sourceName: `Quick capture (${channel})`,
    lane: extracted?.lane || "standard",
    status: "captured",
    postedAt: extracted?.postedAt || now.toISOString(),
    firstSeenAt: now.toISOString(),
    capturedAt: now.toISOString(),
    capturedFrom: channel,
    score: 0,
  };
  if (score) {
    try {
      const scored = await score(job, data);
      if (typeof scored === "number") job.score = scored;
      else if (scored && typeof scored.score === "number")
        job.score = scored.score;
    } catch {
      // Scoring can run later in the pipeline.
    }
  }
  data.jobs.push(job);
  if (!Array.isArray(data.capturedUrlHashes)) data.capturedUrlHashes = [];
  data.capturedUrlHashes.push(overallHash);
  return {
    ok: true,
    job,
    immediatePush: Boolean(data.settings?.quickCapturePush),
  };
}

function pathOr(value, keys) {
  let current = value;
  for (const key of keys) {
    if (current == null) return undefined;
    current = current[key];
  }
  return current;
}
