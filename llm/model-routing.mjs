export const TASK_ROUTES = Object.freeze({
  classify: {
    provider: "local",
    model: "llama3.2:3b",
    fallbacks: ["free-cloud-fast"],
  },
  parse: {
    provider: "local",
    model: "llama3.2:3b",
    fallbacks: ["free-cloud-fast"],
  },
  score: {
    provider: "local",
    model: "llama3.2:3b",
    fallbacks: ["free-cloud-fast"],
  },
  extract: {
    provider: "local",
    model: "llama3.2:3b",
    fallbacks: ["free-cloud-fast"],
  },
  tailoring: {
    provider: "cloud",
    model: "strong",
    strong: true,
    fallbacks: ["free-cloud-strong"],
  },
  cover_letter: {
    provider: "cloud",
    model: "strong",
    strong: true,
    fallbacks: ["free-cloud-strong"],
  },
  outreach: {
    provider: "cloud",
    model: "strong",
    strong: true,
    fallbacks: ["free-cloud-strong"],
  },
  prep_pack: {
    provider: "cloud",
    model: "strong",
    strong: true,
    fallbacks: ["free-cloud-strong"],
  },
});

export const BATCH_DEFAULT_SIZE = 15;
export const BATCH_MAX_DESCRIPTION_CHARS = 1500;
export const DEFAULT_BUDGET = Object.freeze({ warnUsd: 5, blockUsd: 20 });

/**
 * Resolve the model route per task. Settings.taskModels overrides defaults,
 * e.g. { score: { provider: "local", model: "qwen2.5:7b-instruct" } }.
 */
export function resolveModelForTask(task, settings = {}) {
  const defaults = TASK_ROUTES[task] || TASK_ROUTES.score;
  const override = settings.taskModels?.[task];
  const route = {
    task,
    provider: override?.provider || defaults.provider,
    model: override?.model || defaults.model,
    strong: Boolean(override?.strong ?? defaults.strong),
    fallbacks: override?.fallbacks || defaults.fallbacks || [],
    localConcurrency: 1,
  };
  if (
    !settings.taskModels?.[task] &&
    settings.localModel &&
    defaults.provider === "local"
  )
    route.model = settings.localModel;
  return route;
}

export function taskModelMap(settings = {}) {
  return Object.fromEntries(
    Object.keys(TASK_ROUTES).map((task) => [
      task,
      resolveModelForTask(task, settings),
    ]),
  );
}

/**
 * Key pool for multiple accounts of one provider with cooldowns.
 * Keys are identified by index; raw key values stay in the vault.
 */
export function createKeyPool({
  provider = "cloud",
  keys = [],
  cooldownMs = 60_000,
} = {}) {
  const state = keys.map((key, index) => ({
    id: key.id || `${provider}-key-${index + 1}`,
    cooldownUntil: 0,
    failures: 0,
    requests: 0,
  }));
  let cursor = 0;
  const nowMs = (now) =>
    now instanceof Date ? now.getTime() : Number(now ?? Date.now());
  return {
    size: state.length,
    snapshot(now = new Date()) {
      return state.map((item) => ({
        ...item,
        available: item.cooldownUntil <= nowMs(now),
      }));
    },
    next(now = new Date()) {
      const stamp = nowMs(now);
      if (!state.length) return null;
      for (let step = 0; step < state.length; step += 1) {
        const item = state[(cursor + step) % state.length];
        if (item.cooldownUntil <= stamp) {
          cursor = (cursor + step + 1) % state.length;
          item.requests += 1;
          return { ...item, available: true };
        }
      }
      return null; // all keys in cooldown
    },
    markFailure(id, now = new Date()) {
      const item = state.find((entry) => entry.id === id);
      if (!item) return null;
      item.failures += 1;
      item.cooldownUntil = nowMs(now) + cooldownMs;
      // Exponentially back off repeated failures, capped at 10 minutes.
      const extra = Math.min(10 * 60_000, cooldownMs * (item.failures - 1) * 2);
      item.cooldownUntil += extra;
      return { ...item, available: false };
    },
    markSuccess(id) {
      const item = state.find((entry) => entry.id === id);
      if (!item) return null;
      item.failures = 0;
      item.cooldownUntil = 0;
      return item;
    },
  };
}

export function estimateTokens(text = "") {
  const words = String(text || "")
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.max(1, Math.round(words * 1.3));
}

function usageStore(data) {
  if (!data.cost)
    data.cost = {
      byKey: {},
      byTask: {},
      totals: { requests: 0, promptTokens: 0, completionTokens: 0, costUsd: 0 },
    };
  if (!data.cost.byKey) data.cost.byKey = {};
  if (!data.cost.byTask) data.cost.byTask = {};
  if (!data.cost.totals)
    data.cost.totals = {
      requests: 0,
      promptTokens: 0,
      completionTokens: 0,
      costUsd: 0,
    };
  return data.cost;
}

export function recordUsage(
  data,
  {
    task = "score",
    model = "",
    provider = "local",
    keyId = "local",
    promptTokens = 0,
    completionTokens = 0,
    costUsd = 0,
  } = {},
) {
  const cost = usageStore(data);
  const totalTokens = Number(promptTokens) + Number(completionTokens);
  const entry = {
    requests: 1,
    promptTokens: Number(promptTokens),
    completionTokens: Number(completionTokens),
    tokens: totalTokens,
    costUsd: Number(costUsd) || 0,
    model,
    provider,
  };
  for (const bucket of [cost.byTask[task], cost.byKey[keyId]]) {
    if (!bucket) continue;
  }
  const add = (target) => {
    target.requests = (target.requests || 0) + 1;
    target.promptTokens = (target.promptTokens || 0) + entry.promptTokens;
    target.completionTokens =
      (target.completionTokens || 0) + entry.completionTokens;
    target.tokens = (target.tokens || 0) + entry.tokens;
    target.costUsd =
      Math.round(((target.costUsd || 0) + entry.costUsd) * 1e6) / 1e6;
  };
  cost.byTask[task] = cost.byTask[task] || {
    task,
    ...entry,
    requests: 0,
    promptTokens: 0,
    completionTokens: 0,
    tokens: 0,
    costUsd: 0,
  };
  add(cost.byTask[task]);
  cost.byTask[task].model = model;
  cost.byTask[task].provider = provider;
  cost.byKey[keyId] = cost.byKey[keyId] || {
    keyId,
    provider,
    ...entry,
    requests: 0,
    promptTokens: 0,
    completionTokens: 0,
    tokens: 0,
    costUsd: 0,
  };
  add(cost.byKey[keyId]);
  cost.totals.requests += 1;
  cost.totals.promptTokens += entry.promptTokens;
  cost.totals.completionTokens += entry.completionTokens;
  cost.totals.costUsd =
    Math.round((cost.totals.costUsd + entry.costUsd) * 1e6) / 1e6;
  return {
    task: cost.byTask[task],
    key: cost.byKey[keyId],
    totals: cost.totals,
  };
}

/** Budget check: warn threshold and hard block threshold (USD). */
export function checkBudget(
  data = {},
  { estimatedUsd = 0, settings = data.settings || {} } = {},
) {
  const budget = { ...DEFAULT_BUDGET, ...(settings.budget || {}) };
  const spent = Number(data.cost?.totals?.costUsd || 0);
  const projected = spent + Number(estimatedUsd || 0);
  if (budget.blockUsd > 0 && projected > budget.blockUsd)
    return {
      allowed: false,
      warning: true,
      spentUsd: spent,
      projectedUsd: projected,
      budget,
      reason: `Estimated spend $${projected.toFixed(2)} would exceed the block budget $${budget.blockUsd}.`,
    };
  if (budget.warnUsd > 0 && projected >= budget.warnUsd)
    return {
      allowed: true,
      warning: true,
      spentUsd: spent,
      projectedUsd: projected,
      budget,
      reason: `Estimated spend $${projected.toFixed(2)} is near or above the warning budget $${budget.warnUsd}.`,
    };
  return {
    allowed: true,
    warning: false,
    spentUsd: spent,
    projectedUsd: projected,
    budget,
  };
}

export function exportCostCsv(data = {}) {
  const lines = [
    "label,kind,name,provider,model,requests,prompt_tokens,completion_tokens,tokens,estimated_cost_usd",
  ];
  const csvCell = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;
  const cost = data.cost || {};
  for (const [task, entry] of Object.entries(cost.byTask || {})) {
    lines.push(
      [
        "estimated",
        "task",
        task,
        entry.provider || "",
        entry.model || "",
        entry.requests || 0,
        entry.promptTokens || 0,
        entry.completionTokens || 0,
        entry.tokens || 0,
        entry.costUsd || 0,
      ]
        .map(csvCell)
        .join(","),
    );
  }
  for (const [keyId, entry] of Object.entries(cost.byKey || {})) {
    lines.push(
      [
        "estimated",
        "key",
        keyId,
        entry.provider || "",
        entry.model || "",
        entry.requests || 0,
        entry.promptTokens || 0,
        entry.completionTokens || 0,
        entry.tokens || 0,
        entry.costUsd || 0,
      ]
        .map(csvCell)
        .join(","),
    );
  }
  const totals = cost.totals || {
    requests: 0,
    promptTokens: 0,
    completionTokens: 0,
    tokens: 0,
    costUsd: 0,
  };
  lines.push(
    [
      "estimated",
      "total",
      "all",
      "",
      "",
      totals.requests || 0,
      totals.promptTokens || 0,
      totals.completionTokens || 0,
      totals.tokens ||
        (totals.promptTokens || 0) + (totals.completionTokens || 0),
      totals.costUsd || 0,
    ]
      .map(csvCell)
      .join(","),
  );
  return lines.join("\n");
}

export function repairJson(text = "") {
  const raw = String(text || "").trim();
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : raw).trim();
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const startArray = candidate.indexOf("[");
    const first =
      start < 0
        ? startArray
        : startArray < 0
          ? start
          : Math.min(start, startArray);
    const last = Math.max(
      candidate.lastIndexOf("}"),
      candidate.lastIndexOf("]"),
    );
    if (first >= 0 && last > first) {
      try {
        return JSON.parse(candidate.slice(first, last + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function chunk(items, size) {
  const groups = [];
  for (let index = 0; index < items.length; index += size)
    groups.push(items.slice(index, index + size));
  return groups;
}

/**
 * Batch scoring: 10-20 jobs per call, truncated descriptions, temperature 0,
 * strict JSON with one repair retry, concurrency 1 for local models.
 */
export async function scoreBatch({
  jobs = [],
  task = "score",
  settings = {},
  data = null,
  modelCall,
  batchSize = settings.batchSize || BATCH_DEFAULT_SIZE,
  maxDescriptionChars = BATCH_MAX_DESCRIPTION_CHARS,
  now = new Date(),
} = {}) {
  if (typeof modelCall !== "function")
    throw new Error("scoreBatch needs a modelCall function.");
  const size = Math.min(
    20,
    Math.max(1, Number(batchSize) || BATCH_DEFAULT_SIZE),
  );
  const route = resolveModelForTask(task, settings);
  const batches = chunk(jobs, size);
  const results = [];
  const stats = {
    batches: batches.length,
    calls: 0,
    repairs: 0,
    batchesOf: size,
    provider: route.provider,
    model: route.model,
  };
  const runOne = async (batch) => {
    const payload = batch.map((job) => ({
      id: job.id,
      title: String(job.title || "").slice(0, 160),
      company: String(job.company || "").slice(0, 120),
      description: String(job.description || "").slice(0, maxDescriptionChars),
    }));
    const request = {
      task,
      temperature: 0,
      responseFormat: "json",
      model: route.model,
      provider: route.provider,
      prompt: `Score each job from 0 to 100 against the confirmed profile. Return strict JSON: {"results":[{"id":"...","score":0}]}. Do not invent profile facts. Jobs: ${JSON.stringify(payload)}`,
      jobs: payload,
    };
    if (data) {
      const budget = checkBudget(data, {
        settings: { ...(data.settings || {}), ...settings },
      });
      if (!budget.allowed) {
        results.push({
          error: "budget_blocked",
          reason: budget.reason,
          jobs: batch.map((job) => job.id),
        });
        return;
      }
    }
    stats.calls += 1;
    const started = Date.now();
    let text = "";
    try {
      text = await modelCall(request);
    } catch (error) {
      results.push({ error: error.message, jobs: batch.map((job) => job.id) });
      return;
    }
    let parsed = repairJson(text);
    if (!parsed) {
      stats.repairs += 1;
      stats.calls += 1;
      try {
        text = await modelCall({
          ...request,
          repair: true,
          prompt: `${request.prompt}\nYour previous reply was not valid JSON. Reply again with ONLY the JSON object.`,
        });
      } catch (error) {
        results.push({
          error: error.message,
          jobs: batch.map((job) => job.id),
        });
        return;
      }
      parsed = repairJson(text);
    }
    const list = Array.isArray(parsed?.results)
      ? parsed.results
      : Array.isArray(parsed)
        ? parsed
        : null;
    if (!list) {
      results.push({
        error: "invalid_json_after_repair",
        jobs: batch.map((job) => job.id),
      });
      return;
    }
    for (const item of list) {
      const score = Math.max(0, Math.min(100, Math.round(Number(item.score))));
      if (!item.id || !Number.isFinite(score)) continue;
      results.push({
        id: item.id,
        score,
        reason: item.reason ? String(item.reason) : "",
      });
      if (data)
        recordUsage(data, {
          task,
          model: route.model,
          provider: route.provider,
          keyId: route.provider === "local" ? "local" : route.model,
          promptTokens: estimateTokens(request.prompt),
          completionTokens: estimateTokens(JSON.stringify(item)),
          costUsd:
            route.provider === "local"
              ? 0
              : Number(item._costUsd?.[item.id] ?? 0),
        });
    }
    void started;
  };
  if (route.provider === "local" || route.localConcurrency === 1) {
    for (const batch of batches) await runOne(batch); // concurrency 1 for local models
  } else {
    await Promise.all(batches.map((batch) => runOne(batch)));
  }
  return {
    results,
    stats,
    route,
    generatedAt: now.toISOString(),
    estimated: route.provider !== "local",
  };
}
