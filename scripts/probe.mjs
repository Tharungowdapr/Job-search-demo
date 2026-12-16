#!/usr/bin/env node
// Adapted from career-ops (https://github.com/career-ops-hq/career-ops, MIT, Copyright (c) Santiago Fernandez de Valderrama) and ai-job-search (https://github.com/ai-job-search-dev/ai-job-search, MIT, Copyright (c) Mads Lorentzen and contributors). See NOTICE.md and docs/ATTRIBUTION.md.
// Probe providers against live public endpoints and save trimmed fixtures.
// Usage: npm run probe -- <provider>   |   npm run probe:all
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { createRegistry } from "../sources/registry.mjs";
import { PROBE_TARGETS } from "../sources/probe-targets.mjs";

const FIXTURE_DIR = path.resolve("tests/fixtures/providers");

export async function probeProvider(
  providerId,
  {
    registry,
    targets = PROBE_TARGETS,
    writeFixtures = true,
    now = () => new Date(),
    clientOptions = {},
  } = {},
) {
  const provider = registry.get(providerId);
  if (!provider)
    return {
      provider: providerId,
      status: "BROKEN",
      http: "-",
      count: 0,
      note: "provider not found",
    };
  const entry = targets[providerId] || { provider: providerId };
  const started = Date.now();
  const result = await registry.runProvider(providerId, [entry], clientOptions);
  const ms = Date.now() - started;
  if (!result.ok) {
    return {
      provider: providerId,
      status: result.blocked ? "BLOCKED" : "BROKEN",
      http: result.blocked ? "blocked" : "error",
      count: 0,
      note: result.error || "failed",
      ms,
    };
  }
  if (!result.count) {
    return {
      provider: providerId,
      status: provider.fetch ? "EMPTY" : "BROKEN",
      http: "200",
      count: 0,
      note: result.errors?.[0] || "0 jobs",
      ms,
    };
  }
  if (writeFixtures) {
    await fsp.mkdir(FIXTURE_DIR, { recursive: true });
    const trimmed = {
      provider: providerId,
      recordedAt: now().toISOString(),
      fixtureNote:
        "Trimmed live public response for offline tests. Do not add personal data.",
      jobs: result.jobs.slice(0, 3).map((job) => ({
        externalId: job.externalId,
        title: job.title,
        company: job.company,
        location: job.location,
        remote: job.remote,
        url: job.url,
        applyUrl: job.applyUrl,
        postedAt: job.postedAt || null,
        salaryText: job.salaryText || "",
        employmentType: job.employmentType || "",
        description: String(job.description || "").slice(0, 500),
      })),
    };
    await fsp.writeFile(
      path.join(FIXTURE_DIR, `${providerId}.json`),
      JSON.stringify(trimmed, null, 2),
    );
  }
  return {
    provider: providerId,
    status: "OK",
    http: "200",
    count: result.count,
    note: result.errors?.length ? `${result.errors[0]} (partial)` : "",
    ms,
  };
}

export async function probeAll({
  only = null,
  registry: injected = null,
  writeFixtures = true,
  healthPath = ":memory:",
} = {}) {
  const registry =
    injected ||
    (await createRegistry({
      healthPath,
      settings: { providers: {}, providerConsent: {} },
    }));
  const ids = only ? [only] : Object.keys(PROBE_TARGETS);
  const rows = [];
  for (const id of ids)
    rows.push(await probeProvider(id, { registry, writeFixtures }));
  const ok = rows.filter((row) => row.status === "OK").length;
  return {
    rows,
    ok,
    total: rows.length,
    broken: rows.filter((row) => row.status !== "OK"),
  };
}

export function formatProbeTable(rows) {
  const lines = [
    "provider | status | http | count | ms | note",
    "---|---|---|---|---|---",
  ];
  for (const row of rows)
    lines.push(
      `${row.provider} | ${row.status} | ${row.http} | ${row.count} | ${row.ms ?? "-"} | ${row.note || ""}`,
    );
  return lines.join("\n");
}

const isCli =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(
      new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"),
    );
if (isCli) {
  const args = process.argv.slice(2);
  const all = args.includes("--all") || process.argv[1].includes("probe-all");
  const target = args.find((arg) => !arg.startsWith("--"));
  const ids = all ? null : [target || "greenhouse"];
  const only = ids && ids.length === 1 ? ids[0] : null;
  if (!only && !all) {
    console.error("Usage: npm run probe -- <provider> | npm run probe:all");
    process.exit(2);
  }
  const healthPath = path.resolve("data/provider-health.db");
  const result = await probeAll({
    only,
    healthPath,
    writeFixtures: !args.includes("--no-fixture"),
  });
  console.log(formatProbeTable(result.rows));
  console.log(`\n${result.ok}/${result.total} providers OK.`);
  process.exitCode = result.ok > 0 ? 0 : 2;
}
