// Shared task-to-model caller: local-first for cheap tasks, cloud-first for writing,
// always with the owner's fallback order and the saved key vault.
import fs from "node:fs/promises";
import path from "node:path";

export const LOCAL_TASKS = new Set([
  "classify",
  "classify_reply",
  "mail_classify",
  "parse",
  "score",
  "extract",
]);

export async function loadModelRoutes(dataDir) {
  try {
    const routes = JSON.parse(
      await fs.readFile(path.join(dataDir, "llm-routes.json"), "utf8"),
    );
    if (!Array.isArray(routes)) return [];
    return routes.filter((route) => route && route.provider && route.model);
  } catch {
    return [];
  }
}

export function ollamaRouteFromSettings(settings = {}) {
  const model = String(
    settings.localModel ||
      (settings.provider === "ollama" ? settings.model : "") ||
      "",
  ).trim();
  if (!model) return null;
  const baseUrl = String(settings.ollamaUrl || settings.baseUrl || "").trim();
  return { provider: "ollama", model, ...(baseUrl ? { baseUrl } : {}) };
}

export function orderRoutesForTask(task, routes = [], settings = {}) {
  const local = ollamaRouteFromSettings(settings);
  const savedLocal = routes.filter((route) => route.provider === "ollama");
  const cloud = routes.filter((route) => route.provider !== "ollama");
  let ordered;
  if (settings.aiChoice === "none") ordered = cloud;
  else if (LOCAL_TASKS.has(task))
    ordered =
      settings.aiChoice === "keys"
        ? [...savedLocal, ...cloud, local]
        : [local, ...savedLocal, ...cloud];
  else ordered = [...cloud, ...savedLocal, local];
  const seen = new Set();
  return ordered.filter((route) => {
    if (!route) return false;
    const key = `${route.provider}|${route.model}|${route.keyId || ""}|${route.baseUrl || ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function buildTaskCaller({
  modelRouter,
  dataDir = null,
  settings = {},
  routes = null,
  routeLoader = null,
} = {}) {
  let cached = Array.isArray(routes) ? routes : null;
  async function listRoutes() {
    if (cached) return cached;
    cached = routeLoader
      ? await routeLoader()
      : dataDir
        ? await loadModelRoutes(dataDir)
        : [];
    return cached;
  }
  async function json(
    task,
    { system = "", prompt = "", temperature = 0.1, validate = null } = {},
  ) {
    if (!modelRouter) throw new Error("AI routing is not available.");
    const ordered = orderRoutesForTask(task, await listRoutes(), settings);
    if (!ordered.length)
      throw new Error("No AI model is set up yet. Choose one in Settings, AI.");
    let lastError = null;
    for (const route of ordered) {
      try {
        const result = await modelRouter.completeJson(route, {
          system,
          prompt,
          temperature,
          ...(validate ? { validate } : {}),
        });
        return result.value;
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError || new Error("No AI model answered.");
  }
  async function text(
    task,
    { system = "", prompt = "", temperature = 0.2 } = {},
  ) {
    if (!modelRouter) throw new Error("AI routing is not available.");
    const ordered = orderRoutesForTask(task, await listRoutes(), settings);
    if (!ordered.length)
      throw new Error("No AI model is set up yet. Choose one in Settings, AI.");
    let lastError = null;
    for (const route of ordered) {
      try {
        const result = await modelRouter.call(route, {
          system,
          prompt,
          temperature,
        });
        return result.text;
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError || new Error("No AI model answered.");
  }
  return {
    json,
    text,
    orderFor: async (task) =>
      orderRoutesForTask(task, await listRoutes(), settings),
  };
}
