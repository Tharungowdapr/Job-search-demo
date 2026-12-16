import fs from "node:fs/promises";
import path from "node:path";
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
} from "node:crypto";
import {
  createWorkspaceBackup,
  parseWorkspaceBackup,
} from "../workspace-backup.mjs";

function stamp(date = new Date()) {
  return date.toISOString().replace(/[:.]/g, "-");
}

function deriveKey(passphrase) {
  return scryptSync(String(passphrase), "northstar-backup-salt", 32);
}

export function encryptBackup(text, passphrase) {
  if (!passphrase) throw new Error("Backup passphrase is required.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(passphrase), iv);
  const encrypted = Buffer.concat([
    cipher.update(text, "utf8"),
    cipher.final(),
  ]);
  return JSON.stringify({
    backupFormat: "northstar-encrypted-v1",
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    data: encrypted.toString("base64"),
  });
}

export function decryptBackup(text, passphrase) {
  const payload = JSON.parse(text);
  if (payload.backupFormat !== "northstar-encrypted-v1")
    throw new Error("Not an encrypted Northstar backup.");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    deriveKey(passphrase),
    Buffer.from(payload.iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(payload.tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(payload.data, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

export function backupDirectory(dataDir) {
  return path.join(path.resolve(dataDir || "data"), "backups");
}

/**
 * Write a scheduled workspace backup and prune older ones (keep last `keep`).
 */
export async function backupWorkspace({
  dataDir,
  data,
  now = new Date(),
  passphrase = process.env.BACKUP_KEY || "",
  keep = 14,
} = {}) {
  if (!data) throw new Error("Workspace data is required for a backup.");
  const dir = backupDirectory(dataDir);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const envelope = createWorkspaceBackup(data, now.toISOString());
  const encrypted = Boolean(passphrase);
  const file = path.join(
    dir,
    `workspace-${stamp(now)}.json${encrypted ? ".enc" : ""}`,
  );
  await fs.writeFile(
    file,
    encrypted ? encryptBackup(envelope, passphrase) : envelope,
    { encoding: "utf8", mode: 0o600 },
  );
  const files = (await listBackups(dataDir)).filter((entry) =>
    entry.name.startsWith("workspace-"),
  );
  const removable = files.slice(keep);
  for (const entry of removable)
    await fs.rm(path.join(dir, entry.name), { force: true });
  return { file, encrypted, pruned: removable.length };
}

export async function listBackups(dataDir) {
  const dir = backupDirectory(dataDir);
  try {
    const entries = await fs.readdir(dir);
    const detailed = await Promise.all(
      entries.map(async (name) => {
        const stat = await fs.stat(path.join(dir, name));
        return {
          name,
          size: stat.size,
          modifiedAt: stat.mtime.toISOString(),
          encrypted: name.endsWith(".enc"),
        };
      }),
    );
    return detailed.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

export async function restoreBackupFile({
  dataDir,
  name,
  passphrase = process.env.BACKUP_KEY || "",
} = {}) {
  if (!name || name.includes("/") || name.includes("\\") || name.includes(".."))
    throw new Error("Invalid backup file name.");
  const file = path.join(backupDirectory(dataDir), path.basename(name));
  let text = await fs.readFile(file, "utf8");
  if (name.endsWith(".enc")) {
    if (!passphrase)
      throw new Error("Set BACKUP_KEY to restore an encrypted backup.");
    text = decryptBackup(text, passphrase);
  }
  const parsed = JSON.parse(text);
  const workspace = parsed.workspace ? parseWorkspaceBackup(text) : parsed;
  return { workspace };
}
