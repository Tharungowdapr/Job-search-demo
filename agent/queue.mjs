import Database from "better-sqlite3";
import path from "node:path";
import { randomUUID } from "node:crypto";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  occurrence_key TEXT,
  status TEXT NOT NULL DEFAULT 'queued',
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT,
  summary_json TEXT NOT NULL DEFAULT '{}',
  error TEXT
);
CREATE INDEX IF NOT EXISTS runs_kind_occ ON runs(kind, occurrence_key);
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 2,
  next_run_at TEXT NOT NULL,
  lease_owner TEXT,
  lease_until TEXT,
  payload_json TEXT NOT NULL DEFAULT '{}',
  last_error TEXT,
  started_at TEXT,
  finished_at TEXT,
  duration_ms INTEGER,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS tasks_due ON tasks(status, next_run_at, position);
CREATE TABLE IF NOT EXISTS leases (
  name TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS kv (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

/**
 * SQLite-backed task queue with leases. Safe for two processes sharing one DB
 * file: the daemon lease and per-task leases stop double runs.
 */
export function createTaskQueue({ databasePath, db } = {}) {
  const client =
    db ||
    new Database(
      databasePath && databasePath !== ":memory:"
        ? path.resolve(databasePath)
        : ":memory:",
    );
  client.pragma("journal_mode = WAL");
  client.pragma("busy_timeout = 5000");
  client.exec(SCHEMA);
  const columns = client
    .prepare("PRAGMA table_info(tasks)")
    .all()
    .map((row) => row.name);
  for (const [name, type] of [
    ["started_at", "TEXT"],
    ["finished_at", "TEXT"],
    ["duration_ms", "INTEGER"],
  ]) {
    if (!columns.includes(name))
      client.exec(`ALTER TABLE tasks ADD COLUMN ${name} ${type}`);
  }
  const nowIso = () => new Date().toISOString();
  const durationFrom = (task, stamp) => {
    const start = task?.started_at || task?.updated_at;
    if (!start) return null;
    const ms = new Date(stamp).getTime() - new Date(start).getTime();
    return Number.isFinite(ms) && ms >= 0 ? ms : null;
  };

  return {
    close() {
      client.close();
    },
    createRun({ kind, occurrenceKey = null, at = nowIso() }) {
      const id = randomUUID();
      client
        .prepare(
          "INSERT INTO runs(id, kind, occurrence_key, status, created_at) VALUES(?,?,?,?,?)",
        )
        .run(id, kind, occurrenceKey, "running", at);
      return id;
    },
    cancelPending() {
      const stamp = nowIso();
      const tasks = client
        .prepare(
          "UPDATE tasks SET status='cancelled', updated_at=? WHERE status IN ('pending','running')",
        )
        .run(stamp).changes;
      client
        .prepare("UPDATE runs SET status='cancelled' WHERE status='running'")
        .run();
      return tasks;
    },
    hasRunOccurrence(kind, occurrenceKey) {
      return Boolean(
        client
          .prepare("SELECT id FROM runs WHERE kind=? AND occurrence_key=?")
          .get(kind, occurrenceKey),
      );
    },
    activeRunForKind(kind) {
      return (
        client
          .prepare(
            "SELECT id FROM runs WHERE kind=? AND status='running' ORDER BY created_at DESC LIMIT 1",
          )
          .get(kind)?.id || null
      );
    },
    enqueue({
      runId,
      kind,
      payload = {},
      position = 0,
      nextRunAt = nowIso(),
      maxAttempts = 2,
    }) {
      const id = randomUUID();
      client
        .prepare(
          "INSERT INTO tasks(id, run_id, kind, position, status, attempts, max_attempts, next_run_at, payload_json, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
        )
        .run(
          id,
          runId,
          kind,
          position,
          "pending",
          0,
          maxAttempts,
          nextRunAt,
          JSON.stringify(payload),
          nowIso(),
        );
      return id;
    },
    enqueueChain({ runId, kinds, payload = {}, at = nowIso() }) {
      return kinds.map((kind, index) =>
        this.enqueue({
          runId,
          kind,
          payload,
          position: index + 1,
          nextRunAt: at,
        }),
      );
    },
    /** Requeue tasks whose owner lease expired (crash / sleep). */
    releaseExpired(now = new Date()) {
      const stamp = now.toISOString();
      return client
        .prepare(
          "UPDATE tasks SET status='pending', lease_owner=NULL, lease_until=NULL, updated_at=? WHERE status='running' AND lease_until IS NOT NULL AND lease_until < ?",
        )
        .run(stamp, stamp).changes;
    },
    claimNext({ owner, now = new Date(), leaseMs = 120_000, kinds } = {}) {
      if (!owner) throw new Error("Lease owner is required.");
      this.releaseExpired(now);
      const stamp = now.toISOString();
      const leaseUntil = new Date(now.getTime() + leaseMs).toISOString();
      const claim = client.transaction(() => {
        const filter = kinds?.length
          ? `AND kind IN (${kinds.map(() => "?").join(",")})`
          : "";
        const params = kinds?.length ? [...kinds] : [];
        const row = client
          .prepare(
            `SELECT * FROM tasks WHERE status IN ('pending') AND next_run_at <= ? ${filter} ORDER BY next_run_at, position, rowid LIMIT 1`,
          )
          .get(stamp, ...params);
        if (!row) return null;
        client
          .prepare(
            "UPDATE tasks SET status='running', attempts=attempts+1, lease_owner=?, lease_until=?, started_at=COALESCE(started_at,?), updated_at=? WHERE id=? AND status='pending'",
          )
          .run(owner, leaseUntil, stamp, stamp, row.id);
        return { ...row, status: "running", attempts: row.attempts + 1 };
      });
      return claim();
    },
    complete({ taskId, summary = {}, now = new Date() }) {
      const stamp = now.toISOString();
      const task = client.prepare("SELECT * FROM tasks WHERE id=?").get(taskId);
      if (!task) return null;
      client
        .prepare(
          "UPDATE tasks SET status='done', lease_owner=NULL, lease_until=NULL, last_error=NULL, finished_at=?, duration_ms=?, updated_at=? WHERE id=?",
        )
        .run(stamp, durationFrom(task, stamp), stamp, taskId);
      this.finalizeRun(task.run_id, summary, stamp, null);
      return task;
    },
    fail({ taskId, error, retryDelayMs = 60_000, now = new Date() }) {
      const stamp = now.toISOString();
      const task = client.prepare("SELECT * FROM tasks WHERE id=?").get(taskId);
      if (!task) return null;
      const retry = task.attempts < task.max_attempts;
      const message = String(error?.message || error || "Task failed").slice(
        0,
        1000,
      );
      if (retry) {
        const nextRun = new Date(
          now.getTime() + retryDelayMs * task.attempts,
        ).toISOString();
        client
          .prepare(
            "UPDATE tasks SET status='pending', next_run_at=?, lease_owner=NULL, lease_until=NULL, last_error=?, updated_at=? WHERE id=?",
          )
          .run(nextRun, message, stamp, taskId);
      } else {
        client
          .prepare(
            "UPDATE tasks SET status='failed', lease_owner=NULL, lease_until=NULL, last_error=?, finished_at=?, duration_ms=?, updated_at=? WHERE id=?",
          )
          .run(message, stamp, durationFrom(task, stamp), stamp, taskId);
        this.finalizeRun(task.run_id, {}, stamp, message);
      }
      return { retry, message };
    },
    needsHelp({ taskId, question, now = new Date() }) {
      const stamp = now.toISOString();
      const task = client.prepare("SELECT * FROM tasks WHERE id=?").get(taskId);
      if (!task) return null;
      client
        .prepare(
          "UPDATE tasks SET status='needs_help', last_error=?, updated_at=? WHERE id=?",
        )
        .run(
          String(question || "Needs owner input").slice(0, 1000),
          stamp,
          taskId,
        );
      return task;
    },
    resumeTask({ taskId, answer = null, now = new Date() }) {
      const stamp = now.toISOString();
      const task = client.prepare("SELECT * FROM tasks WHERE id=?").get(taskId);
      if (!task) return false;
      let payload = {};
      try {
        payload = JSON.parse(task.payload_json || "{}");
      } catch {
        payload = {};
      }
      if (answer !== null) payload.answer = answer;
      client
        .prepare(
          "UPDATE tasks SET status='pending', next_run_at=?, payload_json=?, updated_at=? WHERE id=?",
        )
        .run(stamp, JSON.stringify(payload), stamp, taskId);
      return true;
    },
    finalizeRun(runId, summary, stamp, error) {
      const open = client
        .prepare(
          "SELECT COUNT(*) AS count FROM tasks WHERE run_id=? AND status IN ('pending','running','needs_help')",
        )
        .get(runId).count;
      if (open > 0) return false;
      const run = client.prepare("SELECT * FROM runs WHERE id=?").get(runId);
      if (!run) return false;
      const failed = client
        .prepare(
          "SELECT COUNT(*) AS count FROM tasks WHERE run_id=? AND status='failed'",
        )
        .get(runId).count;
      let merged = {};
      try {
        merged = JSON.parse(run.summary_json || "{}");
      } catch {
        merged = {};
      }
      merged = { ...merged, ...summary };
      client
        .prepare(
          "UPDATE runs SET status=?, finished_at=?, summary_json=?, error=? WHERE id=?",
        )
        .run(
          failed ? "completed_with_errors" : "completed",
          stamp,
          JSON.stringify(merged),
          error || run.error || null,
          runId,
        );
      return true;
    },
    runInfo(runId) {
      return client.prepare("SELECT * FROM runs WHERE id=?").get(runId) || null;
    },
    acquireLease({ name, owner, ttlMs = 90_000, now = new Date() }) {
      const stamp = now.toISOString();
      const expires = new Date(now.getTime() + ttlMs).toISOString();
      const tx = client.transaction(() => {
        const existing = client
          .prepare("SELECT * FROM leases WHERE name=?")
          .get(name);
        if (existing && existing.owner !== owner && existing.expires_at > stamp)
          return false;
        client
          .prepare(
            "INSERT INTO leases(name, owner, expires_at) VALUES(?,?,?) ON CONFLICT(name) DO UPDATE SET owner=excluded.owner, expires_at=excluded.expires_at",
          )
          .run(name, owner, expires);
        return true;
      });
      return tx();
    },
    releaseLease({ name, owner }) {
      client
        .prepare("DELETE FROM leases WHERE name=? AND owner=?")
        .run(name, owner);
    },
    kvGet(key) {
      const row = client
        .prepare("SELECT value_json FROM kv WHERE key=?")
        .get(key);
      return row ? JSON.parse(row.value_json) : null;
    },
    kvSet(key, value) {
      client
        .prepare(
          "INSERT INTO kv(key, value_json, updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at",
        )
        .run(key, JSON.stringify(value), nowIso());
    },
    deadLetters() {
      return client
        .prepare(
          "SELECT id, run_id, kind, position, status, attempts, max_attempts, last_error, payload_json, started_at, finished_at, duration_ms, updated_at FROM tasks WHERE status='failed' ORDER BY updated_at DESC LIMIT 100",
        )
        .all()
        .map((row) => ({
          ...row,
          payload: (() => {
            try {
              return JSON.parse(row.payload_json || "{}");
            } catch {
              return {};
            }
          })(),
        }));
    },
    retryDeadLetter({ taskId, now = new Date() }) {
      const stamp = now.toISOString();
      const task = client
        .prepare("SELECT * FROM tasks WHERE id=? AND status='failed'")
        .get(taskId);
      if (!task) return false;
      client
        .prepare(
          "UPDATE tasks SET status='pending', attempts=0, next_run_at=?, lease_owner=NULL, lease_until=NULL, last_error=NULL, started_at=NULL, finished_at=NULL, duration_ms=NULL, updated_at=? WHERE id=?",
        )
        .run(stamp, stamp, taskId);
      return true;
    },
    discardDeadLetter({ taskId, now = new Date() }) {
      const stamp = now.toISOString();
      const task = client
        .prepare("SELECT * FROM tasks WHERE id=? AND status='failed'")
        .get(taskId);
      if (!task) return false;
      client
        .prepare(
          "UPDATE tasks SET status='discarded', lease_owner=NULL, lease_until=NULL, updated_at=? WHERE id=?",
        )
        .run(stamp, taskId);
      return true;
    },
    runHistory(limit = 20) {
      return client
        .prepare("SELECT * FROM runs ORDER BY created_at DESC LIMIT ?")
        .all(limit)
        .map((run) => ({
          ...run,
          summary: JSON.parse(run.summary_json || "{}"),
        }));
    },
    taskTimings(runId) {
      return client
        .prepare(
          "SELECT id, kind, status, attempts, started_at, finished_at, duration_ms, last_error FROM tasks WHERE run_id=? ORDER BY position",
        )
        .all(runId);
    },
    getStatus(now = new Date()) {
      const stamp = now.toISOString();
      const runs = client
        .prepare("SELECT * FROM runs ORDER BY created_at DESC LIMIT 10")
        .all()
        .map((run) => ({
          ...run,
          summary: JSON.parse(run.summary_json || "{}"),
        }));
      const counts = Object.fromEntries(
        client
          .prepare(
            "SELECT status, COUNT(*) AS count FROM tasks GROUP BY status",
          )
          .all()
          .map((row) => [row.status, row.count]),
      );
      const upcoming = client
        .prepare(
          "SELECT id, run_id, kind, status, attempts, next_run_at, last_error FROM tasks WHERE status IN ('pending','running','failed','needs_help') ORDER BY next_run_at LIMIT 20",
        )
        .all();
      const active = client
        .prepare("SELECT * FROM leases WHERE expires_at > ?")
        .all(stamp);
      return { runs, counts, upcoming, leases: active };
    },
  };
}
