import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return entry.name.endsWith(".js") ? [full] : [];
  });
}

test("web HTML lines escape risky job/profile values", () => {
  const root = path.resolve("web");
  const bad = [];
  const risky =
    /\$\{[^}]*\b(job|data|profile|existing|preset|task|error)\.(title|company|location|description|name|email|fullName|lastError|message)\b[^}]*\}/;
  for (const file of walk(root)) {
    const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
    lines.forEach((line, index) => {
      if (!line.includes("<")) return;
      if (line.includes("escapeHtml(")) return;
      if (line.includes("errorState(")) return;
      const match = line.match(risky);
      if (match)
        bad.push(`${path.relative(root, file)}:${index + 1}: ${match[0]}`);
    });
  }
  assert.deepEqual(bad, []);
});
