#!/usr/bin/env node
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), "..");

function diskFree(dataDir, statfsImpl) {
  try {
    const stats = statfsImpl ? statfsImpl(dataDir) : fs.statfsSync(dataDir);
    return Number(stats.bavail ?? stats.bfree ?? 0) * Number(stats.bsize ?? 0);
  } catch {
    return null;
  }
}

function checkDb(dataDir) {
  const dbPath = path.join(dataDir, "northstar.db");
  if (!fs.existsSync(dbPath))
    return {
      status: "ok",
      detail: "No database yet (JSON or not initialized).",
    };
  try {
    // Lazy import so doctor works even if native module is unavailable.
    return import("better-sqlite3").then(({ default: Database }) => {
      const db = new Database(dbPath, { readonly: true, fileMustExist: true });
      try {
        const row = db.prepare("PRAGMA integrity_check").get();
        const result = Object.values(row || {})[0];
        return {
          status: result === "ok" ? "ok" : "fail",
          detail:
            result === "ok"
              ? `SQLite integrity ok (${dbPath}).`
              : `Integrity check: ${result}`,
        };
      } finally {
        db.close();
      }
    });
  } catch (error) {
    return { status: "fail", detail: `Database error: ${error.message}` };
  }
}

/**
 * Check Node, Ollama, Playwright browsers, Google tokens, ntfy reachability,
 * disk space, database health and clock/timezone.
 */
export async function runDoctor({
  env = process.env,
  dataDir = path.join(ROOT, "data"),
  rootDir = ROOT,
  fetchImpl = fetch,
  statfsImpl = null,
  nodeVersion = process.versions.node,
  now = new Date(),
} = {}) {
  const checks = [];
  const add = (name, status, detail) => checks.push({ name, status, detail });
  const nodeMajor = Number(String(nodeVersion).split(".")[0]);
  add(
    "node",
    nodeMajor >= 22 ? "ok" : "fail",
    `Node ${nodeVersion} (need >= 22).`,
  );

  try {
    const response = await fetchImpl("http://127.0.0.1:11434/api/tags", {
      signal: AbortSignal.timeout(3000),
    });
    if (response.ok) {
      const payload = await response.json().catch(() => ({}));
      const count = Array.isArray(payload.models) ? payload.models.length : 0;
      add(
        "ollama",
        count > 0 ? "ok" : "warn",
        count > 0
          ? `Ollama reachable with ${count} model(s).`
          : "Ollama reachable but no models pulled.",
      );
    } else {
      add(
        "ollama",
        "warn",
        `Ollama returned ${response.status}; cloud routes still work.`,
      );
    }
  } catch (error) {
    add("ollama", "warn", `Ollama not reachable: ${error.message}`);
  }

  const browserPaths = [
    env.PLAYWRIGHT_BROWSERS_PATH,
    process.platform === "win32"
      ? path.join(
          env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"),
          "ms-playwright",
        )
      : process.platform === "darwin"
        ? path.join(os.homedir(), "Library", "Caches", "ms-playwright")
        : path.join(os.homedir(), ".cache", "ms-playwright"),
  ].filter(Boolean);
  const browserDir = browserPaths.find((dir) => fs.existsSync(dir));
  add(
    "playwright",
    browserDir ? "ok" : "warn",
    browserDir
      ? `Playwright browsers found at ${browserDir}.`
      : "Playwright browsers not found. Run npx playwright install chromium if you use live fill mode.",
  );

  const googleClient = env.GMAIL_CLIENT_ID || env.GOOGLE_CLIENT_ID;
  const tokenFiles = [
    "google-tokens.json",
    "google-token.json",
    "tokens.json",
  ].filter((file) => fs.existsSync(path.join(dataDir, file)));
  add(
    "google",
    googleClient && (tokenFiles.length > 0 || env.GOOGLE_REFRESH_TOKEN)
      ? "ok"
      : googleClient || tokenFiles.length
        ? "warn"
        : "warn",
    googleClient && (tokenFiles.length > 0 || env.GOOGLE_REFRESH_TOKEN)
      ? `Google OAuth configured (${tokenFiles.join(", ") || "env token"}).`
      : "Google OAuth is not fully configured (GMAIL_CLIENT_ID + connected token).",
  );

  const ntfyTopic = env.NTFY_TOPIC || "";
  if (!ntfyTopic) {
    add("ntfy", "warn", "NTFY_TOPIC not set; push notifications are off.");
  } else {
    try {
      const base = (env.NTFY_SERVER || "https://ntfy.sh").replace(/\/$/, "");
      const response = await fetchImpl(
        `${base}/${encodeURIComponent(ntfyTopic)}/json?poll=1&since=24h`,
        {
          signal: AbortSignal.timeout(4000),
        },
      );
      add(
        "ntfy",
        response.ok ? "ok" : "warn",
        `ntfy ${base} returned ${response.status} for topic ${ntfyTopic}.`,
      );
    } catch (error) {
      add("ntfy", "warn", `ntfy unreachable: ${error.message}`);
    }
  }

  const free = diskFree(fs.existsSync(dataDir) ? dataDir : rootDir, statfsImpl);
  if (free == null) add("disk", "warn", "Could not read free disk space.");
  else {
    const mb = Math.round(free / (1024 * 1024));
    add(
      "disk",
      free > 500 * 1024 * 1024 ? "ok" : "fail",
      `${mb} MB free in data folder.`,
    );
  }

  let dbCheck;
  try {
    dbCheck = await checkDb(dataDir);
  } catch (error) {
    dbCheck = { status: "fail", detail: `Database error: ${error.message}` };
  }
  add("database", dbCheck.status, dbCheck.detail);

  try {
    const timezone =
      env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(now);
    add(
      "clock",
      "ok",
      `Local time ${now.toISOString()}, timezone ${timezone}.`,
    );
  } catch {
    add("clock", "fail", "Invalid local timezone.");
  }

  return {
    ok: checks.every((check) => check.status !== "fail"),
    checks,
    generatedAt: now.toISOString(),
  };
}

export function formatDoctorReport(report) {
  const lines = ["Northstar doctor"];
  for (const check of report.checks) {
    const mark =
      check.status === "ok"
        ? "OK  "
        : check.status === "warn"
          ? "WARN"
          : "FAIL";
    lines.push(`[${mark}] ${check.name}: ${check.detail}`);
  }
  lines.push(
    report.ok
      ? "Result: ready."
      : "Result: fix FAIL items before running the agent.",
  );
  return lines.join("\n");
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const json = process.argv.includes("--json");
  runDoctor({}).then((report) => {
    console.log(
      json ? JSON.stringify(report, null, 2) : formatDoctorReport(report),
    );
    process.exitCode = report.ok ? 0 : 1;
  });
}
