CREATE TABLE IF NOT EXISTS workspace_state (id TEXT PRIMARY KEY, data_json TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS storage_meta (key TEXT PRIMARY KEY, value_json TEXT NOT NULL, updated_at TEXT NOT NULL);
INSERT INTO schema_migrations(version, applied_at) VALUES ('0002_workspace_state', CURRENT_TIMESTAMP) ON CONFLICT(version) DO NOTHING;
