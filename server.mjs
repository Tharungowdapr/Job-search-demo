import http from "node:http";
import { loadEnv } from "./config/load-env.mjs";
loadEnv();
import fs from "node:fs/promises";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { scheduledSearch } from "./services/scheduled-search.mjs";
import {
  mergeJobs,
  normalizeSources,
  reviewJob,
  runPostScan,
} from "./core/review.mjs";
import {
  emptyStructuredProfile,
  validateStructuredProfile,
} from "./profile.mjs";
import { APPLICATION_STATES, addHumanBarrier } from "./workflow.mjs";
import { closeApplicationBrowser } from "./browser-agent.mjs";
import { createSecretVault } from "./llm/vault.mjs";
import { createModelRouter } from "./llm/router.mjs";
import {
  createWorkspaceStore,
  migrateWorkspaceJson,
} from "./storage/index.mjs";
import { issueCsrfCookie, validateRequest } from "./services/security.mjs";

import { handleSystem } from "./routes/system.mjs";
import { handleProfile } from "./routes/profile.mjs";
import { handleWorkspace } from "./routes/workspace.mjs";
import { handleApplications } from "./routes/applications.mjs";
import { handleResumes } from "./routes/resumes.mjs";
import { handleDiscovery } from "./routes/discovery.mjs";
import { handleAgent } from "./routes/agent.mjs";
import { handleAuth } from "./routes/auth.mjs";
import { handleApprovals } from "./routes/approvals.mjs";
import { handleAssist } from "./routes/assist.mjs";
import { handleDiagnostics } from "./routes/diagnostics.mjs";
import { handleMcp, handleMcpCallback } from "./routes/mcp.mjs";
import { handleIntake } from "./routes/intake.mjs";
import { handleFeatures } from "./routes/features.mjs";
import { handleSources } from "./routes/sources.mjs";
import { handleGoogle, handleGoogleCallback } from "./routes/google.mjs";
import { handlePrepare } from "./routes/prepare.mjs";
import { createAuth } from "./services/auth.mjs";
import { loadProviders } from "./sources/registry.mjs";
import {
  migrateSecretsToVault,
  restoreDefaultProviders,
} from "./services/app-secrets.mjs";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(process.env.NORTHSTAR_DATA_DIR || path.join(ROOT, "data"));
// Load simple KEY=VALUE lines from .env when present (start.ps1 also does this).
try {
  const envText = readFileSync(path.join(ROOT, ".env"), "utf8");
  for (const line of envText.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z][A-Z0-9_]*)=(.*)$/);
    if (!match) continue;
    if (process.env[match[1]] === undefined)
      process.env[match[1]] = match[2].trim().replace(/^["']|["']$/g, "");
  }
} catch {
  // No .env file is fine.
}
const PORT = Number(process.env.PORT || 8765);
// Bind IPv4 explicitly; Windows environments may reserve or strand ::1:8765.
const HOST = process.env.NORTHSTAR_HOST || "127.0.0.1";
const MOBILE_HOST = String(process.env.NORTHSTAR_MOBILE_HOST || "").trim().toLowerCase();
const PUBLIC_HOSTS = String(process.env.NORTHSTAR_PUBLIC_HOST || "")
  .split(",")
  .map((item) => item.trim().toLowerCase())
  .filter(Boolean);
const auth = createAuth({ env: process.env });
const GMAIL_CLIENT_ID = String(process.env.GMAIL_CLIENT_ID || "").trim();
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535)
  throw new Error("PORT must be an integer from 1 to 65535.");
if (
  GMAIL_CLIENT_ID &&
  !/^[0-9]+-[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(GMAIL_CLIENT_ID)
)
  throw new Error(
    "GMAIL_CLIENT_ID is not a valid Google OAuth web client identifier.",
  );
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};
const applicationBusy = new Set();
let assistTokenCache = null;
async function getAssistToken() {
  if (assistTokenCache) return assistTokenCache;
  const tokenPath = path.join(DATA_DIR, "assist-token");
  try {
    assistTokenCache = (await fs.readFile(tokenPath, "utf8")).trim();
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    assistTokenCache = (await import("node:crypto"))
      .randomBytes(24)
      .toString("hex");
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(tokenPath, assistTokenCache, { mode: 0o600 });
  }
  return assistTokenCache;
}
const secretVault = createSecretVault({ directory: DATA_DIR });
let usageWriteQueue = Promise.resolve();
const modelRouter = createModelRouter({
  vault: secretVault,
  onUsage: (record) => {
    usageWriteQueue = usageWriteQueue.then(async () => {
      const usagePath = path.join(DATA_DIR, "llm-usage.json");
      let records = [];
      try {
        records = JSON.parse(await fs.readFile(usagePath, "utf8"));
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
      records.push(record);
      await fs.writeFile(
        usagePath,
        JSON.stringify(records.slice(-500), null, 2),
        { mode: 0o600 },
      );
    });
    return usageWriteQueue;
  },
});
const store = createWorkspaceStore({
  dataDir: DATA_DIR,
  databaseUrl: process.env.DATABASE_URL,
});
await store.init();
const migration = await migrateWorkspaceJson({ dataDir: DATA_DIR, store });
if (migration.migrated)
  logEvent("info", "workspace_migrated", { backup: migration.backupPath });

function logEvent(level, event, details = {}) {
  process.stdout.write(
    `${JSON.stringify({ time: new Date().toISOString(), level, event, ...details })}\n`,
  );
}

async function readState() {
  const state = await store.load();
  return state;
}
async function writeState(value, options) {
  return store.save(value, options);
}

// One-time startup housekeeping: move plaintext credentials into the encrypted
// vault and restore default-on free job feeds that were stored as disabled.
try {
  const startupData = await readState();
  if (startupData) {
    const migrated = await migrateSecretsToVault(secretVault, startupData);
    let restored = false;
    try {
      const loaded = await loadProviders();
      restored = restoreDefaultProviders(startupData, loaded.providers);
    } catch {
      restored = false;
    }
    const hnFieldsFixed = migrateSwappedHackerNews(startupData);
    let post = null;
    const needsPrefFilter =
      Number(startupData.settings?.preferenceFilterVersion || 0) < 3;
    if (
      needsPrefFilter ||
      hnFieldsFixed ||
      (startupData.jobs || []).some(
        (job) => !Number.isFinite(Number(job.score)),
      )
    ) {
      post = runPostScan(startupData, { now: new Date() });
      startupData.settings = {
        ...(startupData.settings || {}),
        preferenceFilterVersion: 3,
      };
    }
    if (migrated || restored || hnFieldsFixed || post) {
      await writeState(startupData);
      logEvent("info", "startup_migration", {
        secretsMovedToVault: migrated,
        providersRestored: restored,
        hackNewsFieldsFixed: hnFieldsFixed,
        jobsScored: post?.scored || 0,
        digestItems: post?.digestItems || 0,
      });
    }
  }
} catch (error) {
  logEvent("error", "startup_migration_failed", { message: error.message });
}
function decodeHtmlText(value) {
  return String(value || "")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/gi, "&");
}

// Older Hacker News imports put the role in `company` and the company in
// `title`. Swap them once and carry the corrected labels into applications.
function migrateSwappedHackerNews(data) {
  let changed = false;
  const fixed = new Map();
  data.jobs = (data.jobs || []).map((job) => {
    const isHackerNews =
      job.source === "hackernews" ||
      job.sourceName === "Hacker News Who is Hiring" ||
      job.ats === "hackernews";
    if (!isHackerNews || job.hnFieldsFixed) return job;
    const oldTitle = decodeHtmlText(job.title);
    const oldCompany = decodeHtmlText(job.company);
    const company = oldTitle || "Hacker News";
    let title = oldCompany;
    if (!title || /^https?:\/\//i.test(title)) title = "Software Engineer";
    const next = {
      ...job,
      title,
      company,
      hnFieldsFixed: true,
    };
    fixed.set(job.id, next);
    changed = true;
    return next;
  });
  if (!fixed.size) return false;
  data.applications = (data.applications || []).map((app) => {
    const job = fixed.get(app.jobId);
    if (!job) return app;
    changed = true;
    return {
      ...app,
      jobTitle: job.title,
      company: job.company,
      tailoredResume: app.tailoredResume
        ? { ...app.tailoredResume, jobTitle: job.title, company: job.company }
        : app.tailoredResume,
    };
  });
  data.tailoredResumes = (data.tailoredResumes || []).map((entry) => {
    const job = fixed.get(entry.jobId);
    if (!job) return entry;
    changed = true;
    return {
      ...entry,
      jobTitle: job.title,
      company: job.company,
      variant: entry.variant
        ? { ...entry.variant, jobTitle: job.title, company: job.company }
        : entry.variant,
    };
  });
  return changed;
}

async function recoverInterruptedSubmissions(data) {
  if (!data || !Array.isArray(data.applications)) return data;
  let changed = false;
  data.applications = data.applications.map((application) => {
    if (application.state !== APPLICATION_STATES.APPROVED_TO_SUBMIT ||
        applicationBusy.has(application.id))
      return application;
    changed = true;
    return addHumanBarrier(application, {
      id: "interrupted-submit",
      type: "submission_outcome",
      label:
        "The local server restarted after approval. Verify the employer page or inbox before attempting another submission.",
    });
  });
  if (changed) await writeState(data);
  return data;
}
function respond(res, status, body, headers = {}) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...headers,
  });
  res.end(JSON.stringify(body));
}
// Route modules call send(); returning true lets the dispatcher know a route
// handled the request.
function send(res, status, body, headers = {}) {
  respond(res, status, body, headers);
  return true;
}
function validLocalRequest(req) {
  return validateRequest(req, { port: PORT, allowedHosts: PUBLIC_HOSTS }).ok;
}
async function readJson(req, maxBytes = 2_000_000) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw new Error("Request body is too large.");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

export { reviewJob };

const ROUTES = [
  handlePrepare,
  handleAssist,
  handleDiagnostics,
  handleIntake,
  handleFeatures,
  handleSources,
  handleGoogle,
  handleMcp,
  handleAuth,
  handleApprovals,
  handleSystem,
  handleProfile,
  handleWorkspace,
  handleApplications,
  handleResumes,
  handleDiscovery,
  handleAgent,
];
const context = {
  send,
  readJson,
  readState,
  writeState,
  workspaceRevision: (data) => store.revisionOf?.(data) ?? null,
  versionedWorkspace: store.kind === "sql",
  DATA_DIR,
  GMAIL_CLIENT_ID,
  HOST,
  secretVault,
  modelRouter,
  recoverInterruptedSubmissions,
  reviewJob,
  mergeJobs,
  normalizeSources,
  emptyStructuredProfile,
  validateStructuredProfile,
  applicationBusy,
  storageDialect: store.dialect || store.kind,
  auth,
  isMobileHost: (req) => Boolean(MOBILE_HOST) && String(req.headers.host || "").split(":")[0].toLowerCase() === MOBILE_HOST,
};

async function handleApi(req, res, url) {
  const assistRequest =
    ["/api/assist/plan", "/api/intake/capture"].includes(url.pathname) &&
    req.method === "POST"
      ? await (async () => {
          const expected = await getAssistToken();
          const provided = String(
            req.headers["x-northstar-assist-token"] || "",
          ).trim();
          return Boolean(
            expected &&
            provided &&
            expected.length === provided.length &&
            Buffer.from(expected).equals(Buffer.from(provided)),
          );
        })()
      : false;
  if (
    ["/api/assist/plan", "/api/intake/capture"].includes(url.pathname) &&
    req.method === "POST" &&
    !assistRequest
  )
    return respond(res, 403, {
      error: "Assist token is missing or invalid. Copy data/assist-token.",
    });
  const check = validateRequest(req, {
    port: PORT,
    allowedHosts: [...PUBLIC_HOSTS, MOBILE_HOST].filter(Boolean),
    skipLocalChecks: assistRequest,
  });
  if (!check.ok) return respond(res, check.status, { error: check.error });
  const cookie = issueCsrfCookie(req);
  if (cookie) res.setHeader("Set-Cookie", cookie);
  const open = [
    "/api/auth/login",
    "/api/auth/status",
    "/api/auth/logout",
    "/api/health",
  ].includes(url.pathname);
  if (!open && auth.enabled && !auth.verifySession(req.headers.cookie))
    return respond(res, 401, { error: "Sign in is required." });
  if (url.pathname === "/api/mobile/overview" && req.method === "GET") {
    const data = await readState();
    const jobs = (data?.jobs || []).filter((job) => !job.demo && !job.fixture && !job.sample)
      .map(({ id, title, company, location, status, salaryText, eligibilityReview, description }) =>
        ({ id, title, company, location, status, salaryText, description: String(description || "").slice(0, 6000),
          eligibility: eligibilityReview?.decision, reason: eligibilityReview?.summary }));
    const applications = (data?.applications || []).map(({ id, jobId, jobTitle, company, state, stage, submittedAt }) =>
      ({ id, jobId, jobTitle, company, state: state || stage, submittedAt }));
    return respond(res, 200, { jobs, applications });
  }
  for (const handler of ROUTES)
    if (await handler(context, req, res, url)) return;
  return respond(res, 404, { error: "API route not found." });
}
function handleHealth(req, res) {
  if (!validLocalRequest(req))
    return respond(res, 403, {
      error: "Cross-origin requests are not allowed.",
    });
  return respond(res, 200, {
    ok: true,
    app: "Northstar",
    version: 1,
    host: HOST,
    gmailConfigured: Boolean(GMAIL_CLIENT_ID),
  });
}
async function serveStatic(req, res, url) {
  const publicPath =
    url.pathname === "/" ? "/index.html" :
    url.pathname === "/login" ? "/login.html" :
    url.pathname === "/mobile" ? "/mobile.html" : url.pathname;
  const publicFiles = new Set([
    "/index.html", "/login.html", "/styles.css", "/manifest.webmanifest",
    "/mobile.html", "/mobile.webmanifest",
    "/core/job-insights.mjs", "/core/match.mjs", "/core/semantic.mjs",
    "/core/signals.mjs",
  ]);
  if (!publicFiles.has(publicPath) &&
      !/^\/web\/(?:[\w-]+\/)*[\w-]+\.(?:js|css|svg)$/.test(publicPath)) {
    res.writeHead(404);
    return res.end("Not found");
  }
  const file = path.join(ROOT, publicPath);
  let content;
  try {
    content = await fs.readFile(file);
  } catch {
    res.writeHead(404);
    return res.end("Not found");
  }
  const headers = {
    "Content-Type": MIME[path.extname(file)] || "application/octet-stream",
    "Cache-Control": "no-cache, must-revalidate",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
    "Content-Security-Policy":
      "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' https://accounts.google.com/gsi/; connect-src 'self' https://accounts.google.com https://gmail.googleapis.com https://oauth2.googleapis.com; frame-src https://accounts.google.com; form-action 'self'; base-uri 'self'; frame-ancestors 'none'",
  };
  const cookie = issueCsrfCookie(req);
  if (publicPath === "/web/mobile-sw.js") headers["Service-Worker-Allowed"] = "/mobile";
  if (cookie) headers["Set-Cookie"] = cookie;
  res.writeHead(200, headers);
  res.end(content);
}
const server = http.createServer(async (req, res) => {
  try {
    const requestHost = String(req.headers.host || "")
      .split(":")[0]
      .toLowerCase();
    if (!["127.0.0.1", "localhost", ...PUBLIC_HOSTS, ...[MOBILE_HOST].filter(Boolean)].includes(requestHost))
      return respond(res, 400, {
        error: "Use the local address printed by Northstar.",
      });
    const url = new URL(
      req.url,
      `http://${req.headers.host || `${HOST}:${PORT}`}`,
    );
    if (MOBILE_HOST && requestHost === MOBILE_HOST) {
      if (!auth.enabled || !process.env.SESSION_SECRET?.trim())
        return respond(res, 503, { error: "Configure Northstar sign-in and SESSION_SECRET for mobile access." });
      if (url.pathname === "/") {
        res.writeHead(302, { Location: "/mobile" });
        return res.end();
      }
      if (!["/mobile", "/mobile.webmanifest", "/web/mobile.js", "/web/mobile-sw.js",
        "/web/design.css", "/web/icon.svg", "/web/api.js", "/api/auth/status",
        "/api/auth/login", "/api/auth/logout", "/api/mobile/overview", "/api/jobs/decide"].includes(url.pathname))
        return respond(res, 404, { error: "This page is available on the laptop." });
    }
    if (url.pathname === "/healthz" && req.method === "GET")
      handleHealth(req, res);
    else if (url.pathname === "/oauth/google/callback" && req.method === "GET")
      await handleGoogleCallback(context, req, res, url);
    else if (url.pathname === "/oauth/mcp/callback" && req.method === "GET")
      await handleMcpCallback(context, req, res, url);
    else if (url.pathname.startsWith("/api/")) await handleApi(req, res, url);
    else if (req.method === "GET" || req.method === "HEAD")
      await serveStatic(req, res, url);
    else respond(res, 405, { error: "Method not allowed." });
  } catch (error) {
    logEvent("error", "request_failed", {
      method: req.method,
      path: String(req.url || "")
        .split("?")[0]
        .slice(0, 200),
      message: error.message || "Unexpected local server error.",
    });
    respond(res, error.code === "WORKSPACE_CONFLICT" ? 409 : 500, {
      error: error.message || "Unexpected local server error.",
    });
  }
});
server.on("error", (error) => {
  if (error.code === "EADDRINUSE")
    logEvent("error", "server_port_in_use", { port: PORT });
  else logEvent("error", "server_start_failed", { message: error.message });
  process.exitCode = 1;
});
server.listen(PORT, HOST, () =>
  logEvent("info", "server_started", {
    url: `http://${HOST}:${PORT}`,
    port: PORT,
    storage: store.dialect || store.kind,
  }),
);

let schedulerBusy = false;
async function scheduledSweep() {
  if (schedulerBusy) return;
  schedulerBusy = true;
  try {
    const result = await scheduledSearch({
      read: readState, write: writeState,
      acquireLease: store.acquireLease.bind(store),
      releaseLease: store.releaseLease.bind(store),
    }, { dataDir: DATA_DIR });
    if (result) logEvent("info", "scheduled_search", result);
  } catch (error) {
    logEvent("error", "scheduled_search_failed", { message: error.message });
  } finally {
    schedulerBusy = false;
  }
}
const schedulerTimer = setInterval(scheduledSweep, 60_000);
schedulerTimer.unref();
server.once("listening", scheduledSweep);

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logEvent("info", "server_shutdown_started", { signal });
  clearInterval(schedulerTimer);
  const forceExit = setTimeout(() => {
    logEvent("error", "server_shutdown_timeout");
    process.exit(1);
  }, 10_000);
  forceExit.unref();
  server.close(async () => {
    try {
      const data = await readState();
      for (const application of data?.applications || [])
        if (application.sessionId)
          await closeApplicationBrowser(application.sessionId);
      await store.close();
      logEvent("info", "server_shutdown_complete");
      process.exitCode = 0;
    } catch (error) {
      logEvent("error", "server_shutdown_failed", { message: error.message });
      process.exitCode = 1;
    }
  });
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
