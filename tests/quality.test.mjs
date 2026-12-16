import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createRotatingLogger } from "../services/logger.mjs";
import {
  createDiagnosticsBundle,
  redactValue,
} from "../services/diagnostics.mjs";
import {
  backupWorkspace,
  listBackups,
  restoreBackupFile,
} from "../services/backups.mjs";

test("structured logger writes JSON lines and rotates by size", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "northstar-log-"));
  try {
    const logger = createRotatingLogger({
      logDir: dir,
      maxBytes: 180,
      maxFiles: 2,
    });
    for (let i = 0; i < 12; i += 1)
      await logger.log("info", "tick", { i, pad: "x".repeat(40) });
    await logger.flush();
    const files = (await logger.files()).sort();
    assert.ok(files.includes("northstar.log"));
    assert.ok(files.includes("northstar.log.1"));
    assert.ok(files.length <= 3, "maxFiles caps rotation history");
    const lastLine = (await fs.readFile(logger.file, "utf8"))
      .trim()
      .split("\n")
      .at(-1);
    const parsed = JSON.parse(lastLine);
    assert.equal(parsed.event, "tick");
    assert.equal(parsed.level, "info");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("diagnostics bundle redacts secrets and never includes raw values", () => {
  const data = {
    settings: {
      scheduleEnabled: true,
      mode: "both",
      notifications: { channels: { ntfy: true }, quietEnd: "07:00" },
      apiKey: "sk-secret-value-123456",
      password: "hunter2",
    },
    jobs: [{ id: "j1" }, { id: "j2" }],
    applications: [{ id: "a1", accessToken: "tok-123" }],
    answerBank: [{ question: "notice", answer: "30 days" }],
    auditLog: Array.from({ length: 4 }, () => ({ action: "x" })),
  };
  const bundle = createDiagnosticsBundle({
    data,
    env: {
      PORT: "8765",
      DATABASE_URL: "postgres://user:pass@host/db",
      LLM_VAULT_KEY: "super-secret-key",
      NTFY_TOPIC: "my-topic",
    },
    now: () => new Date("2026-12-16T10:00:00Z"),
  });
  const text = JSON.stringify(bundle);
  assert.equal(text.includes("sk-secret-value-123456"), false);
  assert.equal(text.includes("hunter2"), false);
  assert.equal(text.includes("postgres://user:pass@host/db"), false);
  assert.equal(text.includes("super-secret-key"), false);
  assert.equal(text.includes("my-topic"), false);
  assert.equal(bundle.env.DATABASE_URL, true);
  assert.equal(bundle.counts.jobs, 2);
  assert.equal(
    bundle.settings.apiKey,
    undefined,
    "unknown settings keys are omitted",
  );
  assert.equal(redactValue({ token: "abc" }).token, "[redacted]");
});

test("scheduled backups round-trip, encrypt when requested and prune old copies", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "northstar-backup-"));
  const data = {
    settings: { paused: false },
    profile: { fullname: "Jane" },
    jobs: [],
  };
  try {
    const first = await backupWorkspace({
      dataDir: dir,
      data,
      now: new Date("2026-12-15T08:00:00Z"),
      keep: 2,
    });
    assert.equal(first.encrypted, false);
    await backupWorkspace({
      dataDir: dir,
      data: { ...data, profile: { fullname: "Jane 2" } },
      now: new Date("2026-12-16T08:00:00Z"),
      keep: 2,
    });
    const encrypted = await backupWorkspace({
      dataDir: dir,
      data: { ...data, profile: { fullname: "Jane 3" } },
      now: new Date("2026-12-17T08:00:00Z"),
      passphrase: "test-passphrase",
      keep: 2,
    });
    assert.equal(encrypted.encrypted, true);
    assert.equal(encrypted.pruned, 1);
    const backups = await listBackups(dir);
    assert.equal(backups.length, 2);
    const restoredPlain = await restoreBackupFile({
      dataDir: dir,
      name: backups.find((b) => !b.encrypted).name,
    });
    assert.ok(restoredPlain.workspace.profile.fullname.startsWith("Jane"));
    const restoredEnc = await restoreBackupFile({
      dataDir: dir,
      name: encrypted.file.split(path.sep).pop(),
      passphrase: "test-passphrase",
    });
    assert.equal(restoredEnc.workspace.profile.fullname, "Jane 3");
    await assert.rejects(
      restoreBackupFile({
        dataDir: dir,
        name: encrypted.file.split(path.sep).pop(),
        passphrase: "wrong-passphrase",
      }),
    );
    await assert.rejects(
      restoreBackupFile({ dataDir: dir, name: "../escape.json" }),
      /Invalid backup/,
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
