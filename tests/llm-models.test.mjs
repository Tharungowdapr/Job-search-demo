import test from "node:test";
import assert from "node:assert/strict";
import {
  discoverProviderModels,
  normalizeOllamaBaseUrl,
} from "../llm/models.mjs";

test("provider model discovery returns only usable Gemini models", async () => {
  let request;
  const models = await discoverProviderModels("gemini", "gemini-test-key", {
    fetchImpl: async (url, options) => {
      request = { url, options };
      return Response.json({
        models: [
          {
            name: "models/gemini-flash",
            supportedGenerationMethods: ["generateContent"],
          },
          {
            name: "models/embedding",
            supportedGenerationMethods: ["embedContent"],
          },
        ],
      });
    },
  });

  assert.deepEqual(models, ["gemini-flash"]);
  assert.equal(request.options.headers["x-goog-api-key"], "gemini-test-key");
  assert.match(request.url, /generativelanguage\.googleapis\.com/);
});

test("Ollama model discovery lists local installed model names", async () => {
  const models = await discoverProviderModels("ollama", "", {
    ollamaUrl: "http://127.0.0.1:20128/api/tags",
    fetchImpl: async (url) => {
      assert.equal(url, "http://127.0.0.1:20128/api/tags");
      return Response.json({
        models: [{ name: "qwen3:8b" }, { name: "llama3.1:latest" }],
      });
    },
  });

  assert.deepEqual(models, ["qwen3:8b", "llama3.1:latest"]);
});

test("provider model discovery rejects unknown providers before network access", async () => {
  await assert.rejects(
    discoverProviderModels("unknown", "key", {
      fetchImpl: async () =>
        assert.fail("Unknown provider must not make a request"),
    }),
    /Unsupported model provider/,
  );
});

test("Ollama URL accepts custom loopback ports and rejects remote hosts", () => {
  assert.equal(
    normalizeOllamaBaseUrl("http://localhost:20128"),
    "http://localhost:20128",
  );
  assert.throws(
    () => normalizeOllamaBaseUrl("https://example.com"),
    /local loopback URL/,
  );
});
