import test from "node:test";
import assert from "node:assert/strict";
import {
  createSemanticIndex,
  semanticScore,
  contentHash,
} from "../core/semantic.mjs";
import { companySignals } from "../core/signals.mjs";

test("semantic score ranks a matching job above an unrelated job", () => {
  const profile = {
    skills: ["python", "pytorch", "machine learning", "sql"],
    projects: [{ name: "VisionNet", description: "Built a pytorch image classifier with Python." }],
  };
  const ml = { title: "Machine Learning Engineer", description: "Python, pytorch and machine learning models." };
  const chef = { title: "Chef", description: "Prepare food in a busy kitchen." };
  const good = semanticScore(ml, profile);
  const bad = semanticScore(chef, profile);
  assert.ok(good > bad, `${good} should be > ${bad}`);
  assert.ok(good >= 0 && good <= 100);
});

test("semantic cache returns the same vector and counts hits", () => {
  const index = createSemanticIndex();
  const text = "python pytorch machine learning";
  const first = index.vectorize(text);
  const second = index.vectorize(text);
  assert.equal(first, second);
  const stats = index.stats();
  assert.equal(stats.hits, 1);
  assert.equal(stats.misses, 1);
  assert.equal(contentHash(text), contentHash(text));
});

test("semantic corpus idf changes weights and reset clears cache", () => {
  const index = createSemanticIndex();
  index.setCorpus(["python sql", "python machine learning", "chef kitchen"]);
  assert.ok(index.idf.get("python") < index.idf.get("chef"));
  index.reset();
  assert.equal(index.stats().size, 0);
});

test("company signals counts recent roles and builds plain reasons", () => {
  const now = new Date("2026-12-18T00:00:00Z");
  const jobs = [
    { company: "Acme", title: "ML Engineer", firstSeenAt: "2026-12-10T00:00:00Z", score: 80, status: "new" },
    { company: "Acme", title: "Data Scientist", firstSeenAt: "2026-12-12T00:00:00Z", score: 65, status: "new" },
    { company: "Old Co", title: "Backend Engineer", firstSeenAt: "2026-09-01T00:00:00Z", score: 50, status: "new" },
    { company: "Skipped Co", title: "ML Engineer", firstSeenAt: "2026-12-15T00:00:00Z", status: "skipped" },
  ];
  const signals = companySignals(jobs, { now, days: 30, limit: 5 });
  assert.equal(signals[0].company, "Acme");
  assert.equal(signals[0].recentRoles, 2);
  assert.ok(signals[0].reasons.some((r) => r.includes("last 30 days")));
  assert.ok(!signals.some((s) => s.company === "Skipped Co"));
  assert.ok(signals.some((s) => s.company === "Old Co"));
});
