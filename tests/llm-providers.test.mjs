import test from "node:test";
import assert from "node:assert/strict";
import { createModelRouter } from "../llm/router.mjs";
import {
  buildProviderRequest,
  createRateLimiter,
  getProvider,
  isPiiSafe,
  loadProviderRegistry,
} from "../llm/providers.mjs";

test("provider registry lists the free providers and marks only ollama piiSafe", () => {
  const registry = loadProviderRegistry();
  for (const id of ["groq", "cerebras", "gemini", "openrouter", "mistral", "nvidia", "github", "cloudflare", "zai", "sambanova", "huggingface", "ollama"])
    assert.ok(registry.has(id), id);
  assert.equal(isPiiSafe("ollama"), true);
  assert.equal(isPiiSafe("groq"), false);
  assert.equal(getProvider("cloudflare").extraFields[0], "accountId");
});

test("adapter builds a Cloudflare path with the account id", () => {
  const req = buildProviderRequest(getProvider("cloudflare"), {
    model: "@cf/meta/llama-3.1-8b-instruct",
    prompt: "hi",
    apiKey: "k",
    accountId: "acc123",
  });
  assert.equal(
    req.url,
    "https://api.cloudflare.com/client/v4/accounts/acc123/ai/run/@cf/meta/llama-3.1-8b-instruct/run",
  );
  assert.equal(req.headers.Authorization, "Bearer k");
});

test("adapter builds a Gemini generateContent request", () => {
  const req = buildProviderRequest(getProvider("gemini"), {
    model: "gemini-2.0-flash",
    prompt: "hi",
    apiKey: "k",
  });
  assert.match(req.url, /models\/gemini-2\.0-flash:generateContent$/);
  assert.equal(req.headers["x-goog-api-key"], "k");
  assert.equal(req.body.contents[0].parts[0].text, "hi");
});

test("rate limiter enforces RPM and daily caps", () => {
  let clock = 0;
  const limiter = createRateLimiter({ now: () => clock });
  limiter.take("k", { rpm: 2, dailyCap: 100 });
  limiter.take("k", { rpm: 2, dailyCap: 100 });
  assert.throws(() => limiter.take("k", { rpm: 2, dailyCap: 100 }), /Rate limit/);
  clock += 60_000;
  limiter.take("k", { rpm: 2, dailyCap: 100 });
  limiter.take("d", { rpm: 2, dailyCap: 1 });
  assert.throws(() => limiter.take("d", { rpm: 2, dailyCap: 1 }), /Daily request limit/);
});

test("failover moves to the next provider when the first one fails", async () => {
  const calls = [];
  const router = createModelRouter({
    vault: { getSecret: async () => "secret" },
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.includes("api.groq.com")) return new Response("{}", { status: 500 });
      return Response.json({ choices: [{ message: { content: '{"ok":true}' } }] });
    },
  });
  const result = await router.callWithFailover(
    [
      { provider: "groq", model: "m1", keyId: "k" },
      { provider: "cerebras", model: "m2", keyId: "k" },
    ],
    { prompt: "test" },
  );
  assert.deepEqual(result.value, { ok: true });
  assert.equal(result.route.provider, "cerebras");
  assert.equal(calls.length, 2);
  assert.equal(result.errors.length, 1);
});

test("privacy mode routes PII tasks only to local or piiSafe providers", async () => {
  const urls = [];
  const router = createModelRouter({
    vault: { getSecret: async () => "secret" },
    fetchImpl: async (url) => {
      urls.push(url);
      return Response.json({ choices: [{ message: { content: '{"name":"ok"}' } }] });
    },
  });
  await assert.rejects(
    router.callWithFailover(
      [{ provider: "groq", model: "m1", keyId: "k" }],
      { prompt: "extract resume" },
      { pii: true },
    ),
    /No allowed model route/,
  );
  assert.equal(urls.length, 0);
  const result = await router.callWithFailover(
    [
      { provider: "groq", model: "m1", keyId: "k" },
      { provider: "ollama", model: "llama3.1" },
    ],
    { prompt: "extract resume" },
    { pii: true },
  );
  assert.equal(result.route.provider, "ollama");
});
