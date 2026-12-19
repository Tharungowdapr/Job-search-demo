import fs from "node:fs/promises";
import path from "node:path";
import { createJsonStore } from "./json-store.mjs";
import { createSqlStore } from "./sql-store.mjs";

function stamp(date = new Date()) {
  return date.toISOString().replace(/[:.]/g, "-");
}

const memoryLeases = new Map();

/**
 * Pick the workspace store. SQLite is the default local store; Neon (Postgres)
 * is used when DATABASE_URL is set. Set NORTHSTAR_STORAGE=json to keep the
 * legacy workspace.json store.
 */
export function createWorkspaceStore({
  dataDir,
  databaseUrl = process.env.DATABASE_URL,
  storageMode = process.env.NORTHSTAR_STORAGE,
} = {}) {
  const dir = path.resolve(dataDir || "data");
  const jsonPath = path.join(dir, "workspace.json");
  let store;
  if (String(storageMode || "").toLowerCase() === "json")
    store = createJsonStore({ statePath: jsonPath });
  else
    store = createSqlStore({
      databaseUrl: String(databaseUrl || "").trim() || undefined,
      sqlitePath: path.join(dir, "northstar.db"),
    });
  // Shared resource leases decide which process/run owns a task. SQL stores use
  // resource_leases; JSON fallback keeps an in-process map.
  if (!store.acquireLease) {
    store.acquireLease = async ({
      name,
      owner,
      ttlMs = 600_000,
      now = new Date(),
    }) => {
      const stampIso = now.toISOString();
      const existing = memoryLeases.get(name);
      if (existing && existing.owner !== owner && existing.expires > stampIso)
        return false;
      memoryLeases.set(name, {
        owner,
        expires: new Date(now.getTime() + ttlMs).toISOString(),
      });
      return true;
    };
    store.releaseLease = async ({ name, owner }) => {
      if (memoryLeases.get(name)?.owner === owner) memoryLeases.delete(name);
    };
  }
  return store;
}

/**
 * One-time migration of workspace.json into the SQL store. Always writes a
 * timestamped backup first. Returns { migrated, backupPath, reason }.
 */
export async function migrateWorkspaceJson({
  dataDir,
  store,
  now = new Date(),
}) {
  const dir = path.resolve(dataDir || "data");
  const jsonPath = path.join(dir, "workspace.json");
  const existing = await store.load();
  if (existing) return { migrated: false, reason: "store-already-has-data" };
  let text;
  try {
    text = await fs.readFile(jsonPath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT")
      return { migrated: false, reason: "no-legacy-workspace" };
    throw error;
  }
  const parsed = JSON.parse(text);
  const backupDir = path.join(dir, "backups");
  await fs.mkdir(backupDir, { recursive: true, mode: 0o700 });
  const backupPath = path.join(backupDir, `workspace-${stamp(now)}.json`);
  await fs.writeFile(backupPath, text, { encoding: "utf8", mode: 0o600 });
  await store.save(parsed, { expectedRevision: null });
  return { migrated: true, backupPath };
}

/**
 * Restore the JSON workspace from a migration backup and clear the SQL state.
 */
export async function rollbackWorkspaceMigration({
  dataDir,
  store,
  backupPath,
  now = new Date(),
}) {
  const dir = path.resolve(dataDir || "data");
  const jsonPath = path.join(dir, "workspace.json");
  const text = await fs.readFile(path.resolve(backupPath), "utf8");
  const parsed = JSON.parse(text);
  await fs.mkdir(dir, { recursive: true });
  const current = path.join(
    path.join(dir, "backups"),
    `workspace-rollback-${stamp(now)}.json`,
  );
  try {
    const before = await fs.readFile(jsonPath, "utf8");
    await fs.mkdir(path.dirname(current), { recursive: true, mode: 0o700 });
    await fs.writeFile(current, before, { mode: 0o600 });
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  await fs.writeFile(jsonPath, JSON.stringify(parsed, null, 2), {
    encoding: "utf8",
    mode: 0o600,
  });
  await store.clear();
  return { restored: true, jsonPath, previousBackup: current };
}

export { createJsonStore, createSqlStore };
