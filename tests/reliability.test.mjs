import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  ADAPTER_SPECS,
  extractFixtureFields,
  runAdapterSelfTest,
} from "../apply/adapter-health.mjs";
import { createTaskQueue } from "../agent/queue.mjs";
import { formatDoctorReport, runDoctor } from "../scripts/doctor.mjs";

test("adapter self-test passes all fixtures and live probes", async () => {
  const result = await runAdapterSelfTest({
    fixturesDir: path.resolve("fixtures/adapters"),
    fetchImpl: async () => ({ status: 200, ok: true }),
    now: new Date("2026-12-16T10:00:00Z"),
  });
  assert.equal(result.allGreen, true);
  assert.equal(result.statuses.length, ADAPTER_SPECS.length);
  assert.ok(
    result.statuses.every((item) => item.status === "green" && !item.disabled),
  );
  assert.deepEqual(result.notifications, []);
  assert.ok(
    extractFixtureFields("<input name='email' type='email' required>")[0]
      .required,
  );
});

test("adapter fixture failure turns the dashboard red and disables the adapter with a notification", async () => {
  const broken = {
    greenhouse: "<form><input name='first_name'><input name='email'></form>",
  };
  // Read the real fixtures for others, override greenhouse with a broken one.
  const fixtures = {};
  for (const spec of ADAPTER_SPECS) {
    fixtures[spec.name] =
      spec.name === "greenhouse"
        ? broken.greenhouse
        : await fs.readFile(
            path.join("fixtures/adapters", spec.fixture),
            "utf8",
          );
  }
  const data = { settings: { disabledAdapters: [] }, notifications: [] };
  const result = await runAdapterSelfTest({
    fixtures,
    fetchImpl: async () => ({ status: 200, ok: true }),
    settings: data.settings,
    data,
    now: new Date("2026-12-16T10:00:00Z"),
  });
  assert.equal(result.allGreen, false);
  const greenhouse = result.statuses.find(
    (item) => item.adapter === "greenhouse",
  );
  assert.equal(greenhouse.status, "red");
  assert.equal(greenhouse.disabled, true);
  assert.ok(
    greenhouse.reasons.some((reason) => /Fixture mapping failed/.test(reason)),
  );
  assert.deepEqual(result.disabledAdapters, ["greenhouse"]);
  assert.equal(result.notifications.length, 1);
  assert.equal(result.notifications[0].kind, "adapter_disabled");
  assert.equal(result.notifications[0].adapter, "greenhouse");
  assert.match(result.notifications[0].message, /greenhouse disabled/);
  assert.deepEqual(data.settings.disabledAdapters, ["greenhouse"]);
  assert.equal(data.notifications.length, 1);
  assert.equal(data.adapterHealth.statuses.length, ADAPTER_SPECS.length);

  // Healthy run keeps it enabled/amber but does not duplicate notification:
  const stillBroken = await runAdapterSelfTest({
    fixtures,
    fetchImpl: async () => ({ status: 200, ok: true }),
    settings: { disabledAdapters: ["greenhouse"] },
    data,
    now: new Date("2026-12-17T10:00:00Z"),
  });
  assert.equal(stillBroken.notifications.length, 0);
  assert.ok(stillBroken.disabledAdapters.includes("greenhouse"));
});

test("queue retries with backoff, dead-letters exhausted tasks, supports retry, discard and timings", async () => {
  const queue = createTaskQueue({ databasePath: ":memory:" });
  try {
    const t0 = new Date("2026-12-16T10:00:00Z");
    const runId = queue.createRun({
      kind: "daily",
      occurrenceKey: "2026-12-16",
      at: t0.toISOString(),
    });
    const [firstId] = queue.enqueueChain({
      runId,
      kinds: ["fetch"],
      at: t0.toISOString(),
    });
    const first = queue.claimNext({ owner: "worker-1", now: t0 });
    assert.equal(first.id, firstId);
    assert.equal(first.kind, "fetch");
    const failOne = queue.fail({
      taskId: first.id,
      error: "network down",
      retryDelayMs: 60_000,
      now: new Date(t0.getTime() + 5_000),
    });
    assert.equal(failOne.retry, true);
    // Backoff pushed next_run_at by attempts*delay.
    const afterRetry = new Date(t0.getTime() + 66_000);
    assert.equal(
      queue.claimNext({
        owner: "worker-1",
        now: new Date(afterRetry.getTime() - 3000),
      }),
      null,
    );
    const second = queue.claimNext({ owner: "worker-1", now: afterRetry });
    assert.equal(second.id, first.id);
    const failTwo = queue.fail({
      taskId: first.id,
      error: "still down",
      now: new Date(afterRetry.getTime() + 3_000),
    });
    assert.equal(failTwo.retry, false);
    const dead = queue.deadLetters();
    assert.equal(dead.length, 1);
    assert.equal(dead[0].id, first.id);
    assert.equal(dead[0].last_error, "still down");
    assert.equal(typeof dead[0].duration_ms, "number");
    assert.ok(dead[0].duration_ms > 0);

    // Retry moves it back to pending with attempts reset; complete records timing.
    assert.equal(
      queue.retryDeadLetter({
        taskId: first.id,
        now: new Date("2026-12-16T09:00:00Z"),
      }),
      true,
    );
    assert.equal(queue.deadLetters().length, 0);
    const third = queue.claimNext({
      owner: "worker-1",
      now: new Date("2026-12-16T11:00:01Z"),
    });
    assert.equal(third.id, first.id);
    assert.equal(third.attempts, 1);
    queue.complete({
      taskId: first.id,
      summary: {},
      now: new Date("2026-12-16T11:00:04Z"),
    });
    const timings = queue.taskTimings(runId);
    const doneTask = timings.find((task) => task.id === first.id);
    assert.equal(doneTask.status, "done");
    assert.equal(doneTask.duration_ms, 3000);

    // Discard removes a dead-letter task from the active queue.
    queue.enqueue({
      runId,
      kind: "score",
      position: 2,
      nextRunAt: "2026-12-16T12:00:00.000Z",
    });
    const next = queue.claimNext({
      owner: "worker-1",
      now: new Date("2026-12-16T12:00:05Z"),
    });
    assert.equal(next.kind, "score");
    queue.fail({
      taskId: next.id,
      error: "bad input",
      now: new Date("2026-12-16T12:00:06Z"),
    });
    const retryClaim = queue.claimNext({
      owner: "worker-1",
      now: new Date("2026-12-16T12:05:00Z"),
    });
    assert.equal(retryClaim.id, next.id);
    queue.fail({
      taskId: retryClaim.id,
      error: "bad input",
      now: new Date("2026-12-16T12:05:01Z"),
    });
    assert.equal(queue.deadLetters().length, 1);
    assert.equal(queue.discardDeadLetter({ taskId: next.id }), true);
    assert.equal(queue.deadLetters().length, 0);
    assert.ok(queue.runHistory(5).some((item) => item.id === runId));
  } finally {
    queue.close();
  }
});

test("doctor reports checks and passes with mocked healthy services", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "northstar-doctor-"));
  const report = await runDoctor({
    env: {
      NTFY_TOPIC: "northstar-test",
      GMAIL_CLIENT_ID: "client-id.apps.googleusercontent.com",
      LOCALAPPDATA: tempDir,
    },
    dataDir: tempDir,
    fetchImpl: async (url) => {
      if (String(url).includes("11434"))
        return {
          ok: true,
          json: async () => ({ models: [{ name: "llama3.2:3b" }] }),
        };
      return { ok: true, status: 200, json: async () => [] };
    },
    statfsImpl: () => ({ bavail: 10_000_000, bsize: 4096 }),
    nodeVersion: "22.11.0",
    now: new Date("2026-12-16T10:00:00Z"),
  });
  const names = report.checks.map((check) => check.name);
  for (const name of [
    "node",
    "ollama",
    "playwright",
    "google",
    "ntfy",
    "disk",
    "database",
    "clock",
  ])
    assert.ok(names.includes(name), `missing check ${name}`);
  assert.equal(
    report.checks.find((check) => check.name === "node").status,
    "ok",
  );
  assert.equal(
    report.checks.find((check) => check.name === "ollama").status,
    "ok",
  );
  assert.equal(
    report.checks.find((check) => check.name === "ntfy").status,
    "ok",
  );
  assert.equal(
    report.checks.find((check) => check.name === "database").status,
    "ok",
  );
  assert.equal(report.ok, true, JSON.stringify(report.checks));
  const text = formatDoctorReport(report);
  assert.match(text, /Northstar doctor/);
  assert.match(text, /\[OK  \] node/);
  assert.match(text, /Result: ready\./);

  const bad = await runDoctor({
    env: {},
    dataDir: tempDir,
    fetchImpl: async () => {
      throw new Error("offline");
    },
    statfsImpl: () => ({ bavail: 1, bsize: 1024 }),
    nodeVersion: "20.1.0",
  });
  assert.equal(bad.ok, false);
  assert.equal(
    bad.checks.find((check) => check.name === "node").status,
    "fail",
  );
  assert.equal(
    bad.checks.find((check) => check.name === "disk").status,
    "fail",
  );
  assert.equal(
    bad.checks.find((check) => check.name === "ollama").status,
    "warn",
  );
  assert.match(formatDoctorReport(bad), /Result: fix FAIL items/);
  await fs.rm(tempDir, { recursive: true, force: true });
});
