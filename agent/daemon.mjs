import os from "node:os";
import { loadEnv } from "../config/load-env.mjs";
loadEnv();
import path from "node:path";
import { pathToFileURL } from "node:url";
import { openWorkspace } from "../services/state-store.mjs";
import { createTaskQueue } from "./queue.mjs";
import { createSteps, DAILY_CHAIN } from "./steps.mjs";
import { computeDue, zonedParts } from "../services/scheduler.mjs";
import { createNotifier } from "../notify/index.mjs";
import { appendAudit } from "../core/audit.mjs";
import { discoverJobs, removeDeadBoards } from "../sources.mjs";
import { createApplyHandlers } from "../apply/runner.mjs";
import { backupWorkspace } from "../services/backups.mjs";
import { createSecretVault } from "../llm/vault.mjs";
import { createModelRouter } from "../llm/router.mjs";
import { readStoredGoogle, syncGmail } from "../services/gmail-sync.mjs";
import {
  getGoogleConfig,
  getNotificationsConfig,
} from "../services/app-secrets.mjs";

export function logEvent(level, event, details = {}) {
  process.stdout.write(
    `${JSON.stringify({ time: new Date().toISOString(), level, event, ...details })}\n`,
  );
}

async function defaultScanProviders({ data, now }) {
  const { createRegistry } = await import("../sources/registry.mjs");
  const { runScan } = await import("../sources/scanner.mjs");
  const { loadCatalogEntries } = await import("../scripts/scan.mjs");
  const registry = await createRegistry({ settings: data.settings || {} });
  try {
    const entriesByProvider = await loadCatalogEntries();
    for (const provider of registry.providers) {
      if (!entriesByProvider[provider.id]?.length)
        entriesByProvider[provider.id] = [{ provider: provider.id }];
    }
    // Sample across providers so one daily run stays polite and bounded.
    const limit = Math.min(
      200,
      Math.max(10, Number(data.settings?.scanLimit) || 100),
    );
    const sampled = {};
    const providerIds = Object.keys(entriesByProvider);
    let taken = 0;
    let index = 0;
    while (taken < limit) {
      let progressed = false;
      for (const id of providerIds) {
        const list = entriesByProvider[id] || [];
        if (index < list.length && taken < limit) {
          sampled[id] = sampled[id] || [];
          sampled[id].push(list[index]);
          taken += 1;
          progressed = true;
        }
      }
      if (!progressed) break;
      index += 1;
    }
    for (const id of providerIds) entriesByProvider[id] = sampled[id] || [];
    const scanResult = await runScan({
      registry,
      data,
      profile: data.structuredProfile || data.profile || null,
      entriesByProvider,
      now,
      sinceDays: Number(data.settings?.scanSinceDays) || 7,
    });
    const { runPostScan } = await import("../core/review.mjs");
    const post = runPostScan(data, { now });
    scanResult.summary.postScan = post;
    return scanResult;
  } finally {
    registry.close();
  }
}

export function createDaemon({
  workspace,
  queue,
  owner = `${os.hostname()}-${process.pid}`,
  steps,
  notifier = null,
  clock = () => new Date(),
  leaseMs = 90_000,
  backupDir = null,
  handlers = {},
  log = () => {},
  dataDir = null,
  modelRouter = null,
} = {}) {
  const stepMap =
    steps ||
    createSteps({
      workspace,
      dataDir,
      discoverJobs: handlers.discoverJobs || discoverJobs,
      removeDeadBoards,
      scanProviders: handlers.scanProviders || defaultScanProviders,
      notifier,
      handlers,
      modelRouter,
      now: clock,
    });

  async function recordAudit(entry) {
    const data = await workspace.read();
    if (!data) return;
    appendAudit(data, entry, clock().toISOString());
    await workspace.write(data);
  }

  async function finalizeRunIfDone(runId, now) {
    const run = queue.runInfo(runId);
    if (!run) return;
    if (!["completed", "completed_with_errors"].includes(run.status)) return;
    if (run.kind !== "daily") return;
    const data = await workspace.read();
    if (!data) return;
    data.lastScheduledRunAt = now.toISOString();
    data.lastScheduledRunKey = run.occurrence_key;
    data.lastScheduledRunStatus = run.status;
    if (run.status === "completed_with_errors") {
      data.lastScheduledRunError = run.error || "One or more steps failed";
    } else {
      data.lastScheduledRunError = null;
    }
    await workspace.write(data);
    if (typeof workspace.releaseLease === "function" && run.occurrence_key)
      await workspace.releaseLease({
        name: `task:daily:${run.occurrence_key}`,
        owner,
      });
  }

  async function runDueTasks(now) {
    const processed = [];
    for (let i = 0; i < 50; i += 1) {
      const task = queue.claimNext({ owner, now, leaseMs });
      if (!task) break;
      let payload = {};
      try {
        payload = JSON.parse(task.payload_json || "{}");
      } catch {
        payload = {};
      }
      const fn = stepMap[task.kind];
      if (!fn) {
        queue.fail({
          taskId: task.id,
          error: new Error(`Unknown task kind: ${task.kind}`),
          now,
          retryDelayMs: 0,
        });
        processed.push({ kind: task.kind, status: "failed" });
        continue;
      }
      try {
        const result = (await fn({ task, payload })) || { summary: {} };
        if (result.needsHelp) {
          const question =
            typeof result.needsHelp === "string"
              ? result.needsHelp
              : result.needsHelp.question || "Owner input needed";
          queue.needsHelp({ taskId: task.id, question, now });
          let suggested = null;
          try {
            const data = await workspace.read();
            const { suggestAnswer } = await import("../core/answer-bank.mjs");
            suggested = suggestAnswer(question, data || {});
          } catch {
            suggested = null;
          }
          if (notifier)
            await notifier.send({
              title: "Northstar needs help",
              message: suggested?.answer
                ? `${question}\nSuggested: ${suggested.answer}`
                : question,
              priority: 4,
              force: true,
              actions: [
                {
                  label: "Answer",
                  url: `${process.env.PUBLIC_URL || `http://127.0.0.1:${process.env.PORT || 8765}`}/#needs-help`,
                },
              ],
            });
          await recordAudit({
            actor: "agent",
            action: "task_needs_help",
            entityType: "task",
            entityId: task.id,
            details: { kind: task.kind, question },
          });
          processed.push({ kind: task.kind, status: "needs_help" });
          continue;
        }
        queue.complete({ taskId: task.id, summary: result.summary || {}, now });
        await finalizeRunIfDone(task.run_id, now);
        processed.push({
          kind: task.kind,
          status: "done",
          summary: result.summary,
        });
      } catch (error) {
        const failed = queue.fail({
          taskId: task.id,
          error,
          now,
          retryDelayMs: handlers.retryDelayMs ?? 60_000,
        });
        await recordAudit({
          actor: "agent",
          action: "task_failed",
          entityType: "task",
          entityId: task.id,
          details: {
            kind: task.kind,
            error: error.message,
            retry: failed?.retry,
          },
        });
        if (failed && !failed.retry && notifier)
          await notifier.send({
            title: "Northstar task failed",
            message: `${task.kind}: ${error.message}`.slice(0, 180),
            priority: 4,
            force: true,
          });
        await finalizeRunIfDone(task.run_id, now);
        processed.push({
          kind: task.kind,
          status: failed?.retry ? "retry" : "failed",
        });
      }
    }
    return processed;
  }

  async function tick() {
    const now = clock();
    if (!queue.acquireLease({ name: "daemon", owner, ttlMs: leaseMs, now }))
      return { skipped: "lease" };
    try {
      const lastSeenRaw = queue.kvGet("lastSeenAt");
      queue.kvSet("lastSeenAt", now.toISOString());
      const data = await workspace.read();
      if (!data) return { skipped: "no-workspace" };
      if (backupDir) {
        const dayKey = now.toISOString().slice(0, 10);
        if (queue.kvGet("lastBackupDate") !== dayKey) {
          try {
            await backupWorkspace({ dataDir: backupDir, data, now });
            queue.kvSet("lastBackupDate", dayKey);
          } catch (error) {
            log("error", "backup_failed", { message: error.message });
          }
        }
      }
      if (data.settings?.paused) {
        await runDueTasks(now);
        return { skipped: "paused" };
      }
      let scheduled = null;
      const due = computeDue({
        settings: data.settings || {},
        now,
        lastRunAt: data.lastScheduledRunAt || null,
        lastSeenAt: lastSeenRaw ? new Date(lastSeenRaw) : null,
      });
      const sharedOk =
        due.due && !queue.hasRunOccurrence("daily", due.occurrenceKey)
          ? typeof workspace.acquireLease === "function"
            ? await workspace.acquireLease({
                name: `task:daily:${due.occurrenceKey}`,
                owner,
                ttlMs: Math.max(leaseMs * 10, 900_000),
                now,
              })
            : true
          : false;
      if (
        due.due &&
        !queue.hasRunOccurrence("daily", due.occurrenceKey) &&
        sharedOk
      ) {
        const runId = queue.createRun({
          kind: "daily",
          occurrenceKey: due.occurrenceKey,
          at: now.toISOString(),
        });
        queue.enqueueChain({
          runId,
          kinds: DAILY_CHAIN,
          payload: { occurrenceKey: due.occurrenceKey, catchUp: due.catchUp },
          at: now.toISOString(),
        });
        scheduled = {
          runId,
          occurrenceKey: due.occurrenceKey,
          catchUp: due.catchUp,
        };
        const sleepGap = due.sleptMs > 5 * 60_000;
        if (sleepGap)
          log("info", "sleep_gap_detected", {
            sleptMinutes: Math.round(due.sleptMs / 60_000),
          });
        if (notifier && (sleepGap || due.catchUp))
          await notifier.send({
            title: "Northstar caught up",
            message: `Ran the missed daily job (${due.occurrenceKey}).${sleepGap ? " The computer was asleep." : ""}`,
            force: Boolean(sleepGap),
            skipQuietHours: true,
          });
        await recordAudit({
          actor: "agent",
          action: "daily_run_enqueued",
          entityType: "run",
          entityId: runId,
          details: {
            occurrenceKey: due.occurrenceKey,
            catchUp: Boolean(due.catchUp),
            sleptMs: due.sleptMs,
          },
        });
      }
      const processedTasks = await runDueTasks(now);
      return { scheduled, processed: processedTasks };
    } finally {
      queue.releaseLease({ name: "daemon", owner });
    }
  }

  return { tick, owner, runDueTasks };
}

export async function startDaemon({
  dataDir = path.resolve("data"),
  pollMs = 30_000,
  once = false,
  now = () => new Date(),
} = {}) {
  const workspace = await openWorkspace({ dataDir });
  const queue = createTaskQueue({
    databasePath: path.join(dataDir, "agent.db"),
  });
  const data = await workspace.read();
  const vault = createSecretVault({ directory: dataDir });
  const notifier = createNotifier({
    settings: await getNotificationsConfig(vault, data || { settings: {} }),
    now,
  });
  const applyHandlers = createApplyHandlers({
    workspace,
    dataDir,
    now,
    notify: (payload) => notifier.send(payload),
  });
  const modelRouter = createModelRouter({ vault });
  const mailSync = async () => {
    const current = await workspace.read();
    if (!current) return { summary: { skipped: "no-workspace" } };
    const cfg = await getGoogleConfig(vault, current);
    if (!cfg.clientId) return { summary: { skipped: "google-not-configured" } };
    const { payload } = await readStoredGoogle(vault);
    if (!payload || (!payload.refreshToken && !payload.accessToken))
      return { summary: { skipped: "google-not-connected" } };
    const result = await syncGmail({
      data: current,
      clientId: cfg.clientId,
      clientSecret: cfg.clientSecret,
      vault,
      dataDir,
      modelRouter,
      now: now(),
    });
    await workspace.write(current);
    return {
      summary: {
        fetched: result.fetched,
        newMessages: result.newMessages,
        proposals: result.proposals,
        statusUpdated: result.statusUpdated,
        calendarPushed: result.calendarPushed,
        prepPacks: result.prepPacks,
      },
    };
  };
  const daemon = createDaemon({
    workspace,
    queue,
    notifier,
    clock: now,
    log: logEvent,
    backupDir: dataDir,
    dataDir,
    modelRouter,
    handlers: {
      prepare: applyHandlers.prepare,
      apply: applyHandlers.apply,
      mailSync,
    },
  });
  logEvent("info", "daemon_started", {
    owner: daemon.owner,
    storage: workspace.dialect,
  });
  if (once) {
    const result = await daemon.tick();
    logEvent("info", "daemon_tick", result);
    await queue.close();
    await workspace.close();
    return result;
  }
  let timer = null;
  let busy = false;
  const run = async () => {
    if (busy) return;
    busy = true;
    try {
      const result = await daemon.tick();
      if (result?.scheduled || result?.processed?.length)
        logEvent("info", "daemon_tick", result);
    } catch (error) {
      logEvent("error", "daemon_tick_failed", { message: error.message });
    } finally {
      busy = false;
    }
  };
  await run();
  timer = setInterval(() => void run(), pollMs);
  const stop = async () => {
    clearInterval(timer);
    await queue.close();
    await workspace.close();
    process.exit(0);
  };
  process.on("SIGINT", () => void stop());
  process.on("SIGTERM", () => void stop());
  return { daemon, workspace, queue, stop };
}

export function nextScheduledFor(settings = {}, now = new Date()) {
  if (!settings.scheduleEnabled) return null;
  const tz = settings.timezone || "UTC";
  const time = String(settings.time || "08:00").padStart(5, "0");
  const [hour, minute] = time.split(":").map(Number);
  const setMinutes = hour * 60 + minute;
  for (let offset = 0; offset <= 8; offset += 1) {
    const probe = zonedParts(new Date(now.getTime() + offset * 86_400_000), tz);
    if (offset === 0 && probe.minutes >= setMinutes) continue;
    if (
      settings.frequency === "weekdays" &&
      ["Sat", "Sun"].includes(probe.weekday)
    )
      continue;
    if (settings.frequency === "weekly" && probe.weekday !== "Mon") continue;
    return `${probe.key} ${time} ${tz}`;
  }
  return null;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  const once = process.argv.includes("--once");
  startDaemon({ once }).catch((error) => {
    logEvent("error", "daemon_failed", { message: error.message });
    process.exitCode = 1;
  });
}
