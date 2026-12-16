#!/usr/bin/env node
// Verifies attribution headers on ported files and required NOTICE/ATTRIBUTION docs.
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(".");
const requiredDocs = [
  "NOTICE.md",
  "docs/ATTRIBUTION.md",
  "docs/SOURCES.md",
  "docs/PROVIDERS.md",
  "docs/SECURITY.md",
];
const portedGlobs = [
  "security",
  "sources/providers",
  "sources/registry.mjs",
  "sources/scanner.mjs",
  "sources/liveness.mjs",
  "sources/upkeep.mjs",
  "sources/triage.mjs",
  "sources/evaluator.mjs",
  "scripts/probe.mjs",
  "scripts/scan.mjs",
  "core/application-quality.mjs",
  "core/tracking.mjs",
];
const marker = /career-ops|ai-job-search|Northstar original/i;
const errors = [];

for (const doc of requiredDocs) {
  if (!fs.existsSync(path.join(root, doc)))
    errors.push(`missing required doc: ${doc}`);
}
for (const doc of ["NOTICE.md", "docs/ATTRIBUTION.md"]) {
  const file = path.join(root, doc);
  if (!fs.existsSync(file)) continue;
  const text = fs.readFileSync(file, "utf8");
  if (!/career-ops/i.test(text) || !/ai-job-search/i.test(text))
    errors.push(`${doc} must mention both career-ops and ai-job-search`);
  if (!/MIT/i.test(text)) errors.push(`${doc} must mention the MIT license`);
}

const files = [];
for (const entry of portedGlobs) {
  const full = path.join(root, entry);
  if (!fs.existsSync(full)) {
    errors.push(`missing ported path: ${entry}`);
    continue;
  }
  const stat = fs.statSync(full);
  if (stat.isDirectory()) {
    for (const name of fs.readdirSync(full)) {
      if (name.endsWith(".mjs") && !name.startsWith("_"))
        files.push(path.join(full, name));
    }
  } else files.push(full);
}
for (const file of files) {
  const head = fs.readFileSync(file, "utf8").slice(0, 600);
  if (!marker.test(head))
    errors.push(`missing attribution header: ${path.relative(root, file)}`);
}

if (errors.length) {
  console.error(`License check failed (${errors.length}):`);
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}
console.log(
  `License check passed: ${files.length} ported files have attribution headers; NOTICE.md and docs/ATTRIBUTION.md present.`,
);
