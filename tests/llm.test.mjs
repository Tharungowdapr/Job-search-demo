import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createSecretVault } from "../llm/vault.mjs";
import { createModelRouter } from "../llm/router.mjs";

test("vault encrypts provider keys and only lists masked metadata", async () => {
  const directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "northstar-vault-"),
  );
  try {
    const vault = createSecretVault({
      directory,
      masterKey: "test-master-key-32-bytes-long!!!",
    });
    const entry = await vault.add({
      provider: "groq",
      secret: "gsk_super_secret_1234",
    });
    assert.equal(entry.last4, "1234");
    assert.equal(await vault.getSecret(entry.id), "gsk_super_secret_1234");
    assert.deepEqual(await vault.list(), [entry]);
    const file = await fs.readFile(
      path.join(directory, "llm-vault.json"),
      "utf8",
    );
    assert.equal(file.includes("gsk_super_secret_1234"), false);
    assert.equal(await vault.remove(entry.id), true);
    assert.equal(await vault.getSecret(entry.id), null);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("router calls OpenAI-compatible provider and emits usage metadata", async () => {
  const records = [];
  const router = createModelRouter({
    vault: { getSecret: async () => "secret-key" },
    fetchImpl: async (url, options) => {
      assert.equal(url, "https://api.groq.com/openai/v1/chat/completions");
      assert.equal(options.headers.Authorization, "Bearer secret-key");
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "ready" } }],
          usage: { prompt_tokens: 3, completion_tokens: 2 },
        }),
        { status: 200 },
      );
    },
    onUsage: (usage) => records.push(usage),
  });
  const result = await router.call(
    { provider: "groq", model: "test-model", keyId: "k1" },
    { prompt: "test" },
  );
  assert.equal(result.text, "ready");
  assert.equal(result.usage.inputTokens, 3);
  assert.equal(records.length, 1);
});

test("router repairs one malformed JSON response", async () => {
  let calls = 0;
  const router = createModelRouter({
    vault: { getSecret: async () => "secret" },
    fetchImpl: async () => {
      calls += 1;
      const content = calls === 1 ? "not json" : '{"ok":true}';
      return new Response(
        JSON.stringify({ choices: [{ message: { content } }] }),
        { status: 200 },
      );
    },
  });
  const result = await router.completeJson(
    { provider: "openai", model: "test", keyId: "k" },
    { prompt: "return JSON", validate: (value) => value.ok === true },
  );
  assert.deepEqual(result.value, { ok: true });
  assert.equal(calls, 2);
});

test("router supports a custom local Ollama port", async () => {
  const router = createModelRouter({
    vault: { getSecret: async () => null },
    fetchImpl: async (url) => {
      assert.equal(url, "http://127.0.0.1:20128/v1/chat/completions");
      return Response.json({ choices: [{ message: { content: "local" } }] });
    },
  });
  const result = await router.call(
    {
      provider: "ollama",
      model: "qwen3:8b",
      baseUrl: "http://127.0.0.1:20128",
    },
    { prompt: "test" },
  );
  assert.equal(result.text, "local");
});

test("router rejects non-loopback Ollama server addresses", async () => {
  const router = createModelRouter({
    vault: { getSecret: async () => null },
    fetchImpl: async () => assert.fail("Invalid URL must not make a request"),
  });
  await assert.rejects(
    router.call(
      { provider: "ollama", model: "qwen3:8b", baseUrl: "https://example.com" },
      { prompt: "test" },
    ),
    /local loopback URL/,
  );
});

test("router returns clear credential errors and rejects unknown providers", async () => {
  const router = createModelRouter({
    vault: { getSecret: async () => "secret" },
    fetchImpl: async () => new Response("{}", { status: 401 }),
  });
  await assert.rejects(
    router.call(
      { provider: "groq", model: "test", keyId: "k" },
      { prompt: "test" },
    ),
    /rejected credentials/,
  );
  await assert.rejects(
    router.call({ provider: "unknown", model: "test" }, { prompt: "test" }),
    /Unsupported model provider/,
  );
});
