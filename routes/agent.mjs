import path from "node:path";
import { spawn } from "node:child_process";
import { createTaskQueue } from "../agent/queue.mjs";
import { DAILY_CHAIN } from "../agent/steps.mjs";
import { appendAudit } from "../core/audit.mjs";
import {
  configureLocalModels,
  detectOllama,
  recommendModel,
  pullOllamaModel,
} from "../llm/ollama-setup.mjs";
import { zonedParts } from "../services/scheduler.mjs";
import { spawnDaemon } from "../services/agent-run.mjs";

function queuePath(DATA_DIR) {
  return path.join(DATA_DIR, "agent.db");
}

function nextRunLabel(settings = {}, now = new Date()) {
  if (!settings.scheduleEnabled) return null;
  const tz = settings.timezone || "UTC";
  const [hour, minute] = String(settings.time || "08:00")
    .split(":")
    .map(Number);
  const setMinutes = (hour || 8) * 60 + (minute || 0);
  for (let offset = 0; offset <= 8; offset += 1) {
    const probe = zonedParts(new Date(now.getTime() + offset * 86_400_000), tz);
    if (offset === 0 && probe.minutes >= setMinutes) continue;
    const weekday = probe.weekday;
    if (
      (settings.frequency === "weekdays" && ["Sat", "Sun"].includes(weekday)) ||
      (settings.frequency === "weekly" && weekday !== "Mon")
    )
      continue;
    return `${probe.key} ${String(hour || 8).padStart(2, "0")}:${String(minute || 0).padStart(2, "0")} ${tz}`;
  }
  return null;
}

export async function handleAgent(ctx, req, res, url) {
  const { send, readJson, readState, writeState, DATA_DIR } = ctx;
  if (url.pathname === "/api/agent/status" && req.method === "GET") {
    const data = await readState();
    const settings = data?.settings || {};
    const queue = createTaskQueue({ databasePath: queuePath(DATA_DIR) });
    let queueStatus;
    try {
      queueStatus = queue.getStatus();
      queueStatus.lastSeenAt = queue.kvGet("lastSeenAt");
    } finally {
      queue.close();
    }
    return send(res, 200, {
      mode: settings.mode || process.env.NORTHSTAR_MODE || "local",
      paused: Boolean(settings.paused),
      schedule: {
        enabled: Boolean(settings.scheduleEnabled),
        time: settings.time || "08:00",
        timezone: settings.timezone || "UTC",
        frequency: settings.frequency || "daily",
        nextRunAt: nextRunLabel(settings, new Date()),
      },
      lastRunAt: data?.lastScheduledRunAt || null,
      lastRunKey: data?.lastScheduledRunKey || null,
      lastRunStatus: data?.lastScheduledRunStatus || null,
      lastRunError: data?.lastScheduledRunError || null,
      autoSubmitApproved: Boolean(settings.autoSubmitApproved),
      applyMode: settings.applyMode || "test",
      queue: queueStatus,
      health: {
        storage: ctx.storageDialect || "sql",
        paused: Boolean(settings.paused),
      },
    });
  }
  if (url.pathname === "/api/settings/mode" && req.method === "POST") {
    const input = await readJson(req, 5_000);
    if (!["local", "cloud", "both"].includes(input.mode))
      return send(res, 400, { error: "Mode must be local, cloud, or both." });
    const data = await readState();
    if (!data) return send(res, 404, { error: "Workspace not found." });
    data.settings ||= {};
    data.settings.mode = input.mode;
    appendAudit(data, {
      actor: "owner",
      action: "mode_switch",
      details: { mode: input.mode },
    });
    await writeState(data);
    return send(res, 200, { ok: true, mode: input.mode });
  }
  if (url.pathname === "/api/agent/run" && req.method === "POST") {
    await readJson(req, 5_000).catch(() => ({}));
    const queue = createTaskQueue({ databasePath: queuePath(DATA_DIR) });
    let runId;
    try {
      runId = queue.createRun({ kind: "manual" });
      queue.enqueueChain({
        runId,
        kinds: DAILY_CHAIN,
        payload: { manual: true },
      });
    } finally {
      queue.close();
    }
    const data = await readState();
    if (data) {
      appendAudit(data, {
        actor: "owner",
        action: "agent_manual_run",
        entityType: "run",
        entityId: runId,
      });
      await writeState(data);
    }
    // Start the daemon once so the queued steps really run. It exits on its own.
    try {
      const root = path.resolve(DATA_DIR, "..");
      const child = spawn(
        process.execPath,
        [path.join(root, "agent", "daemon.mjs"), "--once"],
        { cwd: root, detached: true, stdio: "ignore", windowsHide: true },
      );
      child.on("error", () => {});
      child.unref();
    } catch {
      // The queue keeps the work; the next daemon tick picks it up.
    }
    return send(res, 202, { ok: true, runId, queued: DAILY_CHAIN.length });
  }
  if (
    ["/api/agent/pause", "/api/agent/resume"].includes(url.pathname) &&
    req.method === "POST"
  ) {
    const data = await readState();
    if (!data) return send(res, 404, { error: "Workspace not found." });
    data.settings ||= {};
    const paused = url.pathname.endsWith("/pause");
    data.settings.paused = paused;
    appendAudit(data, {
      actor: "owner",
      action: paused ? "global_pause" : "global_resume",
    });
    await writeState(data);
    return send(res, 200, { ok: true, paused });
  }
  if (url.pathname === "/api/agent/ollama/scan" && req.method === "POST") {
    const detect = await detectOllama();
    return send(res, 200, {
      ...detect,
      suggestion: recommendModel(detect.models),
    });
  }
  if (url.pathname === "/api/agent/ollama/setup" && req.method === "POST") {
    const input = await readJson(req, 5_000);
    if (input.consent !== true)
      return send(res, 400, {
        error: "Set consent=true to download and use a local model.",
      });
    try {
      let pulled = null;
      if (input.pull !== false) {
        pulled = await pullOllamaModel({
          model: input.model,
          consent: true,
        });
      }
      const configured = await configureLocalModels({
        dataDir: DATA_DIR,
        model: input.model,
        baseUrl: input.baseUrl,
      });
      return send(res, 200, { ok: true, pulled, ...configured });
    } catch (error) {
      return send(res, 502, { error: error.message });
    }
  }
  if (url.pathname === "/api/agent/cancel" && req.method === "POST") {
    const queue = createTaskQueue({ databasePath: queuePath(DATA_DIR) });
    let cancelled = 0;
    try {
      cancelled = queue.cancelPending();
    } finally {
      queue.close();
    }
    return send(res, 200, { ok: true, cancelled });
  }
  if (url.pathname === "/api/agent/runs" && req.method === "GET") {
    const queue = createTaskQueue({ databasePath: queuePath(DATA_DIR) });
    try {
      const status = queue.getStatus();
      return send(res, 200, {
        runs: status.runs.map((run) => ({
          ...run,
          summary: JSON.parse(run.summary_json || "{}"),
        })),
      });
    } finally {
      queue.close();
    }
  }
  const resumeRoute = url.pathname.match(
    /^\/api\/agent\/tasks\/([0-9a-f-]{36})\/resume$/i,
  );
  if (resumeRoute && req.method === "POST") {
    const input = await readJson(req, 20_000).catch(() => ({}));
    const queue = createTaskQueue({ databasePath: queuePath(DATA_DIR) });
    try {
      const status = queue.getStatus();
      const task = status.upcoming.find((item) => item.id === resumeRoute[1]);
      const answer =
        typeof input.answer === "string" ? input.answer.trim() : "";
      if (answer && task) {
        const data = await readState();
        if (data) {
          await import("../core/answer-bank.mjs").then(({ addAnswer }) => {
            addAnswer(data, {
              question: input.question || task.last_error || "Needs help",
              answer,
              scope: input.scope || "global",
              source: "owner-help-reply",
            });
          });
          appendAudit(data, {
            actor: "owner",
            action: "help_answer_saved",
            entityType: "task",
            entityId: task.id,
            details: { answerLength: answer.length },
          });
          await writeState(data);
        }
      }
      const ok = queue.resumeTask({
        taskId: resumeRoute[1],
        answer: answer || null,
      });
      if (ok) spawnDaemon(DATA_DIR);
      return ok
        ? send(res, 200, { ok: true })
        : send(res, 404, { error: "Task not found." });
    } finally {
      queue.close();
    }
  }
  if (url.pathname === "/api/agent/dead-letters" && req.method === "GET") {
    const queue = createTaskQueue({ databasePath: queuePath(DATA_DIR) });
    try {
      return send(res, 200, { deadLetters: queue.deadLetters() });
    } finally {
      queue.close();
    }
  }
  const deadLetterRetry = url.pathname.match(
    /^\/api\/agent\/dead-letters\/([0-9a-f-]{36})\/retry$/i,
  );
  if (deadLetterRetry && req.method === "POST") {
    const queue = createTaskQueue({ databasePath: queuePath(DATA_DIR) });
    try {
      const ok = queue.retryDeadLetter({ taskId: deadLetterRetry[1] });
      return ok
        ? send(res, 200, { ok: true })
        : send(res, 404, { error: "Dead letter not found." });
    } finally {
      queue.close();
    }
  }
  const deadLetterDiscard = url.pathname.match(
    /^\/api\/agent\/dead-letters\/([0-9a-f-]{36})\/discard$/i,
  );
  if (deadLetterDiscard && req.method === "POST") {
    const queue = createTaskQueue({ databasePath: queuePath(DATA_DIR) });
    try {
      const ok = queue.discardDeadLetter({ taskId: deadLetterDiscard[1] });
      return ok
        ? send(res, 200, { ok: true })
        : send(res, 404, { error: "Dead letter not found." });
    } finally {
      queue.close();
    }
  }
  return false;
}
