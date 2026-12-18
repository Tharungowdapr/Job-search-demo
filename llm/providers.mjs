// Provider registry + adapters. Free-tier limits are hints: each provider's
// page is the source of truth. Keep this list aligned with llm/providers.json.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
let cached = null;

export function loadProviderRegistry() {
  if (cached) return cached;
  try {
    const raw = fs.readFileSync(path.join(here, "providers.json"), "utf8");
    const parsed = JSON.parse(raw);
    cached = new Map((parsed.providers || []).map((p) => [p.id, p]));
  } catch {
    cached = new Map();
  }
  return cached;
}

export function listProviders() {
  return [...loadProviderRegistry().values()];
}

export function getProvider(id = "") {
  return loadProviderRegistry().get(String(id).toLowerCase()) || null;
}

export function isPiiSafe(providerId = "") {
  const provider = getProvider(providerId);
  return Boolean(provider?.piiSafe);
}

/**
 * Build a chat request for one provider adapter. Returns { url, headers, body,
 * parse(payload) } so the router stays provider-agnostic.
 */
export function buildProviderRequest(provider, { model, prompt, system = "", json = false, temperature = 0.2, apiKey = "", baseUrl = "", accountId = "" }) {
  const adapter = provider.adapter || "openai";
  const style = adapter === "gemini" ? "gemini" : adapter === "anthropic" ? "anthropic" : "openai";
  if (style === "openai") {
    let root = String(baseUrl || provider.baseUrl || "").replace(/\/+$/, "");
    let url = provider.id === "cloudflare"
      ? `${root.replace("{account_id}", String(accountId || ""))}/${model}/run`
      : `${root}/chat/completions`;
    const headers = { "Content-Type": "application/json" };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    let body;
    if (provider.id === "cloudflare") {
      body = { messages: [
        ...(system ? [{ role: "system", content: system }] : []),
        { role: "user", content: prompt },
      ], temperature };
    } else {
      body = {
        model, temperature,
        messages: [
          { role: "system", content: system },
          { role: "user", content: prompt },
        ],
        ...(json ? { response_format: { type: "json_object" } } : {}),
      };
    }
    return {
      url, headers, body,
      parse(payload) {
        if (provider.id === "cloudflare")
          return payload.result?.response ?? payload.result?.choices?.[0]?.message?.content ?? "";
        return payload.choices?.[0]?.message?.content ?? "";
      },
    };
  }
  if (style === "anthropic") {
    return {
      url: `${String(baseUrl || provider.baseUrl || "https://api.anthropic.com/v1/messages")}`,
      headers: { "Content-Type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      body: { model, max_tokens: 2048, system, messages: [{ role: "user", content: prompt }], temperature },
      parse(payload) {
        return (payload.content || []).filter((item) => item.type === "text").map((item) => item.text).join("\n");
      },
    };
  }
  // gemini
  return {
    url: `${String(baseUrl || provider.baseUrl || "https://generativelanguage.googleapis.com/v1beta").replace(/\/+$/, "")}/models/${encodeURIComponent(model)}:generateContent`,
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature, ...(json ? { responseMimeType: "application/json" } : {}) },
    },
    parse(payload) {
      return payload.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("") ?? "";
    },
  };
}

/** Token-bucket RPM limiter + daily counters. Pure in-memory, per router. */
export function createRateLimiter({ now = () => Date.now() } = {}) {
  const buckets = new Map(); // key -> { tokens, updatedAt }
  const daily = new Map(); // key -> { day, count }
  function take(key, { rpm = 10, dailyCap = 1000 } = {}) {
    const stamp = now();
    const day = new Date(stamp).toISOString().slice(0, 10);
    const entry = daily.get(key);
    if (!entry || entry.day !== day) daily.set(key, { day, count: 0 });
    const counter = daily.get(key);
    if (dailyCap && counter.count >= dailyCap) {
      const error = new Error("Daily request limit reached for this provider.");
      error.code = "daily_limit";
      throw error;
    }
    const bucket = buckets.get(key) || { tokens: rpm, updatedAt: stamp };
    const elapsed = Math.max(0, stamp - bucket.updatedAt) / 60000;
    bucket.tokens = Math.min(rpm, bucket.tokens + elapsed * rpm);
    bucket.updatedAt = stamp;
    if (bucket.tokens < 1) {
      const waitMs = Math.ceil(((1 - bucket.tokens) / rpm) * 60000);
      const error = new Error("Rate limit reached for this provider.");
      error.code = "rate_limit";
      error.retryAfterMs = waitMs;
      throw error;
    }
    bucket.tokens -= 1;
    counter.count += 1;
    buckets.set(key, bucket);
    return { remaining: Math.floor(bucket.tokens), dailyUsed: counter.count, dailyCap };
  }
  function usage(key) {
    const day = new Date(now()).toISOString().slice(0, 10);
    const entry = daily.get(key);
    return entry && entry.day === day ? { dailyUsed: entry.count } : { dailyUsed: 0 };
  }
  return { take, usage };
}
