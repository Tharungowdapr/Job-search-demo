import { openDatabase } from "../db/database.mjs";

const STATE_ID = "default";

export function createSqlStore({ databaseUrl, sqlitePath, client } = {}) {
  const ownsClient = !client;
  let database = client;
  let dialect;
  const revisions = new WeakMap();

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
        "SELECT data_json, revision FROM workspace_state WHERE id = ?",
        [STATE_ID],
      );
      if (!rows.length) return null;
      const state = JSON.parse(rows[0].data_json);
      revisions.set(state, Number(rows[0].revision));
      return state;
    },
    revisionOf(state) {
      return revisions.get(state) ?? null;
    },
    async save(state, { expectedRevision = revisions.get(state) } = {}) {
      const db = await raw();
      if (expectedRevision !== undefined) {
        const params = [JSON.stringify(state), new Date().toISOString(), STATE_ID];
        const rows = expectedRevision === null
          ? await db.query(
              "INSERT INTO workspace_state(data_json, updated_at, id, revision) VALUES(?,?,?,1) ON CONFLICT(id) DO NOTHING RETURNING revision",
              params,
            )
          : await db.query(
              "UPDATE workspace_state SET data_json = ?, updated_at = ?, revision = revision + 1 WHERE id = ? AND revision = ? RETURNING revision",
              [...params, expectedRevision],
            );
        if (!rows.length) {
          const error = new Error("Northstar data changed. Refresh and retry your edit.");
          error.code = "WORKSPACE_CONFLICT";
          throw error;
        }
        const revision = Number(rows[0].revision);
        revisions.set(state, revision);
        return revision;
      }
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
        `INSERT INTO resource_leases(name, owner, expires_at, acquired_at)
         VALUES(?,?,?,?) ON CONFLICT(name) DO UPDATE SET
         owner=excluded.owner, expires_at=excluded.expires_at, acquired_at=excluded.acquired_at
         WHERE resource_leases.expires_at <= excluded.acquired_at
            OR resource_leases.owner = excluded.owner RETURNING owner`,
        [name, owner, expires, stamp],
      );
      return rows.length === 1;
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
