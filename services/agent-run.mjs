// Queue short application-focused agent work and start the daemon once so it
// runs right away instead of waiting for the next scheduled tick.
import path from "node:path";
import { spawn } from "node:child_process";
import { createTaskQueue } from "../agent/queue.mjs";
import { createApplyHandlers } from "../apply/runner.mjs";

export function spawnDaemon(DATA_DIR) {
  try {
    const root = path.resolve(DATA_DIR, "..");
    const child = spawn(
      process.execPath,
      [path.join(root, "agent", "daemon.mjs"), "--once"],
      { cwd: root, detached: true, stdio: "ignore", windowsHide: true },
    );
    child.on("error", () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

/**
 * Queue preparation for the given jobs and start the daemon. Sending is a
 * separate, per-application action after the real employer form is reviewed.
 */
export function queueApplicationWork({
  DATA_DIR,
  jobIds = [],
  applicationIds = [],
  kinds = ["prepare"],
  payload = {},
} = {}) {
  const queue = createTaskQueue({
    databasePath: path.join(DATA_DIR, "agent.db"),
  });
  let runId;
  try {
    runId = queue.createRun({ kind: "application" });
    queue.enqueueChain({
      runId,
      kinds,
      payload: {
        ...payload,
        jobIds: jobIds.map(String).slice(0, 100),
        applicationIds: applicationIds.map(String).slice(0, 100),
      },
    });
  } finally {
    queue.close();
  }
  spawnDaemon(DATA_DIR);
  return runId;
}

/**
 * Prepare approved applications for review. The user must inspect the real
 * employer form and explicitly confirm each application before it can send.
 */
export async function prepareAndApplyNow({
  DATA_DIR,
  readState,
  writeState,
  jobIds = [],
  notify = null,
} = {}) {
  if (!jobIds.length)
    throw new Error("Application work requires explicit job IDs.");
  const workspace = {
    read: async () => readState(),
    write: async (data) => writeState(data),
  };
  const handlers = createApplyHandlers({
    workspace,
    dataDir: DATA_DIR,
    now: () => new Date(),
    notify,
  });
  const prepared = await handlers.prepare({ payload: { jobIds } });
  return {
    prepared: prepared?.summary || {},
    applied: { skipped: "awaiting-application-review" },
    needsHelp: prepared?.needsHelp?.question || null,
  };
}
