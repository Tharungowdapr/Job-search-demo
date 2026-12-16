import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  createWorkspaceStore,
  migrateWorkspaceJson,
  rollbackWorkspaceMigration,
} from "../storage/index.mjs";

test("sqlite workspace store loads, saves and is selected by default", async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "northstar-store-"));
  const store = createWorkspaceStore({ dataDir: folder, databaseUrl: "" });
  try {
    await store.init();
    assert.equal(store.kind, "sql");
    assert.equal(store.dialect, "sqlite");
    assert.equal(await store.load(), null);
    await store.save({ settings: { time: "08:00" }, jobs: [] });
    const loaded = await store.load();
    assert.deepEqual(loaded, { settings: { time: "08:00" }, jobs: [] });
    await store.save({ settings: { time: "09:30" }, jobs: [{ id: "a" }] });
    assert.equal((await store.load()).settings.time, "09:30");
  } finally {
    await store.close();
    await fs.rm(folder, { recursive: true, force: true });
  }
});

test("workspace.json migrates once with a backup and can roll back", async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "northstar-mig-"));
  const legacy = {
    settings: { time: "07:00" },
    profile: { fullname: "Legacy" },
    jobs: [{ id: "old" }],
  };
  await fs.writeFile(
    path.join(folder, "workspace.json"),
    JSON.stringify(legacy),
  );
  const store = createWorkspaceStore({ dataDir: folder, databaseUrl: "" });
  try {
    await store.init();
    const result = await migrateWorkspaceJson({ dataDir: folder, store });
    assert.equal(result.migrated, true);
    const backupText = await fs.readFile(result.backupPath, "utf8");
    assert.equal(JSON.parse(backupText).profile.fullname, "Legacy");
    assert.deepEqual(await store.load(), legacy);

    const second = await migrateWorkspaceJson({ dataDir: folder, store });
    assert.equal(second.migrated, false);
    assert.equal(second.reason, "store-already-has-data");

    await store.save({ ...legacy, jobs: [{ id: "new" }] });
    const rollback = await rollbackWorkspaceMigration({
      dataDir: folder,
      store,
      backupPath: result.backupPath,
    });
    assert.equal(rollback.restored, true);
    assert.equal(await store.load(), null);
    assert.deepEqual(
      JSON.parse(
        await fs.readFile(path.join(folder, "workspace.json"), "utf8"),
      ),
      legacy,
    );
  } finally {
    await store.close();
    await fs.rm(folder, { recursive: true, force: true });
  }
});

test("json fallback store keeps legacy mode working", async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "northstar-json-"));
  const store = createWorkspaceStore({
    dataDir: folder,
    storageMode: "json",
  });
  try {
    await store.init();
    assert.equal(store.kind, "json");
    await store.save({ jobs: [], settings: {} });
    assert.deepEqual(await store.load(), { jobs: [], settings: {} });
  } finally {
    await store.close();
    await fs.rm(folder, { recursive: true, force: true });
  }
});
