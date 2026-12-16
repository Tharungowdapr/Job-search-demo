#!/usr/bin/env node
// Resolve catalog slugs, mark dead entries and write a report.
// Usage: npm run catalog:verify [-- --limit 50]
import fs from "node:fs/promises";
import path from "node:path";
import { createRegistry } from "../sources/registry.mjs";

export async function verifyCatalog({
  catalog,
  registry,
  limit = null,
  concurrency = 4,
  now = new Date(),
} = {}) {
  const entries = (catalog.companies || []).slice(0, limit || undefined);
  const results = [];
  let cursor = 0;
  async function worker() {
    while (cursor < entries.length) {
      const index = cursor;
      cursor += 1;
      const entry = entries[index];
      const provider = registry.get(entry.provider);
      if (!provider) {
        results[index] = { ...entry, status: "unknown-provider" };
        continue;
      }
      const run = await registry.runProvider(entry.provider, [entry]);
      results[index] = {
        ...entry,
        status: run.ok ? (run.count > 0 ? "live" : "empty") : "dead",
        jobCount: run.count || 0,
        error: run.ok ? null : run.error,
      };
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrency, entries.length || 1) }, () =>
      worker(),
    ),
  );
  const live = results.filter((item) => item.status === "live").length;
  const dead = results.filter((item) => item.status === "dead").length;
  const empty = results.filter((item) => item.status === "empty").length;
  const report = {
    generatedAt: now.toISOString(),
    total: results.length,
    live,
    dead,
    empty,
    results,
  };
  return report;
}

const isCli =
  process.argv[1] &&
  path
    .resolve(process.argv[1])
    .replace(/\\/g, "/")
    .endsWith("scripts/catalog-verify.mjs");
if (isCli) {
  const args = process.argv.slice(2);
  const limitIndex = args.indexOf("--limit");
  const limit = limitIndex >= 0 ? Number(args[limitIndex + 1]) : null;
  const catalogPath = path.resolve("seed/companies.json");
  const catalog = JSON.parse(await fs.readFile(catalogPath, "utf8"));
  const registry = await createRegistry({
    healthPath: path.resolve("data/provider-health.db"),
  });
  try {
    const report = await verifyCatalog({ catalog, registry, limit });
    const liveKeys = new Set(
      report.results
        .filter((r) => r.status === "live")
        .map((r) => `${r.provider}:${r.board || r.slug}`),
    );
    for (const company of catalog.companies || []) {
      const key = `${company.provider}:${company.board || company.slug}`;
      if (liveKeys.has(key)) company.verified = true;
      else if (
        report.results.some(
          (r) =>
            `${r.provider}:${r.board || r.slug}` === key && r.status === "dead",
        )
      ) {
        company.verified = false;
        company.dead = true;
      }
    }
    await fs.writeFile(catalogPath, JSON.stringify(catalog, null, 2) + "\n");
    await fs.mkdir(path.resolve("data"), { recursive: true });
    await fs.writeFile(
      path.resolve("data/catalog-verify-report.json"),
      JSON.stringify(report, null, 2),
    );
    console.log(
      `Catalog verify: ${report.live} live, ${report.empty} empty, ${report.dead} dead of ${report.total}. Report: data/catalog-verify-report.json`,
    );
  } finally {
    registry.close();
  }
}
