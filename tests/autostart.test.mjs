import test from "node:test";
import assert from "node:assert/strict";
import { createAutostart } from "../services/autostart.mjs";

function mockRunner(responses) {
  const calls = [];
  const fn = async (command, args) => {
    calls.push({ command, args });
    const key = args[0];
    return responses[key] || { ok: false, stdout: "", stderr: "not found" };
  };
  fn.calls = calls;
  return fn;
}

test("autostart status disabled when task missing", async () => {
  const runner = mockRunner({});
  const a = createAutostart({ platform: "win32", root: "C:/app", runner });
  const s = await a.status();
  assert.equal(s.enabled, false);
  assert.equal(s.status, "disabled");
});

test("autostart enable calls schtasks create", async () => {
  const runner = mockRunner({
    "/Create": { ok: true, stdout: "", stderr: "" },
  });
  const a = createAutostart({ platform: "win32", root: "C:/app", runner });
  const r = await a.enable();
  assert.equal(r.ok, true);
  assert.equal(runner.calls[0].command, "schtasks");
  assert.ok(runner.calls[0].args.includes("/Create"));
});

test("autostart status needs repair when task points elsewhere", async () => {
  const runner = mockRunner({
    "/Query": {
      ok: true,
      stdout: "Task To Run: C:\\old\\agent\\daemon.mjs\nLast Result: 0\n",
      stderr: "",
    },
  });
  const a = createAutostart({
    platform: "win32",
    root: "C:/new",
    nodePath: "C:/node/node.exe",
    runner,
  });
  const s = await a.status();
  assert.equal(s.enabled, true);
  assert.equal(s.needsRepair, true);
  assert.equal(s.status, "needs_repair");
});

test("autostart disable calls schtasks delete", async () => {
  const runner = mockRunner({
    "/Delete": { ok: true, stdout: "", stderr: "" },
  });
  const a = createAutostart({ platform: "win32", root: "C:/app", runner });
  const r = await a.disable();
  assert.equal(r.ok, true);
  assert.ok(runner.calls[0].args.includes("/Delete"));
});
