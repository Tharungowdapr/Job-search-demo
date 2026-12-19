import test from "node:test";
import assert from "node:assert/strict";
import { buildTaskCaller } from "../llm/task-call.mjs";

function fakeRouter(calls) {
  return {
    async call(route) {
      calls.push(route.provider);
      return { text: `from-${route.provider}`, usage: {} };
    },
    async completeJson(route) {
      calls.push(route.provider);
      return { value: { ok: route.provider }, usage: {} };
    },
  };
}

const ROUTES = [
  { provider: "groq", model: "llama-3.1-8b-instant", keyId: "k1" },
  { provider: "ollama", model: "qwen2.5:7b" },
];

test("privacy mode on: private task uses only the local or private route", async () => {
  const calls = [];
  const caller = buildTaskCaller({
    modelRouter: fakeRouter(calls),
    routes: ROUTES,
    settings: { aiChoice: "keys", privacyMode: "local_only" },
  });
  const text = await caller.text("outreach", { prompt: "write", pii: true });
  assert.equal(text, "from-ollama");
  assert.deepEqual(calls, ["ollama"]);
  calls.length = 0;
  const json = await caller.json("score", { prompt: "score", pii: true });
  assert.deepEqual(json, { ok: "ollama" });
  assert.deepEqual(calls, ["ollama"]);
});

test("privacy mode on: non-private task still uses hosted routes", async () => {
  const calls = [];
  const caller = buildTaskCaller({
    modelRouter: fakeRouter(calls),
    routes: ROUTES,
    settings: { aiChoice: "keys", privacyMode: "local_only" },
  });
  const text = await caller.text("cover_letter", { prompt: "write" });
  assert.equal(text, "from-groq");
  assert.deepEqual(calls, ["groq"]);
});

test("privacy mode on without any private route gives a clear error", async () => {
  const calls = [];
  const caller = buildTaskCaller({
    modelRouter: fakeRouter(calls),
    routes: [ROUTES[0], { provider: "gemini", model: "gemini-2.0-flash", keyId: "k2" }],
    settings: { aiChoice: "keys", privacyMode: "local_only" },
  });
  await assert.rejects(
    () => caller.text("outreach", { prompt: "write", pii: true }),
    /Privacy mode is on/,
  );
  assert.deepEqual(calls, []);
});

test("default settings (no privacy mode) allow hosted providers for private tasks", async () => {
  const calls = [];
  const caller = buildTaskCaller({
    modelRouter: fakeRouter(calls),
    routes: ROUTES,
    settings: { aiChoice: "keys" },
  });
  const text = await caller.text("outreach", { prompt: "write", pii: true });
  assert.equal(text, "from-groq");
  assert.deepEqual(calls, ["groq"]);
});
