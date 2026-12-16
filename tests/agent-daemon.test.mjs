import test from "node:test";
import assert from "node:assert/strict";
import { createTaskQueue } from "../agent/queue.mjs";
import { createDaemon } from "../agent/daemon.mjs";
import { DAILY_CHAIN } from "../agent/steps.mjs";

function memoryWorkspace(initial) {
  let data = initial;
  return {
    async read() {
      return data ? structuredClone(data) : null;
    },
    async write(next) {
      data = structuredClone(next);
    },
    snapshot() {
      return data;
    },
  };
}

function fixture() {
  let current = new Date("2026-12-16T08:01:00Z");
  const clock = () => current;
  const setClock = (value) => {
    current = new Date(value);
  };
  const workspace = memoryWorkspace({
    settings: {
      scheduleEnabled: true,
      time: "08:00",
      timezone: "UTC",
      frequency: "daily",
      sources: [{ provider: "ashby", board: "example", company: "Example" }],
      paused: false,
    },
    profile: { roles: "backend engineering", skills: "Python, APIs, SQL" },
    jobs: [],
  });
  const queue = createTaskQueue({ databasePath: ":memory:" });
  const messages = [];
  const notifier = {
    async send(message) {
      messages.push(message);
      return [{ channel: "test", ok: true }];
    },
  };
  const discoverJobs = async (boards) => {
    assert.deepEqual(boards.ashby, [{ slug: "example", company: "Example" }]);
    return {
      jobs: [
        {
          id: "job-1",
          title: "Junior Backend Engineer",
          company: "Example",
          location: "Remote from India",
          url: "https://jobs.example/1",
          description:
            "Entry-level role. Build Python APIs and SQL services. Open to candidates in India.",
          compensation: "₹25 LPA per year",
          postedAt: "2026-12-16T01:00:00Z",
        },
      ],
      boards: [],
    };
  };
  const daemon = createDaemon({
    workspace,
    queue,
    owner: "test-owner",
    notifier,
    clock,
    handlers: { discoverJobs, retryDelayMs: 0 },
  });
  return { daemon, workspace, queue, clock, setClock, messages, notifier };
}

test("daemon runs the full chain once, builds a digest and notifies", async () => {
  const f = fixture();
  try {
    const first = await f.daemon.tick();
    assert.ok(first.scheduled, "due daily run enqueued");
    assert.equal(first.scheduled.occurrenceKey, "2026-12-16");
    const processed = first.processed.map((item) => item.kind);
    assert.deepEqual(processed.slice(0, 9), [
      "fetch",
      "scan",
      "dedupe",
      "eligibility",
      "score",
      "digest",
      "notify",
      "prepare",
      "apply",
    ]);
    const data = f.workspace.snapshot();
    assert.equal(data.jobs.length, 1);
    assert.equal(data.jobs[0].status, "digested");
    assert.equal(data.jobs[0].band, "maybe");
    assert.equal(data.digest.items.length, 1);
    assert.equal(data.digest.items[0].fast, true);
    assert.equal(data.digest.items[0].mode, "manual");
    assert.ok(
      data.auditLog.some((entry) => entry.action === "digest_notified"),
    );
    assert.ok(data.lastScheduledRunAt);
    assert.ok(f.messages.some((m) => /daily digest/i.test(m.title)));
    assert.equal(
      f.queue.getStatus().counts.done,
      DAILY_CHAIN.length,
      "all chain tasks are idempotent and complete",
    );

    const second = await f.daemon.tick();
    assert.equal(second.scheduled, null);
    assert.equal(second.processed.length, 0);
    assert.equal(f.queue.getStatus().runs.length, 1);
  } finally {
    f.queue.close();
  }
});

test("daemon catches up a missed daily run after sleep and reports the gap", async () => {
  const f = fixture();
  try {
    await f.daemon.tick();
    // Simulate the computer sleeping until two days later at 10:30.
    f.setClock("2026-12-18T10:30:00Z");
    const result = await f.daemon.tick();
    assert.ok(result.scheduled);
    assert.equal(result.scheduled.occurrenceKey, "2026-12-18");
    assert.equal(result.scheduled.catchUp, true);
    assert.ok(f.messages.some((m) => /caught up/i.test(m.title)));
    const audit = f.workspace
      .snapshot()
      .auditLog.filter((entry) => entry.action === "daily_run_enqueued");
    assert.equal(audit.length, 2);
    assert.ok(audit[1].details.sleptMs > 24 * 3600_000);
  } finally {
    f.queue.close();
  }
});

test("paused agent does not schedule, and a second daemon holding the lease is skipped", async () => {
  const f = fixture();
  try {
    const data = f.workspace.snapshot();
    data.settings.paused = true;
    await f.workspace.write(data);
    const paused = await f.daemon.tick();
    assert.equal(paused.skipped, "paused");
    assert.equal(f.queue.getStatus().runs.length, 0);

    const resumed = f.workspace.snapshot();
    resumed.settings.paused = false;
    await f.workspace.write(resumed);
    const now = f.clock();
    assert.equal(
      f.queue.acquireLease({ name: "daemon", owner: "other", now }),
      true,
    );
    const blocked = await f.daemon.tick();
    assert.equal(blocked.skipped, "lease");
  } finally {
    f.queue.close();
  }
});

test("needs_help pauses a task, notifies the owner, and resumes with an answer", async () => {
  const f = fixture();
  try {
    const queue = f.queue;
    const workspace = memoryWorkspace({
      settings: { paused: true },
      jobs: [],
      profile: {},
    });
    let asked = false;
    const daemon = createDaemon({
      workspace,
      queue,
      owner: "helper",
      clock: f.clock,
      notifier: f.notifier,
      steps: {
        apply: async () => {
          if (!asked) {
            asked = true;
            return { needsHelp: { question: "What is your notice period?" } };
          }
          return { summary: { applied: 1 } };
        },
      },
    });
    const runId = queue.createRun({ kind: "manual" });
    const taskId = queue.enqueue({
      runId,
      kind: "apply",
      nextRunAt: f.clock().toISOString(),
    });
    const result = await daemon.tick();
    assert.equal(result.skipped, "paused");
    assert.equal(queue.getStatus().counts.needs_help, 1);
    assert.ok(f.messages.some((m) => /notice period/i.test(m.message)));
    queue.resumeTask({ taskId, answer: "30 days" });
    f.setClock(new Date(Date.now() + 60_000));
    await daemon.tick();
    assert.equal(queue.getStatus().counts.done, 1);
    assert.equal(queue.runInfo(runId).status, "completed");
  } finally {
    f.queue.close();
  }
});
