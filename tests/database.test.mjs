import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";
import { openDatabase, splitStatements } from "../db/database.mjs";

test("portable schema installs in local SQLite and enforces dedupe/idempotency", async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "northstar-db-"));
  const store = await openDatabase({
    databaseUrl: "",
    sqlitePath: path.join(folder, "test.db"),
  });
  try {
    const raw = store.db.$client;
    raw
      .prepare(
        "INSERT INTO companies(id,name,created_at,updated_at) VALUES(?,?,?,?)",
      )
      .run("c1", "Example", "now", "now");
    raw
      .prepare(
        "INSERT INTO jobs(id,company_id,hash,source,title,url,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",
      )
      .run(
        "j1",
        "c1",
        "hash1",
        "fixture",
        "Engineer",
        "https://example.com",
        "now",
        "now",
      );
    assert.throws(() =>
      raw
        .prepare(
          "INSERT INTO jobs(id,hash,source,title,url,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",
        )
        .run(
          "j2",
          "hash1",
          "fixture",
          "Engineer",
          "https://example.com",
          "now",
          "now",
        ),
    );
    raw
      .prepare(
        "INSERT INTO applications(id,job_id,idempotency_key,method,state,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",
      )
      .run("a1", "j1", "same-key", "manual", "queued", "now", "now");
    assert.throws(() =>
      raw
        .prepare(
          "INSERT INTO applications(id,job_id,idempotency_key,method,state,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",
        )
        .run("a2", "j1", "same-key", "manual", "queued", "now", "now"),
    );
    assert.equal(
      raw.prepare("SELECT COUNT(*) AS count FROM jobs").get().count,
      1,
    );
    assert.equal(
      raw.prepare("SELECT COUNT(*) AS count FROM audit_log").get().count,
      0,
    );
  } finally {
    store.close();
    await fs.rm(folder, { recursive: true, force: true });
  }
});

test("migration splitter returns nonempty statements", async () => {
  const statements = splitStatements(
    await fs.readFile(
      new URL("../db/migrations/0001_initial.sql", import.meta.url),
      "utf8",
    ),
  );
  assert.ok(statements.length >= 20);
  assert.ok(statements.every((statement) => statement.length > 0));
});
