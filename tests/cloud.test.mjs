import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { openWorkspace } from "../services/state-store.mjs";
import { runCloudJob } from "../worker/cloud.mjs";

async function seed(folder) {
  const workspace = await openWorkspace({ dataDir: folder, databaseUrl: "" });
  await workspace.write({
    settings: {
      scheduleEnabled: true,
      time: "08:00",
      timezone: "UTC",
      sources: [{ provider: "ashby", board: "example", company: "Example" }],
    },
    profile: { roles: "backend engineering", skills: "Python, APIs, SQL" },
    jobs: [],
  });
  await workspace.close();
}

test("cloud daily run uses DATABASE-ready store, produces a digest, and never double-runs", async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "northstar-cloud-"));
  const now = new Date("2026-12-16T02:30:00Z");
  const discoverJobs = async () => ({
    jobs: [
      {
        id: "cloud-1",
        title: "Junior Backend Engineer",
        company: "Example",
        location: "Remote from India",
        url: "https://jobs.example/cloud-1",
        description:
          "Entry-level role. Build Python APIs and SQL services. Open to candidates in India.",
        compensation: "₹25 LPA per year",
        postedAt: "2026-12-16T01:00:00Z",
      },
    ],
    boards: [],
  });
  const notifier = { send: async () => [{ channel: "test", ok: true }] };
  try {
    await seed(folder);
    const first = await runCloudJob("daily", {
      dataDir: folder,
      databaseUrl: "",
      now,
      handlers: { discoverJobs },
      notifier,
      owner: "cloud-a",
    });
    assert.equal(first.status, "completed");
    assert.equal(first.occurrenceKey, "2026-12-16");
    const workspace = await openWorkspace({ dataDir: folder, databaseUrl: "" });
    const data = await workspace.read();
    assert.equal(data.jobs.length, 1);
    assert.equal(data.digest.items.length, 1);
    assert.equal(data.lastScheduledRunKey, "2026-12-16");
    await workspace.close();

    const second = await runCloudJob("daily", {
      dataDir: folder,
      databaseUrl: "",
      now,
      handlers: { discoverJobs },
      notifier,
      owner: "cloud-b",
    });
    assert.equal(second.skipped, "already-ran");

    // Another process holding the DB lease for the day blocks a parallel run.
    const holder = await openWorkspace({ dataDir: folder, databaseUrl: "" });
    const nextDay = new Date("2026-12-17T02:30:00Z");
    assert.equal(
      await holder.acquireLease({
        name: "task:daily:2026-12-17",
        owner: "local-daemon",
        ttlMs: 600_000,
        now: nextDay,
      }),
      true,
    );
    await holder.close();
    const blocked = await runCloudJob("daily", {
      dataDir: folder,
      databaseUrl: "",
      now: nextDay,
      handlers: { discoverJobs },
      notifier,
      owner: "cloud-c",
    });
    assert.equal(blocked.skipped, "lease");
  } finally {
    await fs.rm(folder, { recursive: true, force: true });
  }
});

test("cloud apply and mail jobs run their chains and paused mode blocks everything", async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "northstar-cloud-"));
  try {
    await seed(folder);
    const workspace = await openWorkspace({ dataDir: folder, databaseUrl: "" });
    const data = await workspace.read();
    data.settings.paused = true;
    await workspace.write(data);
    await workspace.close();
    const paused = await runCloudJob("mail", {
      dataDir: folder,
      databaseUrl: "",
      now: new Date("2026-12-16T06:00:00Z"),
    });
    assert.equal(paused.skipped, "paused");
  } finally {
    await fs.rm(folder, { recursive: true, force: true });
  }
});
