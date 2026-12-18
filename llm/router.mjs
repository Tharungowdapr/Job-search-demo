import { normalizeOllamaBaseUrl } from "./models.mjs";
import {
  buildProviderRequest,
  createRateLimiter,
  getProvider,
  isPiiSafe,
} from "./providers.mjs";

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
function retryAfterMs(response) {
  const value = Number(response.headers.get("retry-after"));
  return Number.isFinite(value)
    ? Math.max(0, Math.min(value * 1000, 30_000))
    : 1000;
}

// Legacy provider ids kept for compatibility with saved routes.
const LEGACY_PROVIDERS = new Set([
  "groq", "openai", "openrouter", "mistral", "cerebras",
  "anthropic", "gemini", "ollama",
]);

export function createModelRouter({
  vault,
  fetchImpl = fetch,
  timeoutMs = 30_000,
  onUsage = () => {},
  now = () => Date.now(),
  limiter = createRateLimiter({ now }),
}) {
  const cooldowns = new Map();

  function descriptorFor(provider) {
    const registry = getProvider(provider);
    if (registry) return registry;
    if (LEGACY_PROVIDERS.has(provider))
      return {
        id: provider,
        baseUrl:
          provider === "ollama"
            ? "http://127.0.0.1:11434/v1"
            : provider === "openai"
              ? "https://api.openai.com/v1"
              : provider === "anthropic"
                ? "https://api.anthropic.com/v1/messages"
                : provider === "groq"
                  ? "https://api.groq.com/openai/v1"
                  : undefined,
        adapter: provider === "anthropic" ? "anthropic" : provider === "gemini" ? "gemini" : "openai",
        rateLimit: { rpm: provider === "groq" ? 10 : 60, daily: 100000 },
        piiSafe: provider === "ollama",
        keyUrl: "",
        freeNotes: "",
        staticModels: [],
      };
    return null;
  }

  async function call(route, { prompt, system = "", json = false, temperature = 0.2 } = {}) {
    const provider = String(route.provider || "").toLowerCase();
    const descriptor = descriptorFor(provider);
    if (!descriptor) throw new Error("Unsupported model provider.");
    const model = String(
      route.model || (provider === "ollama" ? "llama3.1" : ""),
    ).trim();
    if (!model) throw new Error("Choose a model name for this provider.");
    const keyId = route.keyId || "";
    const cooldownKey = `${provider}:${keyId || "local"}`;
    const until = cooldowns.get(cooldownKey);
    if (until && until > now()) await delay(Math.min(until - now(), 30_000));
    const secret = provider === "ollama" ? "" : await vault.getSecret(keyId);
    if (provider !== "ollama" && !secret)
      throw new Error(`No saved ${provider} key is selected.`);
    // Rate limiter: token bucket per provider+key from the registry hints.
    if (!route.skipRateLimit) {
      try {
        limiter.take(cooldownKey, {
          rpm: Number(route.rpm || descriptor.rateLimit?.rpm || 10),
          dailyCap: Number(route.dailyCap || descriptor.rateLimit?.daily || 100000),
        });
      } catch (error) {
        if (error.code === "rate_limit" || error.code === "daily_limit")
          throw error;
        throw error;
      }
    }
    let baseUrl =
      provider === "ollama"
        ? `${normalizeOllamaBaseUrl(route.baseUrl || undefined)}/v1`
        : String(route.baseUrl || descriptor.baseUrl || "");
    // Ollama saved baseUrl includes /v1; registry baseUrl already ends with /v1.
    const built = buildProviderRequest(descriptor, {
      model,
      prompt,
      system,
      json,
      temperature,
      apiKey: secret || "",
      baseUrl,
      accountId: route.accountId || "",
    });
    let url = built.url;
    const headers = built.headers;
    const body = built.body;
    let response;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        response = await fetchImpl(url, {
          method: "POST",
          headers,
          body: JSON.stringify(body),
          signal: controller.signal,
        });
      } catch (error) {
        if (attempt === 0 && (error.name === "AbortError" || error.name === "TypeError"))
          continue;
        throw new Error(
          error.name === "AbortError"
            ? "Model request timed out."
            : `Model request failed: ${error.message}`,
        );
      } finally {
        clearTimeout(timer);
      }
      if (response.status === 429 && attempt === 0) {
        const wait = retryAfterMs(response);
        cooldowns.set(cooldownKey, now() + wait);
        await delay(Math.min(wait, 1000));
        continue;
      }
      break;
    }
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      if ([401, 403].includes(response.status) && keyId)
        await vault.disable?.(keyId);
      if (response.status === 429) {
        cooldowns.set(cooldownKey, now() + retryAfterMs(response));
        const error = new Error(
          "Provider rate limit (429). Try again later or use another provider.",
        );
        error.code = "rate_limit";
        throw error;
      }
      throw new Error(
        response.status === 401 || response.status === 403
          ? `Provider rejected credentials (${response.status}); check the saved key.`
          : `Provider request failed (${response.status}): ${String(payload.error?.message || payload.message || "unknown error").slice(0, 240)}`,
      );
    }
    let text = built.parse(payload);
    if (typeof text !== "string" || !text.trim())
      throw new Error("Provider returned no text content.");
    const usage = payload.usage || payload.usageMetadata || {};
    const record = {
      provider,
      model,
      inputTokens: usage.prompt_tokens ?? usage.promptTokenCount ?? usage.input_tokens ?? null,
      outputTokens: usage.completion_tokens ?? usage.candidatesTokenCount ?? usage.output_tokens ?? null,
      costUsd: null,
      estimated: true,
      createdAt: new Date().toISOString(),
    };
    await onUsage(record);
    return { text, usage: record };
  }

  async function completeJson(route, options) {
    let result = await call(route, { ...options, json: true });
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const value = JSON.parse(
          result.text.replace(/^```(?:json)?\s*|\s*```$/g, ""),
        );
        if (options.validate && !options.validate(value))
          throw new Error("JSON did not match the expected schema.");
        return { value, usage: result.usage };
      } catch (error) {
        if (attempt)
          throw new Error(`Model returned invalid structured data: ${error.message}`);
        result = await call(route, {
          ...options,
          json: true,
          prompt: `${options.prompt}\n\nRepair the previous response. Return only valid JSON matching the requested format. Previous response:\n${result.text}`,
        });
      }
    }
  }

  /**
   * Try routes in order. When pii=true, only local Ollama or providers marked
   * piiSafe are allowed (profile/resume/cover letter tasks).
   */
  async function callWithFailover(routes = [], options = {}, { pii = false, mode = "json" } = {}) {
    const errors = [];
    const ordered = pii
      ? routes.filter((route) => isPiiSafe(route.provider) || route.provider === "ollama")
      : routes;
    for (const route of ordered) {
      try {
        const result =
          mode === "json"
            ? await completeJson(route, options)
            : await call(route, options);
        return { ...result, route, errors };
      } catch (error) {
        errors.push({ provider: route.provider, model: route.model, error: error.message });
      }
    }
    const error = new Error(
      ordered.length
        ? `All model routes failed: ${errors.map((e) => `${e.provider}: ${e.error}`).join("; ").slice(0, 400)}`
        : "No allowed model route is available for this task.",
    );
    error.errors = errors;
    throw error;
  }

  function budget() {
    return {
      limiter: limiter.usage(`groq:`),
    };
  }

  return { call, completeJson, callWithFailover, budget };
}

// Keep the exported list in sync with the registry so settings shows all providers.
export const modelProviders = [
  "groq", "cerebras", "gemini", "openrouter", "mistral", "nvidia",
  "github", "cloudflare", "zai", "sambanova", "huggingface", "ollama",
  "openai", "anthropic",
];
