/**
 * Provider registry: loads `sources/providers/*.mjs` (skips `_` files),
 * validates the contract, tracks per-provider health and circuit breakers.
 * Ported (MIT) concept from career-ops `providers/_registry.mjs`
 * (Copyright (c) 2026 Santiago Fernández de Valderrama). See NOTICE.md.
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import Database from "better-sqlite3";
import { createHttpClient } from "./providers/_shared.mjs";
import { allowedHostsFor } from "./allowlist.mjs";

export const CIRCUIT_FAILURES = 3;
export const CIRCUIT_COOLDOWN_MS = 5 * 60_000;
export const REQUIRED_KEYS = [
  "id",
  "label",
  "kind",
  "defaultEnabled",
  "risk",
  "fetch",
];
export const PROVIDER_KINDS = ["api", "rss", "parser"];

export function validateProvider(provider, file = "") {
  if (!provider || typeof provider !== "object")
    return [`${file}: default export must be an object`];
  const errors = REQUIRED_KEYS.filter((key) => provider[key] === undefined).map(
    (key) => `${file}: missing ${key}`,
  );
  if (provider.id && !/^[a-z0-9][a-z0-9-]*$/.test(provider.id))
    errors.push(`${file}: invalid id`);
  if (provider.kind && !PROVIDER_KINDS.includes(provider.kind))
    errors.push(`${file}: invalid kind`);
  if (typeof provider.fetch !== "function")
    errors.push(`${file}: fetch must be a function`);
  if (provider.detect !== undefined && typeof provider.detect !== "function")
    errors.push(`${file}: detect must be a function`);
  if (!["public-api", "undocumented", "tos-unverified"].includes(provider.risk))
    errors.push(`${file}: invalid risk`);
  return errors;
}

export function loadProvidersSync(dir = path.resolve("sources/providers")) {
  // Used only for contract tests with already-imported modules; runtime uses async loader below.
  return fs
    .readdirSync(dir)
    .filter((file) => file.endsWith(".mjs") && !file.startsWith("_"))
    .sort();
}

export async function loadProviders(dir = path.resolve("sources/providers")) {
  const files = (await fsp.readdir(dir))
    .filter((file) => file.endsWith(".mjs") && !file.startsWith("_"))
    .sort();
  const providers = [];
  const errors = [];
  for (const file of files) {
    try {
      const mod = await import(
        new URL(`file://${path.resolve(dir, file)}`).href
      );
      const provider = mod.default;
      const problems = validateProvider(provider, file);
      if (problems.length) {
        errors.push(...problems);
        continue;
      }
      providers.push({ ...provider, file });
    } catch (error) {
      errors.push(`${file}: failed to import (${error.message})`);
    }
  }
  return { providers, errors };
}

/** SQLite-backed provider health store (table `provider_health`). */
export function createHealthStore(databasePath = ":memory:") {
  const db =
    databasePath === ":memory:"
      ? new Database(":memory:")
      : new Database(path.resolve(databasePath));
  db.pragma("journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS provider_health (
      provider TEXT PRIMARY KEY,
      last_ok TEXT,
      last_error TEXT,
      fail_count INTEGER NOT NULL DEFAULT 0,
      success_count INTEGER NOT NULL DEFAULT 0,
      avg_ms REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'unknown',
      blocked INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS provider_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider TEXT NOT NULL,
      started_at TEXT NOT NULL,
      ms INTEGER,
      ok INTEGER NOT NULL,
      count INTEGER NOT NULL DEFAULT 0,
      error TEXT
    );
  `);
  const row = (provider) =>
    db
      .prepare("SELECT * FROM provider_health WHERE provider=?")
      .get(provider) || null;
  return {
    close() {
      db.close();
    },
    get(provider) {
      return row(provider);
    },
    all() {
      return db
        .prepare("SELECT * FROM provider_health ORDER BY provider")
        .all();
    },
    recordSuccess(provider, { ms = 0, count = 0, now = new Date() } = {}) {
      const existing = row(provider);
      const successCount = (existing?.success_count || 0) + 1;
      const avgMs = existing
        ? (existing.avg_ms * existing.success_count + ms) / successCount
        : ms;
      db.prepare(
        `INSERT INTO provider_health(provider,last_ok,last_error,fail_count,success_count,avg_ms,status,blocked,updated_at)
         VALUES(?,?,?,?,?,?,?,?,?)
         ON CONFLICT(provider) DO UPDATE SET last_ok=excluded.last_ok,last_error=NULL,fail_count=0,success_count=excluded.success_count,avg_ms=excluded.avg_ms,status=excluded.status,blocked=0,updated_at=excluded.updated_at`,
      ).run(
        provider,
        now.toISOString(),
        null,
        0,
        successCount,
        avgMs,
        "ok",
        0,
        now.toISOString(),
      );
      db.prepare(
        "INSERT INTO provider_runs(provider,started_at,ms,ok,count) VALUES(?,?,?,?,?)",
      ).run(provider, now.toISOString(), ms, 1, count);
    },
    recordFailure(
      provider,
      {
        error = "unknown error",
        ms = 0,
        blocked = false,
        now = new Date(),
      } = {},
    ) {
      const existing = row(provider);
      const failCount = (existing?.fail_count || 0) + 1;
      const status = blocked
        ? "blocked"
        : failCount >= CIRCUIT_FAILURES
          ? "circuit_open"
          : "error";
      db.prepare(
        `INSERT INTO provider_health(provider,last_ok,last_error,fail_count,success_count,avg_ms,status,blocked,updated_at)
         VALUES(?,?,?,?,?,?,?,?,?)
         ON CONFLICT(provider) DO UPDATE SET last_error=excluded.last_error,fail_count=excluded.fail_count,status=excluded.status,blocked=excluded.blocked,updated_at=excluded.updated_at`,
      ).run(
        provider,
        existing?.last_ok || null,
        String(error).slice(0, 500),
        failCount,
        existing?.success_count || 0,
        existing?.avg_ms || 0,
        status,
        blocked ? 1 : 0,
        now.toISOString(),
      );
      db.prepare(
        "INSERT INTO provider_runs(provider,started_at,ms,ok,count,error) VALUES(?,?,?,?,?,?)",
      ).run(provider, now.toISOString(), ms, 0, 0, String(error).slice(0, 500));
      return { failCount, status };
    },
  };
}

/**
 * Build a registry with health, circuit breakers and default + owner opt-in
 * settings. Opt-in providers (Instahyre, Internshala, Wellfound) stay off
 * unless the owner enabled them AND consent was recorded.
 */
export async function createRegistry({
  dir = path.resolve("sources/providers"),
  healthPath = ":memory:",
  settings = {},
  now = () => new Date(),
  clientOptions = {},
  providers: injected = null,
} = {}) {
  const loaded = injected
    ? { providers: injected, errors: [] }
    : await loadProviders(dir);
  const health = createHealthStore(healthPath);
  const byId = new Map(
    loaded.providers.map((provider) => [provider.id, provider]),
  );
  const state = settings.providers || {};
  const consent = settings.providerConsent || {};

  function isEnabled(provider, { scheduled = false } = {}) {
    if (!provider) return false;
    const override = state[provider.id]?.enabled;
    if (provider.defaultEnabled)
      return override !== false && state[provider.id]?.disabled !== true;
    // Opt-in: never enabled by migration or scheduled runs without explicit consent.
    if (scheduled) return false;
    return override === true && consent[provider.id]?.accepted === true;
  }

  function circuitState(providerId) {
    const row = health.get(providerId);
    if (!row) return { allowed: true, state: "closed" };
    if (row.status === "blocked") {
      const last = new Date(row.updated_at).getTime();
      if (now().getTime() - last < CIRCUIT_COOLDOWN_MS)
        return { allowed: false, state: "blocked" };
      return { allowed: true, state: "half-open" };
    }
    if (row.status === "circuit_open" && row.fail_count >= CIRCUIT_FAILURES) {
      const last = new Date(row.updated_at).getTime();
      if (now().getTime() - last < CIRCUIT_COOLDOWN_MS)
        return { allowed: false, state: "open" };
      return { allowed: true, state: "half-open" };
    }
    return {
      allowed: true,
      state: row.status === "circuit_open" ? "half-open" : "closed",
    };
  }

  function makeContext(provider, overrides = {}) {
    return {
      http: createHttpClient({
        allowedHosts: allowedHostsFor(provider.id),
        maxBytes: 5 * 1024 * 1024,
        ...clientOptions,
        ...overrides,
      }),
      now: () => now(),
      provider,
    };
  }

  async function runProvider(providerId, entries = [null], overrides = {}) {
    const provider = byId.get(providerId);
    if (!provider) throw new Error(`Unknown provider: ${providerId}`);
    const circuit = circuitState(providerId);
    if (!circuit.allowed)
      return {
        provider: providerId,
        ok: false,
        circuit: circuit.state,
        error: `circuit ${circuit.state}`,
        jobs: [],
        count: 0,
      };
    const started = now().getTime();
    const jobs = [];
    const errors = [];
    const ctx = makeContext(provider, overrides);
    for (const entry of entries.length ? entries : [null]) {
      const normalized = entry || { provider: provider.id };
      try {
        const result = await provider.fetch(normalized, ctx);
        if (!Array.isArray(result))
          throw new Error("provider returned non-array");
        jobs.push(...result);
      } catch (error) {
        errors.push(error.message);
        if (errors.length >= 1 && entries.length === 1) break;
      }
    }
    const ms = now().getTime() - started;
    if (!jobs.length && errors.length) {
      const blocked = /cloudflare|challenge|403|429|Not authorized/i.test(
        errors.join(" "),
      );
      health.recordFailure(providerId, {
        error: errors[0],
        ms,
        blocked,
        now: now(),
      });
      return {
        provider: providerId,
        ok: false,
        error: errors[0],
        jobs: [],
        count: 0,
        ms,
        blocked,
      };
    }
    if (errors.length && !jobs.length) {
      health.recordFailure(providerId, { error: errors[0], ms, now: now() });
      return {
        provider: providerId,
        ok: false,
        error: errors[0],
        jobs: [],
        count: 0,
        ms,
      };
    }
    health.recordSuccess(providerId, { ms, count: jobs.length, now: now() });
    return {
      provider: providerId,
      ok: true,
      jobs,
      count: jobs.length,
      ms,
      errors,
    };
  }

  return {
    providers: loaded.providers,
    errors: loaded.errors,
    health,
    get(providerId) {
      return byId.get(providerId) || null;
    },
    isEnabled,
    enabledProviders({ scheduled = false } = {}) {
      return loaded.providers.filter((provider) =>
        isEnabled(provider, { scheduled }),
      );
    },
    detect(entry = {}) {
      for (const provider of loaded.providers) {
        if (typeof provider.detect !== "function") continue;
        try {
          const found = provider.detect(entry);
          if (found) return { provider: provider.id, ...found };
        } catch {
          // ignore detect errors
        }
      }
      return null;
    },
    circuitState,
    makeContext,
    runProvider,
    close() {
      health.close();
    },
  };
}

export function providerPublicInfo(provider, settings = {}, healthRow = null) {
  const optIn = !provider.defaultEnabled;
  const enabled =
    settings.providers?.[provider.id]?.enabled ?? provider.defaultEnabled;
  return {
    id: provider.id,
    label: provider.label,
    kind: provider.kind,
    risk: provider.risk,
    defaultEnabled: provider.defaultEnabled,
    optIn,
    enabled:
      optIn && settings.providerConsent?.[provider.id]?.accepted !== true
        ? false
        : enabled !== false,
    notice: optIn
      ? "Uses undocumented public endpoints; terms not verified; personal use; may break."
      : provider.notice || "",
    status: provider.status || "implemented",
    statusLabel:
      provider.status && provider.status !== "implemented"
        ? provider.status === "broken"
          ? "Broken (probe failed)"
          : provider.status === "blocked"
            ? "Blocked by provider"
            : provider.status === "config-required"
              ? "Needs configuration"
              : "Unverified opt-in"
        : provider.defaultEnabled
          ? "On by default"
          : "Off by default",
    health: healthRow
      ? {
          status: healthRow.status,
          lastOk: healthRow.last_ok,
          lastError: healthRow.last_error,
          failCount: healthRow.fail_count,
          avgMs: Math.round(healthRow.avg_ms || 0),
        }
      : { status: "unknown" },
  };
}
