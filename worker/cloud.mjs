import path from "node:path";
import { pathToFileURL } from "node:url";
import { openWorkspace } from "../services/state-store.mjs";
import { createTaskQueue } from "../agent/queue.mjs";
import { createSteps, DAILY_CHAIN } from "../agent/steps.mjs";
import { createDaemon, logEvent } from "../agent/daemon.mjs";
import { createNotifier } from "../notify/index.mjs";
import { appendAudit } from "../core/audit.mjs";
import { zonedParts } from "../services/scheduler.mjs";
import { discoverJobs, removeDeadBoards } from "../sources.mjs";
import { createApplyHandlers } from "../apply/runner.mjs";

export const CLOUD_CHAINS = Object.freeze({
  daily: DAILY_CHAIN,
  apply: ["prepare", "apply", "followups"],
  mail: ["mail-sync", "followups"],
});

export function occurrenceKeyFor(kind, now, timezone = "UTC") {
  const parts = zonedParts(now, timezone);
  return kind === "daily" ? parts.key : `${kind}-${parts.key}`;
}

/**
 * Cloud entrypoint (same pipeline as local daemon). Uses DATABASE_URL/Neon.
 * A DB lease plus lastScheduledRunKey ensure local + cloud never double-run.
 */
export async function runCloudJob(
  kind = "daily",
  {
    dataDir = path.resolve("data"),
    databaseUrl = process.env.DATABASE_URL,
    now = new Date(),
    handlers = {},
    notifier = null,
    owner = `cloud-${process.env.GITHUB_RUN_ID || process.pid}`,
  } = {},
) {
  if (!CLOUD_CHAINS[kind]) throw new Error(`Unknown cloud job: ${kind}`);
  const workspace = await openWorkspace({ dataDir, databaseUrl });
  const queue = createTaskQueue({ databasePath: ":memory:" });
  let leaseName = null;
  try {
    const data = await workspace.read();
    if (!data) return { skipped: "no-workspace" };
    if (data.settings?.paused)
      return { skipped: "paused", reason: "Global pause is on." };
    const key = occurrenceKeyFor(kind, now, data.settings?.timezone || "UTC");
    if (kind === "daily" && data.lastScheduledRunKey === key)
      return { skipped: "already-ran", occurrenceKey: key };
    leaseName = `task:${kind}:${key}`;
    const acquired = await workspace.acquireLease({
      name: leaseName,
      owner,
      ttlMs: 15 * 60_000,
      now,
    });
    if (!acquired) return { skipped: "lease", occurrenceKey: key };
    const settings = data.settings?.notifications || {};
    const send = notifier || createNotifier({ settings, now: () => now });
    const applyHandlers = createApplyHandlers({
      workspace,
      dataDir,
      now: () => now,
    });
    const mergedHandlers = {
      prepare: applyHandlers.prepare,
      apply: applyHandlers.apply,
      ...handlers,
    };
    const steps = createSteps({
      workspace,
      discoverJobs: mergedHandlers.discoverJobs || discoverJobs,
      removeDeadBoards,
      notifier: send,
      handlers: mergedHandlers,
      now: () => now,
    });
    const daemon = createDaemon({
      workspace,
      queue,
      owner,
      clock: () => now,
      notifier: send,
      steps,
      handlers: mergedHandlers,
    });
    const runId = queue.createRun({
      kind,
      occurrenceKey: key,
      at: now.toISOString(),
    });
    queue.enqueueChain({
      runId,
      kinds: CLOUD_CHAINS[kind],
      payload: { cloud: true, occurrenceKey: key },
      at: now.toISOString(),
    });
    const processed = await daemon.runDueTasks(now);
    const info = queue.runInfo(runId);
    const summary = JSON.parse(info?.summary_json || "{}");
    const current = await workspace.read();
    if (current) {
      if (kind === "daily") {
        current.lastScheduledRunAt = now.toISOString();
        current.lastScheduledRunKey = key;
        current.lastScheduledRunStatus = info?.status || "completed";
      }
      appendAudit(
        current,
        {
          actor: "cloud",
          action: `cloud_${kind}_run`,
          entityType: "run",
          entityId: runId,
          details: { status: info?.status, summary },
        },
        now.toISOString(),
      );
      await workspace.write(current);
    }
    return {
      runId,
      kind,
      occurrenceKey: key,
      status: info?.status,
      summary,
      processed,
    };
  } finally {
    if (leaseName) await workspace.releaseLease({ name: leaseName, owner });
    await queue.close();
    await workspace.close();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  const kind = process.argv[2] || "daily";
  runCloudJob(kind)
    .then((result) => {
      logEvent("info", `cloud_${kind}_complete`, result);
      if (result.status === "completed_with_errors") process.exitCode = 1;
    })
    .catch((error) => {
      logEvent("error", `cloud_${kind}_failed`, { message: error.message });
      process.exitCode = 1;
    });
}
