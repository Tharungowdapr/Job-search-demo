#!/usr/bin/env node
// Adapted from career-ops (https://github.com/career-ops-hq/career-ops, MIT, Copyright (c) Santiago Fernandez de Valderrama) and ai-job-search (https://github.com/ai-job-search-dev/ai-job-search, MIT, Copyright (c) Mads Lorentzen and contributors). See NOTICE.md and docs/ATTRIBUTION.md.
// Scan enabled job providers. Zero LLM tokens. Exit code 2 only if every provider failed.
// Usage: npm run scan [-- --since 7 --company X --dry-run --verify]
import fs from "node:fs/promises";
import path from "node:path";
import { createRegistry } from "../sources/registry.mjs";
import { runScan } from "../sources/scanner.mjs";
import { updateBoardHealth } from "../sources/upkeep.mjs";
import { mergeFeedEntries } from "../sources/feed-entries.mjs";
import { runPostScan } from "../core/review.mjs";

export async function loadCatalogEntries() {
  try {
    const catalog = JSON.parse(
      await fs.readFile(path.resolve("seed/companies.json"), "utf8"),
    );
    const byProvider = {};
    for (const company of catalog.companies || []) {
      const provider = company.provider;
      if (!provider) continue;
      byProvider[provider] = byProvider[provider] || [];
      byProvider[provider].push({
        provider,
        company: company.company,
        board: company.board || company.slug,
        slug: company.board || company.slug,
        careersUrl: company.careersUrl || company.url,
      });
    }
    return mergeFeedEntries(byProvider);
  } catch {
    return {};
  }
}

export async function scanCli(argv = process.argv.slice(2)) {
  const args = Object.fromEntries(
    argv.map((arg, index) => {
      if (!arg.startsWith("--")) return [arg, true];
      const [key, value] = arg.replace(/^--/, "").split("=");
      if (value !== undefined) return [key, value];
      const next = argv[index + 1];
      return [key, next && !next.startsWith("--") ? next : true];
    }),
  );
  const dataDir = path.resolve("data");
  await fs.mkdir(dataDir, { recursive: true });
  const workspacePath = path.join(dataDir, "workspace.json");
  let data = { jobs: [], scanRuns: [], settings: {} };
  try {
    data = JSON.parse(await fs.readFile(workspacePath, "utf8"));
  } catch {
    // Start from empty workspace when JSON storage is not present.
  }
  const registry = await createRegistry({
    healthPath: path.join(dataDir, "provider-health.db"),
    settings: data.settings || {},
  });
  const entriesByProvider = await loadCatalogEntries();
  // Feed providers run once with a provider-level entry.
  for (const provider of registry.providers) {
    if (!entriesByProvider[provider.id]?.length)
      entriesByProvider[provider.id] = [{ provider: provider.id }];
  }
  // Optional --limit N samples the first N catalog entries across providers.
  if (args.limit) {
    const limit = Math.max(1, Number(args.limit) || 0);
    const sampled = {};
    let taken = 0;
    const providerIds = Object.keys(entriesByProvider);
    let index = 0;
    while (taken < limit) {
      let progressed = false;
      for (const id of providerIds) {
        const list = entriesByProvider[id] || [];
        if (index < list.length && taken < limit) {
          sampled[id] = sampled[id] || [];
          sampled[id].push(list[index]);
          taken += 1;
          progressed = true;
        }
      }
      if (!progressed) break;
      index += 1;
    }
    for (const id of providerIds) entriesByProvider[id] = sampled[id] || [];
  }
  let checkpoint = data.scanCheckpoint || null;
  if (args.resume && !checkpoint)
    console.error("No scan checkpoint found; starting fresh.");
  if (!args.resume) checkpoint = null;
  try {
    const result = await runScan({
      registry,
      data,
      profile: data.structuredProfile || data.profile || null,
      entriesByProvider,
      now: new Date(),
      sinceDays: args.since ? Number(args.since) : null,
      company: typeof args.company === "string" ? args.company : null,
      dryRun: Boolean(args["dry-run"]),
      verify: Boolean(args.verify),
      checkpoint,
      onCheckpoint: async (state) => {
        if (!args["dry-run"]) {
          await fs.writeFile(
            path.join(dataDir, "scan-checkpoint.json"),
            JSON.stringify(state, null, 2),
          );
        }
      },
    });
    if (!args["dry-run"]) {
      updateBoardHealth({
        data,
        perProvider: result.summary.perProvider,
        now: new Date(),
      });
      const post = runPostScan(data, { now: new Date() });
      console.log(
        `Scored ${post.scored}/${post.reviewed} jobs and built a shortlist of ${post.digestItems}.`,
      );
      await fs.writeFile(workspacePath, JSON.stringify(data, null, 2));
      await fs.writeFile(
        path.join(dataDir, "scan-runs.json"),
        JSON.stringify(data.scanRuns || [], null, 2),
      );
    }
    console.log(
      `Checked ${result.summary.checkedBoards} boards, ${result.summary.newJobs} new, ${result.summary.failed} failed, ${result.summary.blockedByGuard} blocked by posting guard. Zero LLM tokens.`,
    );
    for (const row of result.summary.perProvider) {
      console.log(
        `  ${row.provider}: ${row.ok === false ? `FAILED (${row.error})` : `${row.kept ?? row.count ?? 0} kept`}`,
      );
    }
    if (result.summary.interrupted)
      console.log("Scan paused at time budget; run with --resume to continue.");
    process.exitCode = result.exitCode;
  } finally {
    registry.close();
  }
}

const isCli =
  process.argv[1] &&
  path
    .resolve(process.argv[1])
    .replace(/\\/g, "/")
    .endsWith("scripts/scan.mjs");
if (isCli) await scanCli();
