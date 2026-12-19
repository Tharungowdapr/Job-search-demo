import test from "node:test";
import assert from "node:assert/strict";
import { createSecretVault } from "../llm/vault.mjs";
import { createModelRouter } from "../llm/router.mjs";
import { handleSystem } from "../routes/system.mjs";

test("/api/llm lists all providers, free tiers and only last4 key hints", async () => {
  const list = [
    {
      id: "key-1",
      provider: "groq",
      label: "AI key",
      last4: "9xQz",
      disabled: false,
    },
  ];
  let body = null;
  const ctx = {
    HOST: "127.0.0.1",
    send: (_res, status, payload) => {
      body = { status, payload };
      return true;
    },
    readJson: async () => ({}),
    readState: async () => ({}),
    writeState: async () => {},
    DATA_DIR: "Z:/northstar-test-no-such-dir",
    secretVault: { list: async () => list },
  };
  await handleSystem(
    ctx,
    { method: "GET" },
    {},
    new URL("http://127.0.0.1:8765/api/llm"),
  );
  assert.equal(body.status, 200);
  const info = body.payload.providerInfo;
  for (const id of ["groq", "cerebras", "gemini", "openrouter", "mistral", "nvidia", "github", "cloudflare", "zai", "sambanova", "huggingface", "ollama", "openai", "anthropic"]) {
    assert.ok(info[id], `missing provider ${id}`);
  }
  assert.equal(info.ollama.tier, "local");
  assert.equal(info.ollama.piiSafe, true);
  assert.equal(info.groq.tier, "free");
  assert.equal(info.groq.piiSafe, false);
  assert.equal(info.openai.tier, "paid");
  assert.ok(info.groq.keyUrl.startsWith("https://"));
  assert.ok(Array.isArray(info.groq.staticModels));
  assert.deepEqual(body.payload.keys, list);
  assert.equal(JSON.stringify(body.payload).includes("gsk_"), false);
});

test("router errors never echo the raw API key", async () => {
  const secret = "gsk_super_secret_key_1234";
  const router = createModelRouter({
    vault: { getSecret: async () => secret },
    fetchImpl: async () =>
      new Response(JSON.stringify({ error: { message: "bad key" } }), {
        status: 401,
      }),
  });
  await assert.rejects(
    () => router.call({ provider: "groq", model: "m", keyId: "k1" }, { prompt: "hi" }),
    (error) => {
      assert.equal(String(error.message).includes(secret), false);
      return true;
    },
  );
});

test("vault file keeps only ciphertext and masked metadata", async () => {
  const fs = await import("node:fs/promises");
  const os = await import("node:os");
  const path = await import("node:path");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "northstar-leak-"));
  try {
    const vault = createSecretVault({
      directory: dir,
      masterKey: "test-master-key-32-bytes-long!!!",
    });
    const entry = await vault.add({
      provider: "openrouter",
      secret: "sk-or-v1-secret-abcd",
    });
    assert.equal(entry.last4, "abcd");
    assert.equal(JSON.stringify(entry).includes("sk-or-v1"), false);
    assert.equal(JSON.stringify(await vault.list()).includes("sk-or-v1"), false);
    const raw = await fs.readFile(path.join(dir, "llm-vault.json"), "utf8");
    assert.equal(raw.includes("sk-or-v1-secret-abcd"), false);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
