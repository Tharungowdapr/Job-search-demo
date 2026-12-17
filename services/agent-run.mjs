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
 * Enqueue a short chain (prepare -> apply) for the given jobs and start the
 * daemon. Returns the run id so the UI can mention it.
 */
export function queueApplicationWork({
  DATA_DIR,
  jobIds = [],
  applicationIds = [],
  kinds = ["prepare", "apply"],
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
        dryRun: true,
      },
    });
  } finally {
    queue.close();
  }
  spawnDaemon(DATA_DIR);
  return runId;
}

/**
 * Prepare approved applications and run the dry-run apply step immediately so
 * the Applications page shows real records as soon as the owner approves.
 * This step is local and fast; live browser submission stays owner-approved.
 */
export async function prepareAndApplyNow({
  DATA_DIR,
  readState,
  writeState,
  jobIds = [],
} = {}) {
  const workspace = {
    read: async () => readState(),
    write: async (data) => writeState(data),
  };
  const handlers = createApplyHandlers({
    workspace,
    dataDir: DATA_DIR,
    now: () => new Date(),
  });
  const prepared = await handlers.prepare({ payload: { jobIds } });
  const applied = await handlers.apply({});
  return {
    prepared: prepared?.summary || {},
    applied: applied?.summary || {},
    needsHelp: prepared?.needsHelp?.question || null,
  };
}
