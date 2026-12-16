import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { normalizeOllamaBaseUrl } from "./models.mjs";

const CANDIDATES = [
  { maxGb: 8, model: "qwen2.5:1.5b" },
  { maxGb: 16, model: "llama3.2:3b" },
  { maxGb: 32, model: "qwen2.5:7b" },
  { maxGb: Infinity, model: "llama3.1:8b" },
];

export async function detectOllama({
  fetchImpl = fetch,
  baseUrl = "http://127.0.0.1:11434",
} = {}) {
  const origin = normalizeOllamaBaseUrl(baseUrl);
  try {
    const response = await fetchImpl(`${origin}/api/tags`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    const models = (payload.models || []).map((m) => m.name).filter(Boolean);
    return { available: true, baseUrl: origin, models };
  } catch (error) {
    return {
      available: false,
      baseUrl: origin,
      models: [],
      error: error.message || "Ollama is not running.",
    };
  }
}

export function recommendModel(models = [], totalMemBytes = os.totalmem()) {
  const gb = totalMemBytes / 1024 ** 3;
  const pick = CANDIDATES.find((item) => gb <= item.maxGb) || CANDIDATES.at(-1);
  const installed = models.includes(pick.model) ? pick.model : null;
  const smallInstalled = models.find((name) => /:(\d|1\.5|2)b/i.test(name));
  return {
    recommended: installed || smallInstalled || pick.model,
    installed: Boolean(installed || smallInstalled),
    needsPull: !(installed || smallInstalled),
    ramGb: Math.round(gb * 10) / 10,
  };
}

export async function pullOllamaModel({
  model,
  baseUrl = "http://127.0.0.1:11434",
  fetchImpl = fetch,
  consent = false,
  onProgress = () => {},
} = {}) {
  if (!consent)
    throw new Error("Owner consent is required before pulling a local model.");
  if (!/^[a-z0-9][a-z0-9._:/-]{1,80}$/i.test(String(model || "")))
    throw new Error("Choose a valid Ollama model name.");
  const origin = normalizeOllamaBaseUrl(baseUrl);
  const response = await fetchImpl(`${origin}/api/pull`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: model, stream: false }),
    signal: AbortSignal.timeout(900_000),
  });
  if (!response.ok) throw new Error(`Ollama pull failed (${response.status}).`);
  const payload = await response.json().catch(() => ({}));
  onProgress(payload.status || "done");
  return { model, status: payload.status || "done" };
}

export const TASK_ROUTES = ["score", "parse", "classify"];

/**
 * Make the local model the default route for score/parse/classify tasks and
 * put it first in the fallback route list (cloud routes stay as fallbacks).
 */
export async function configureLocalModels({
  dataDir,
  model,
  baseUrl = "http://127.0.0.1:11434",
} = {}) {
  const origin = normalizeOllamaBaseUrl(baseUrl);
  const routesPath = path.join(dataDir, "llm-routes.json");
  let routes = [];
  try {
    routes = JSON.parse(await fs.readFile(routesPath, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  if (!Array.isArray(routes)) routes = [];
  const local = { provider: "ollama", model, baseUrl: origin };
  const next = [
    local,
    ...routes.filter(
      (route) => !(route.provider === "ollama" && route.model === model),
    ),
  ];
  await fs.mkdir(dataDir, { recursive: true });
  await fs.writeFile(routesPath, JSON.stringify(next, null, 2), {
    mode: 0o600,
  });
  const taskRoutes = Object.fromEntries(
    TASK_ROUTES.map((task) => [task, local]),
  );
  await fs.writeFile(
    path.join(dataDir, "llm-task-routes.json"),
    JSON.stringify(taskRoutes, null, 2),
    { mode: 0o600 },
  );
  return { routes: next, taskRoutes };
}

export async function readTaskRoute(dataDir, task) {
  try {
    const map = JSON.parse(
      await fs.readFile(path.join(dataDir, "llm-task-routes.json"), "utf8"),
    );
    return map[task] || null;
  } catch {
    return null;
  }
}
