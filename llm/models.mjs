const MODEL_ENDPOINTS = Object.freeze({
  groq: "https://api.groq.com/openai/v1/models",
  openai: "https://api.openai.com/v1/models",
  anthropic: "https://api.anthropic.com/v1/models",
  gemini: "https://generativelanguage.googleapis.com/v1beta/models",
  openrouter: "https://openrouter.ai/api/v1/models",
  mistral: "https://api.mistral.ai/v1/models",
  cerebras: "https://api.cerebras.ai/v1/models",
});

export function normalizeOllamaBaseUrl(value = "http://127.0.0.1:11434") {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Ollama URL must be a valid local http:// address.");
  }
  if (
    url.protocol !== "http:" ||
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
    url.username ||
    url.password ||
    !["", "/"].includes(url.pathname) ||
    url.search ||
    url.hash
  )
    throw new Error(
      "Ollama must use a local loopback URL, such as http://127.0.0.1:11434.",
    );
  return url.origin;
}

export async function discoverProviderModels(
  provider,
  apiKey = "",
  {
    fetchImpl = fetch,
    ollamaUrl,
    ollamaBaseUrl = "http://127.0.0.1:11434",
  } = {},
) {
  provider = String(provider || "").toLowerCase();
  if (provider === "ollama") {
    const target =
      ollamaUrl || `${normalizeOllamaBaseUrl(ollamaBaseUrl)}/api/tags`;
    const response = await fetchImpl(target, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(7000),
    });
    if (!response.ok)
      throw new Error(`Ollama returned HTTP ${response.status}.`);
    const payload = await response.json();
    return (payload.models || [])
      .map((model) => model.name)
      .filter(Boolean)
      .slice(0, 100);
  }

  const endpoint = MODEL_ENDPOINTS[provider];
  if (!endpoint) throw new Error("Unsupported model provider.");
  if (typeof apiKey !== "string" || !apiKey)
    throw new Error("Save a provider API key to load its available models.");

  const headers = { Accept: "application/json" };
  let url = endpoint;
  if (provider === "anthropic") {
    headers["x-api-key"] = apiKey;
    headers["anthropic-version"] = "2023-06-01";
  } else if (provider === "gemini") {
    headers["x-goog-api-key"] = apiKey;
  } else {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const response = await fetchImpl(url, {
    headers,
    signal: AbortSignal.timeout(7000),
  });
  if (!response.ok)
    throw new Error(`Provider returned HTTP ${response.status}.`);
  const payload = await response.json();
  const models =
    provider === "gemini"
      ? (payload.models || [])
          .filter((model) =>
            (model.supportedGenerationMethods || []).includes(
              "generateContent",
            ),
          )
          .map((model) => String(model.name || "").replace(/^models\//, ""))
      : (payload.data || payload.models || []).map(
          (model) => model.id || model.name || "",
        );
  return [...new Set(models.filter(Boolean))].slice(0, 100);
}
