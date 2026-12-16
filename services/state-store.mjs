/**
 * Shared state accessor used by server, daemon and cloud workers.
 */
import path from "node:path";
import {
  createWorkspaceStore,
  migrateWorkspaceJson,
} from "../storage/index.mjs";

export async function openWorkspace({
  dataDir = path.resolve("data"),
  databaseUrl = process.env.DATABASE_URL,
  storageMode = process.env.NORTHSTAR_STORAGE,
} = {}) {
  const store = createWorkspaceStore({ dataDir, databaseUrl, storageMode });
  await store.init();
  const migration = await migrateWorkspaceJson({ dataDir, store });
  return {
    store,
    migration,
    dialect: store.dialect || store.kind,
    async read() {
      return store.load();
    },
    async write(state) {
      await store.save(state);
    },
    async acquireLease(options) {
      return store.acquireLease ? store.acquireLease(options) : true;
    },
    async releaseLease(options) {
      return store.releaseLease ? store.releaseLease(options) : undefined;
    },
    async putBlob(blob) {
      return store.putBlob ? store.putBlob(blob) : null;
    },
    async getBlob(id) {
      return store.getBlob ? store.getBlob(id) : null;
    },
    async close() {
      await store.close();
    },
  };
}
