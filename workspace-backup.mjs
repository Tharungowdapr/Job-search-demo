import {
  emptyStructuredProfile,
  validateStructuredProfile,
} from "./profile.mjs";

export const MAX_BACKUP_BYTES = 10 * 1024 * 1024;

export function parseWorkspaceBackup(text) {
  if (
    typeof text !== "string" ||
    new TextEncoder().encode(text).byteLength > MAX_BACKUP_BYTES
  )
    throw new TypeError("Backup must be a JSON file no larger than 10 MB.");
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new TypeError("Backup is not valid JSON.");
  }
  const data = parsed?.backupSchemaVersion === 1 ? parsed.workspace : parsed;
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw new TypeError("Backup workspace must be an object.");
  if (!Array.isArray(data.jobs) || !data.profile || !data.settings)
    throw new TypeError("Backup is missing profile, settings, or jobs.");
  const restored = structuredClone(data);
  restored.structuredProfile ||= emptyStructuredProfile();
  validateStructuredProfile(restored.structuredProfile);
  if (!Array.isArray(restored.applications || []))
    throw new TypeError("Backup applications must be an array.");
  if (!Array.isArray(restored.resumes || []))
    throw new TypeError("Backup resume metadata must be an array.");
  return restored;
}

export function createWorkspaceBackup(
  workspace,
  exportedAt = new Date().toISOString(),
) {
  return JSON.stringify(
    { backupSchemaVersion: 1, exportedAt, workspace },
    null,
    2,
  );
}
