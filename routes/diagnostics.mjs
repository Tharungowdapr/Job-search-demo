import path from "node:path";
import { createDiagnosticsBundle } from "../services/diagnostics.mjs";
import {
  backupWorkspace,
  listBackups,
  restoreBackupFile,
} from "../services/backups.mjs";
import { appendAudit } from "../core/audit.mjs";

export async function handleDiagnostics(ctx, req, res, url) {
  const { send, readJson, readState, writeState, DATA_DIR } = ctx;
  if (url.pathname === "/api/diagnostics" && req.method === "GET") {
    const data = await readState();
    return send(res, 200, createDiagnosticsBundle({ data, env: process.env }));
  }
  if (url.pathname === "/api/backups" && req.method === "GET") {
    return send(res, 200, { backups: await listBackups(DATA_DIR) });
  }
  if (url.pathname === "/api/backups" && req.method === "POST") {
    const data = await readState();
    if (!data) return send(res, 404, { error: "Workspace not found." });
    const result = await backupWorkspace({
      dataDir: DATA_DIR,
      data,
      passphrase: process.env.BACKUP_KEY || "",
    });
    appendAudit(data, {
      actor: "owner",
      action: "backup_created",
      details: {
        file: path.basename(result.file),
        encrypted: result.encrypted,
      },
    });
    await writeState(data);
    return send(res, 201, {
      ok: true,
      name: path.basename(result.file),
      encrypted: result.encrypted,
    });
  }
  if (url.pathname === "/api/backups/restore" && req.method === "POST") {
    const input = await readJson(req, 5_000);
    try {
      const { workspace } = await restoreBackupFile({
        dataDir: DATA_DIR,
        name: input.name,
        passphrase: process.env.BACKUP_KEY || "",
      });
      const current = await readState();
      if (current) {
        await backupWorkspace({
          dataDir: DATA_DIR,
          data: current,
          passphrase: process.env.BACKUP_KEY || "",
        });
      }
      appendAudit(workspace, {
        actor: "owner",
        action: "backup_restored",
        details: { file: input.name },
      });
      await writeState(workspace);
      return send(res, 200, { ok: true });
    } catch (error) {
      return send(res, 400, { error: error.message });
    }
  }
  return false;
}
