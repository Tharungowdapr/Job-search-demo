import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  configureLocalModels,
  detectOllama,
  pullOllamaModel,
  recommendModel,
} from "../llm/ollama-setup.mjs";

test("detectOllama reads /api/tags and recommends a model sized to RAM", async () => {
  const detect = await detectOllama({
    fetchImpl: async (url) => {
      assert.match(String(url), /\/api\/tags$/);
      return new Response(
        JSON.stringify({ models: [{ name: "llama3.2:3b" }] }),
        { status: 200 },
      );
    },
  });
  assert.equal(detect.available, true);
  assert.deepEqual(detect.models, ["llama3.2:3b"]);
  assert.deepEqual(recommendModel(detect.models, 8 * 1024 ** 3), {
    recommended: "llama3.2:3b",
    installed: true,
    needsPull: false,
    ramGb: 8,
  });
  const fresh = recommendModel([], 8 * 1024 ** 3);
  assert.equal(fresh.recommended, "qwen2.5:1.5b");
  assert.equal(fresh.needsPull, true);
  const offline = await detectOllama({
    fetchImpl: async () => {
      throw new Error("connect ECONNREFUSED");
    },
  });
  assert.equal(offline.available, false);
});

test("pull requires consent and configureLocalModels sets default task routes", async () => {
  await assert.rejects(
    pullOllamaModel({
      model: "llama3.2:3b",
      consent: false,
      fetchImpl: async () => new Response("{}"),
    }),
    /consent/i,
  );
  const calls = [];
  const pulled = await pullOllamaModel({
    model: "llama3.2:3b",
    consent: true,
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ status: "success" }), {
        status: 200,
      });
    },
  });
  assert.equal(pulled.status, "success");
  assert.match(calls[0].url, /\/api\/pull$/);
  assert.equal(calls[0].body.name, "llama3.2:3b");

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "northstar-ollama-"));
  try {
    await fs.writeFile(
      path.join(dir, "llm-routes.json"),
      JSON.stringify([{ provider: "groq", model: "llama-3.1-8b", keyId: "k" }]),
    );
    const configured = await configureLocalModels({
      dataDir: dir,
      model: "llama3.2:3b",
    });
    assert.equal(configured.routes[0].provider, "ollama");
    assert.equal(configured.routes[0].model, "llama3.2:3b");
    assert.equal(configured.routes[1].provider, "groq");
    const taskRoutes = JSON.parse(
      await fs.readFile(path.join(dir, "llm-task-routes.json"), "utf8"),
    );
    assert.equal(taskRoutes.score.provider, "ollama");
    assert.equal(taskRoutes.parse.model, "llama3.2:3b");
    assert.equal(taskRoutes.classify.provider, "ollama");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
