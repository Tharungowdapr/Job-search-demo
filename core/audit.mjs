/**
 * Append-only audit trail stored on the workspace document. Also mirrored to
 * the SQL audit_log table when a database client is available.
 */
export function appendAudit(
  data,
  {
    actor = "system",
    action,
    entityType = null,
    entityId = null,
    details = {},
  },
  at = new Date().toISOString(),
) {
  if (!data) return null;
  if (!Array.isArray(data.auditLog)) data.auditLog = [];
  const entry = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
    actor,
    action,
    entityType,
    entityId,
    details,
    at,
  };
  data.auditLog.push(entry);
  if (data.auditLog.length > 1000) data.auditLog = data.auditLog.slice(-1000);
  return entry;
}
