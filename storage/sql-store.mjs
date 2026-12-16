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
    async acquireLease({ name, owner, ttlMs = 600_000, now = new Date() }) {
      const db = await raw();
      const stamp = now.toISOString();
      const expires = new Date(now.getTime() + ttlMs).toISOString();
      const rows = await db.query(
        "SELECT owner, expires_at FROM resource_leases WHERE name = ?",
        [name],
      );
      if (rows.length && rows[0].owner !== owner && rows[0].expires_at > stamp)
        return false;
      if (rows.length) {
        await db.run(
          "UPDATE resource_leases SET owner = ?, expires_at = ?, acquired_at = ? WHERE name = ?",
          [owner, expires, stamp, name],
        );
      } else {
        await db.run(
          "INSERT INTO resource_leases(name, owner, expires_at, acquired_at) VALUES(?,?,?,?)",
          [name, owner, expires, stamp],
        );
      }
      return true;
    },
    async releaseLease({ name, owner }) {
      const db = await raw();
      await db.run("DELETE FROM resource_leases WHERE name = ? AND owner = ?", [
        name,
        owner,
      ]);
    },
    async putBlob({ id, kind, name, mediaType, bytes }) {
      const db = await raw();
      await db.run(
        "INSERT INTO blobs(id, kind, name, media_type, bytes_b64, created_at) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET bytes_b64 = excluded.bytes_b64",
        [
          id,
          kind,
          name,
          mediaType,
          Buffer.from(bytes).toString("base64"),
          new Date().toISOString(),
        ],
      );
      return id;
    },
    async getBlob(id) {
      const db = await raw();
      const rows = await db.query(
        "SELECT id, kind, name, media_type, bytes_b64 FROM blobs WHERE id = ?",
        [id],
      );
      if (!rows.length) return null;
      return {
        id: rows[0].id,
        kind: rows[0].kind,
        name: rows[0].name,
        mediaType: rows[0].media_type,
        bytes: Buffer.from(rows[0].bytes_b64, "base64"),
      };
    },
    async close() {
      if (ownsClient && database) await database.close();
    },
  };
}
