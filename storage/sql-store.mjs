import { openDatabase } from "../db/database.mjs";

const STATE_ID = "default";

export function createSqlStore({ databaseUrl, sqlitePath, client } = {}) {
  const ownsClient = !client;
  let database = client;
  let dialect;

  async function raw() {
    if (!database) {
      database = await openDatabase({ databaseUrl, sqlitePath });
      dialect = database.dialect;
    }
    return database;
  }

  return {
    kind: "sql",
    get dialect() {
      return dialect;
    },
    async init() {
      const db = await raw();
      dialect = db.dialect;
      return { dialect };
    },
    async load() {
      const db = await raw();
      const rows = await db.query(
        "SELECT data_json FROM workspace_state WHERE id = ?",
        [STATE_ID],
      );
      if (!rows.length) return null;
      return JSON.parse(rows[0].data_json);
    },
    async save(state) {
      const db = await raw();
      await db.run(
        "INSERT INTO workspace_state(id, data_json, revision, updated_at) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json, revision = workspace_state.revision + 1, updated_at = excluded.updated_at",
        [STATE_ID, JSON.stringify(state), 1, new Date().toISOString()],
      );
    },
    async clear() {
      const db = await raw();
      await db.run("DELETE FROM workspace_state WHERE id = ?", [STATE_ID]);
    },
    async close() {
      if (ownsClient && database) await database.close();
    },
  };
}
