import { normalizeOllamaBaseUrl } from "./models.mjs";

const PROVIDERS = {
  groq: {
    url: "https://api.groq.com/openai/v1/chat/completions",
    style: "openai",
  },
  openai: {
    url: "https://api.openai.com/v1/chat/completions",
    style: "openai",
  },
  openrouter: {
    url: "https://openrouter.ai/api/v1/chat/completions",
    style: "openai",
  },
  mistral: {
    url: "https://api.mistral.ai/v1/chat/completions",
    style: "openai",
  },
  cerebras: {
    url: "https://api.cerebras.ai/v1/chat/completions",
    style: "openai",
  },
  anthropic: {
    url: "https://api.anthropic.com/v1/messages",
    style: "anthropic",
  },
  gemini: {
    url: "https://generativelanguage.googleapis.com/v1beta/models",
    style: "gemini",
  },
  ollama: {
    url: "http://127.0.0.1:11434/v1/chat/completions",
    style: "openai",
  },
};

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
function retryAfterMs(response) {
  const value = Number(response.headers.get("retry-after"));
  return Number.isFinite(value)
    ? Math.max(0, Math.min(value * 1000, 30_000))
    : 1000;
}

export function createModelRouter({
  vault,
  fetchImpl = fetch,
  timeoutMs = 30_000,
  onUsage = () => {},
}) {
  const cooldowns = new Map();
  async function call(
    route,
    { prompt, system = "", json = false, temperature = 0.2 },
  ) {
    const provider = String(route.provider || "").toLowerCase();
    const descriptor = PROVIDERS[provider];
    if (!descriptor) throw new Error("Unsupported model provider.");
    const model = String(
      route.model || (provider === "ollama" ? "llama3.1" : ""),
    ).trim();
    if (!model) throw new Error("Choose a model name for this provider.");
    const keyId = route.keyId || "";
    const until = cooldowns.get(keyId);
    if (until && until > Date.now())
      await delay(Math.min(until - Date.now(), 30_000));
    const secret = provider === "ollama" ? "" : await vault.getSecret(keyId);
    if (provider !== "ollama" && !secret)
      throw new Error(`No saved ${provider} key is selected.`);
    let url =
      provider === "ollama"
        ? `${normalizeOllamaBaseUrl(route.baseUrl || undefined)}/v1/chat/completions`
        : descriptor.url;
    let headers = { "Content-Type": "application/json" };
    let body;
    if (descriptor.style === "openai") {
      if (secret) headers.Authorization = `Bearer ${secret}`;
      body = {
        model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: prompt },
        ],
        temperature,
        ...(json ? { response_format: { type: "json_object" } } : {}),
      };
    } else if (descriptor.style === "anthropic") {
      headers["x-api-key"] = secret;
      headers["anthropic-version"] = "2023-06-01";
      body = {
        model,
        max_tokens: 2048,
        system,
        messages: [{ role: "user", content: prompt }],
        temperature,
      };
    } else {
      url = `${descriptor.url}/${encodeURIComponent(model)}:generateContent`;
      headers["x-goog-api-key"] = secret;
      body = {
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          temperature,
          ...(json ? { responseMimeType: "application/json" } : {}),
        },
      };
    }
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
        if (
          attempt === 0 &&
          (error.name === "AbortError" || error.name === "TypeError")
        )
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
        cooldowns.set(keyId, Date.now() + retryAfterMs(response));
        await delay(Math.min(retryAfterMs(response), 1000));
        continue;
      }
      break;
    }
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      if ([401, 403].includes(response.status) && keyId)
        await vault.disable?.(keyId);
      throw new Error(
        response.status === 401 || response.status === 403
          ? `Provider rejected credentials (${response.status}); check the saved key.`
          : `Provider request failed (${response.status}): ${String(payload.error?.message || payload.message || "unknown error").slice(0, 240)}`,
      );
    }
    let text;
    if (descriptor.style === "anthropic")
      text = (payload.content || [])
        .filter((item) => item.type === "text")
        .map((item) => item.text)
        .join("\n");
    else if (descriptor.style === "gemini")
      text = payload.candidates?.[0]?.content?.parts
        ?.map((part) => part.text || "")
        .join("");
    else text = payload.choices?.[0]?.message?.content;
    if (typeof text !== "string")
      throw new Error("Provider returned no text content.");
    const usage = payload.usage || payload.usageMetadata || {};
    const record = {
      provider,
      model,
      inputTokens:
        usage.prompt_tokens ??
        usage.promptTokenCount ??
        usage.input_tokens ??
        null,
      outputTokens:
        usage.completion_tokens ??
        usage.candidatesTokenCount ??
        usage.output_tokens ??
        null,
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
          throw new Error(
            `Model returned invalid structured data: ${error.message}`,
          );
        result = await call(route, {
          ...options,
          json: true,
          prompt: `${options.prompt}\n\nRepair the previous response. Return only valid JSON matching the requested format. Previous response:\n${result.text}`,
        });
      }
    }
  }
  return { call, completeJson };
}

export const modelProviders = Object.keys(PROVIDERS);
