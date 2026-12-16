import test from "node:test";
import assert from "node:assert/strict";
import {
  BATCH_DEFAULT_SIZE,
  checkBudget,
  createKeyPool,
  exportCostCsv,
  recordUsage,
  repairJson,
  resolveModelForTask,
  scoreBatch,
  taskModelMap,
} from "../llm/model-routing.mjs";

test("routing defaults send cheap tasks to local and writing tasks to the strong model", () => {
  const map = taskModelMap({ localModel: "qwen2.5:7b-instruct" });
  for (const task of ["classify", "parse", "score", "extract"]) {
    assert.equal(map[task].provider, "local");
    assert.equal(map[task].model, "qwen2.5:7b-instruct");
    assert.equal(map[task].localConcurrency, 1);
  }
  for (const task of ["tailoring", "cover_letter", "outreach", "prep_pack"]) {
    assert.equal(map[task].provider, "cloud");
    assert.equal(map[task].strong, true);
  }
  const override = resolveModelForTask("score", {
    taskModels: { score: { provider: "cloud", model: "free-cloud-fast" } },
  });
  assert.equal(override.provider, "cloud");
  assert.equal(override.model, "free-cloud-fast");
});

test("key pool rotates accounts and cools down failed keys", () => {
  const pool = createKeyPool({
    provider: "cloud",
    keys: [{ id: "a" }, { id: "b" }, { id: "c" }],
    cooldownMs: 30_000,
  });
  const now = new Date("2026-12-16T10:00:00Z");
  assert.equal(pool.next(now).id, "a");
  assert.equal(pool.next(now).id, "b");
  pool.markFailure("a", now);
  assert.equal(pool.next(now).id, "c");
  assert.equal(pool.next(now).id, "b");
  // all healthy except a; a is skipped until cooldown ends.
  const snapshot = pool.snapshot(new Date(now.getTime() + 1000));
  assert.equal(snapshot.find((item) => item.id === "a").available, false);
  const later = new Date(now.getTime() + 31_000);
  const picked = [
    pool.next(later).id,
    pool.next(later).id,
    pool.next(later).id,
  ];
  assert.ok(picked.includes("a"));
  pool.markSuccess("a");
  const failed = [pool.next(now).id, pool.next(now).id, pool.next(now).id];
  for (const id of new Set(failed)) pool.markFailure(id, now);
  assert.equal(pool.next(new Date(now.getTime() + 1000)), null);
});

test("cost counters track per-task and per-key totals, enforce budgets and export estimated CSV", () => {
  const data = { settings: { budget: { warnUsd: 1, blockUsd: 5 } } };
  recordUsage(data, {
    task: "score",
    provider: "cloud",
    model: "fast",
    keyId: "acct-1",
    promptTokens: 1000,
    completionTokens: 200,
    costUsd: 0.4,
  });
  recordUsage(data, {
    task: "score",
    provider: "cloud",
    model: "fast",
    keyId: "acct-2",
    promptTokens: 900,
    completionTokens: 100,
    costUsd: 0.3,
  });
  recordUsage(data, {
    task: "tailoring",
    provider: "cloud",
    model: "strong",
    keyId: "acct-1",
    promptTokens: 500,
    completionTokens: 400,
    costUsd: 1.0,
  });
  assert.equal(data.cost.byTask.score.requests, 2);
  assert.equal(data.cost.byTask.score.tokens, 2200);
  assert.equal(data.cost.byKey["acct-1"].requests, 2);
  assert.equal(data.cost.byKey["acct-1"].costUsd, 1.4);
  assert.equal(data.cost.totals.costUsd, 1.7);

  const ok = checkBudget(data, { estimatedUsd: 0.1 });
  assert.equal(ok.allowed, true);
  assert.equal(ok.warning, true); // above warnUsd 1
  const blocked = checkBudget(data, { estimatedUsd: 4 });
  assert.equal(blocked.allowed, false);
  assert.match(blocked.reason, /block budget/);

  const csv = exportCostCsv(data);
  assert.match(csv, /label,kind,name/);
  assert.match(csv, /"estimated","task","score"/);
  assert.match(csv, /"estimated","key","acct-1"/);
  assert.match(csv, /"estimated","total","all"/);
});

test("batch scoring uses 10-20 jobs per call, truncates descriptions, repairs one bad JSON reply and stays sequential for local", async () => {
  assert.equal(BATCH_DEFAULT_SIZE, 15);
  const jobs = Array.from({ length: 17 }, (_, index) => ({
    id: `j${index + 1}`,
    title: `Backend Engineer ${index + 1}`,
    company: "Acme",
    description: "x".repeat(3000),
  }));
  const calls = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const modelCall = async (request) => {
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((resolve) => setTimeout(resolve, 5));
    calls.push({
      count: request.jobs.length,
      temperature: request.temperature,
      format: request.responseFormat,
      maxDescription: Math.max(
        ...request.jobs.map((job) => job.description.length),
      ),
      repair: Boolean(request.repair),
    });
    inFlight -= 1;
    if (calls.length === 1 && !request.repair) return "not json at all";
    return JSON.stringify({
      results: request.jobs.map((job) => ({ id: job.id, score: 77 })),
    });
  };
  const data = {
    settings: {
      taskModels: { score: { provider: "local", model: "llama3.2:3b" } },
    },
  };
  const out = await scoreBatch({ jobs, data, modelCall });
  assert.equal(out.stats.batches, 2);
  assert.equal(calls[0].count, 15);
  assert.equal(calls[0].temperature, 0);
  assert.equal(calls[0].format, "json");
  assert.equal(calls[0].maxDescription, 1500);
  // First batch failed JSON -> one repair retry; then second batch.
  assert.equal(calls[1].repair, true);
  assert.equal(calls[2].count, 2);
  assert.equal(calls.filter((call) => call.repair).length, 1);
  assert.equal(out.stats.repairs, 1);
  assert.equal(out.stats.calls, 3);
  assert.equal(maxInFlight, 1);
  assert.equal(out.results.filter((item) => item.score === 77).length, 17);
  assert.equal(data.cost.byTask.score.requests >= 2, true);
  assert.equal(data.cost.totals.costUsd, 0); // local models cost zero

  // Budget block stops calls.
  const blockedData = {
    settings: { budget: { warnUsd: 1, blockUsd: 0.5 } },
    cost: { totals: { costUsd: 1 } },
  };
  let called = 0;
  const blocked = await scoreBatch({
    jobs: jobs.slice(0, 2),
    data: blockedData,
    modelCall: async () => {
      called += 1;
      return "{}";
    },
  });
  assert.equal(called, 0);
  assert.equal(blocked.results[0].error, "budget_blocked");
  assert.equal(repairJson('```json\n{"a":1}\n```').a, 1);
});
