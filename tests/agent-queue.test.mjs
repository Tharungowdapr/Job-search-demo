import test from "node:test";
import assert from "node:assert/strict";
import { createTaskQueue } from "../agent/queue.mjs";

test("queue lease prevents double claim and recovers expired leases", () => {
  const queue = createTaskQueue({ databasePath: ":memory:" });
  try {
    const runId = queue.createRun({
      kind: "daily",
      occurrenceKey: "2026-12-16",
    });
    queue.enqueueChain({
      runId,
      kinds: ["fetch", "score"],
      at: "2026-12-16T07:59:00Z",
    });
    const now = new Date("2026-12-16T08:00:00Z");
    const first = queue.claimNext({ owner: "a", now, leaseMs: 60_000 });
    assert.equal(first.kind, "fetch");
    const sameTime = queue.claimNext({ owner: "b", now, leaseMs: 60_000 });
    assert.equal(sameTime.kind, "score");
    assert.equal(queue.claimNext({ owner: "b", now, leaseMs: 60_000 }), null);

    // Lease expires while task still running: another owner can retry it.
    const later = new Date("2026-12-16T08:02:00Z");
    const recovered = queue.releaseExpired(later);
    assert.equal(recovered, 2);
    const reclaimed = queue.claimNext({ owner: "b", now: later });
    assert.ok(reclaimed);
    assert.equal(reclaimed.attempts, 2);
  } finally {
    queue.close();
  }
});

test("queue retries failed tasks up to max attempts, then needs_help resumes", () => {
  const queue = createTaskQueue({ databasePath: ":memory:" });
  try {
    const runId = queue.createRun({ kind: "daily", occurrenceKey: "k" });
    const id = queue.enqueue({
      runId,
      kind: "fetch",
      maxAttempts: 2,
      nextRunAt: "2026-12-16T07:59:00Z",
    });
    const now = new Date("2026-12-16T08:00:00Z");
    let task = queue.claimNext({ owner: "a", now });
    assert.equal(task.id, id);
    const retry = queue.fail({
      taskId: id,
      error: "boom",
      now,
      retryDelayMs: 0,
    });
    assert.equal(retry.retry, true);
    task = queue.claimNext({ owner: "a", now: new Date(now.getTime() + 1000) });
    assert.equal(task.attempts, 2);
    const final = queue.fail({
      taskId: id,
      error: "boom again",
      now: new Date(now.getTime() + 2000),
    });
    assert.equal(final.retry, false);
    assert.equal(queue.runInfo(runId).status, "completed_with_errors");

    const helpRun = queue.createRun({ kind: "manual" });
    const helpTask = queue.enqueue({
      runId: helpRun,
      kind: "apply",
      nextRunAt: "2026-12-16T07:59:00Z",
    });
    queue.claimNext({ owner: "a", now });
    queue.needsHelp({
      taskId: helpTask,
      question: "What is your notice period?",
      now,
    });
    assert.equal(queue.getStatus().counts.needs_help, 1);
    assert.equal(queue.runInfo(helpRun).status, "running");
    assert.equal(
      queue.resumeTask({
        taskId: helpTask,
        answer: "30 days",
        now: new Date("2026-12-16T08:30:00Z"),
      }),
      true,
    );
    const resumed = queue.claimNext({
      owner: "a",
      now: new Date("2026-12-16T09:00:00Z"),
    });
    assert.equal(resumed.id, helpTask);
    assert.match(resumed.payload_json, /30 days/);
  } finally {
    queue.close();
  }
});

test("queue leases and run occurrence tracking stop concurrent daemons", () => {
  const queue = createTaskQueue({ databasePath: ":memory:" });
  try {
    const now = new Date("2026-12-16T08:00:00Z");
    assert.equal(
      queue.acquireLease({ name: "daemon", owner: "one", ttlMs: 60_000, now }),
      true,
    );
    assert.equal(
      queue.acquireLease({ name: "daemon", owner: "two", ttlMs: 60_000, now }),
      false,
    );
    assert.equal(
      queue.acquireLease({
        name: "daemon",
        owner: "two",
        ttlMs: 60_000,
        now: new Date(now.getTime() + 61_000),
      }),
      true,
    );
    queue.createRun({ kind: "daily", occurrenceKey: "2026-12-16" });
    assert.equal(queue.hasRunOccurrence("daily", "2026-12-16"), true);
    assert.equal(queue.hasRunOccurrence("daily", "2026-12-17"), false);
  } finally {
    queue.close();
  }
});
