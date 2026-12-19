import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer, request } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { hashPassword } from "../services/auth.mjs";
import { createWorkspaceStore } from "../storage/index.mjs";

test("mobile host signs in, approves one job and a batch, and reads status", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "northstar-mobile-"));
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  const host = "northstar.example.ts.net";
  const store = createWorkspaceStore({ dataDir: dir, databaseUrl: "", storageMode: "sqlite" });
  await store.init();
  await store.save({
    jobs: ["first", "second", "third"].map((id) => ({
      id, title: "Backend Engineer", company: id, status: "new",
      url: "https://boards.greenhouse.io/acme/jobs/" + (["first", "second", "third"].indexOf(id) + 100),
    })),
    applications: [{ id: "prior", company: "Prior", state: "submitted" }],
    profile: {}, settings: { paused: true, applyMode: "test" },
  });
  await store.close();
  const child = spawn(process.execPath, ["server.mjs"], {
    env: { ...process.env, PORT: String(port), NORTHSTAR_HOST: "127.0.0.1",
      DATABASE_URL: "", NORTHSTAR_STORAGE: "sqlite", NORTHSTAR_DATA_DIR: dir, NORTHSTAR_MOBILE_HOST: host,
      NORTHSTAR_PASSWORD_HASH: hashPassword("fixture password"), NORTHSTAR_TOTP_SECRET: "",
      SESSION_SECRET: "fixture-only-session-secret" },
    stdio: "ignore",
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const closed = once(child, "exit");
      child.kill();
      await closed;
    }
    await rm(dir, { recursive: true, force: true });
  });
  let cookie = "";
  let csrf = "";
  const call = (route, body) => new Promise((resolve, reject) => {
    const req = request({ hostname: "127.0.0.1", port, path: route,
      method: body ? "POST" : "GET",
      headers: { host, origin: "https://" + host, cookie,
        "x-northstar-csrf": csrf, "content-type": "application/json" } },
    (res) => {
      for (const value of res.headers["set-cookie"] || []) {
        const pair = value.split(";")[0];
        cookie = [cookie, pair].filter(Boolean).join("; ");
        if (pair.startsWith("northstar_csrf=")) csrf = pair.split("=")[1];
      }
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (part) => { text += part; });
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on("error", reject);
    req.end(body && JSON.stringify(body));
  });
  let shell;
  for (let attempt = 0; attempt < 50 && !shell; attempt++) {
    shell = await call("/mobile").catch(() => null);
    if (!shell) await delay(150);
  }
  assert.equal(shell?.status, 200);
  assert.match(shell.text, /mobile.webmanifest/);
  assert.equal(JSON.parse((await call("/mobile.webmanifest")).text).display, "standalone");
  assert.equal((await call("/web/mobile-sw.js")).headers["service-worker-allowed"], "/mobile");
  assert.equal((await call("/api/mobile/overview")).status, 401);
  assert.equal((await call("/api/auth/login", { password: "fixture password" })).status, 200);
  assert.equal((await call("/api/data")).status, 404);
  for (const jobIds of [["first"], ["second", "third"]]) {
    const result = await call("/api/jobs/decide", { jobIds, decision: "approve" });
    assert.equal(result.status, 200, result.text);
    assert.deepEqual(JSON.parse(result.text).updated, jobIds);
  }
  const overview = JSON.parse((await call("/api/mobile/overview")).text);
  assert.equal(overview.jobs.filter((job) => job.status === "approved").length, 3);
  assert.equal(overview.applications.filter((app) => app.state === "submitted").length, 1);
});
