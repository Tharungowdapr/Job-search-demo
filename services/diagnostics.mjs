const SECRET_KEY =
  /(key|token|secret|password|passwd|hash|topic|webhook|cookie|auth|credential|master)/i;

export function redactValue(value, depth = 0) {
  if (depth > 6) return "[depth-limit]";
  if (Array.isArray(value))
    return value.slice(0, 100).map((item) => redactValue(item, depth + 1));
  if (value && typeof value === "object") {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (SECRET_KEY.test(key) && !/^(keyId|allowedKeys)$/.test(key)) {
        out[key] =
          item === undefined || item === null || item === ""
            ? ""
            : "[redacted]";
      } else {
        out[key] = redactValue(item, depth + 1);
      }
    }
    return out;
  }
  if (
    typeof value === "string" &&
    /^(sk-|gsk_|xoxb-|ghp_|AIza)[A-Za-z0-9_-]{8,}/.test(value)
  )
    return "[redacted]";
  return value;
}

/** Exportable diagnostics bundle: no secrets, safe to share. */
export function createDiagnosticsBundle({
  data = null,
  env = process.env,
  agentStatus = null,
  now = () => new Date(),
} = {}) {
  const settings = data?.settings || {};
  const safeSettings = {
    scheduleEnabled: Boolean(settings.scheduleEnabled),
    time: settings.time || "08:00",
    timezone: settings.timezone || "UTC",
    frequency: settings.frequency || "daily",
    paused: Boolean(settings.paused),
    mode: settings.mode || env.NORTHSTAR_MODE || "local",
    autoSubmitApproved: Boolean(settings.autoSubmitApproved),
    applyMode: settings.applyMode || "dry-run",
    featureFlags: settings.featureFlags || {},
    notifications: {
      quietStart: settings.notifications?.quietStart || "",
      quietEnd: settings.notifications?.quietEnd || "",
      channels: settings.notifications?.channels || {},
    },
  };
  return {
    generatedAt: now().toISOString(),
    app: "Northstar",
    node: process.version,
    platform: process.platform,
    env: {
      PORT: env.PORT || null,
      NORTHSTAR_MODE: env.NORTHSTAR_MODE || "local",
      DATABASE_URL: Boolean(env.DATABASE_URL),
      LLM_VAULT_KEY: Boolean(env.LLM_VAULT_KEY),
      NTFY_TOPIC: Boolean(env.NTFY_TOPIC),
      TELEGRAM_BOT_TOKEN: Boolean(env.TELEGRAM_BOT_TOKEN),
      SLACK_WEBHOOK_URL: Boolean(env.SLACK_WEBHOOK_URL),
      GMAIL_CLIENT_ID: Boolean(env.GMAIL_CLIENT_ID),
      APPROVAL_LINK_SECRET: Boolean(env.APPROVAL_LINK_SECRET),
      NORTHSTAR_PASSWORD_HASH: Boolean(env.NORTHSTAR_PASSWORD_HASH),
    },
    settings: redactValue(safeSettings),
    counts: {
      jobs: (data?.jobs || []).length,
      applications: (data?.applications || []).length,
      resumes: (data?.resumes || []).length,
      answerBank: (data?.answerBank || []).length,
      auditEntries: (data?.auditLog || []).length,
      mailMessages: (data?.mailMessages || []).length,
      calendarEvents: (data?.calendarEvents || []).length,
      mcpConnectors: (data?.mcpConnectors || []).length,
      connectors: (data?.mcpConnectors || []).map((connector) => ({
        name: connector.name,
        status: connector.status,
        url: connector.url,
      })),
    },
    agentStatus: redactValue(agentStatus),
    lastErrors: {
      lastRunError: data?.lastScheduledRunError || null,
      lastSyncErrors: (data?.lastSyncErrors || []).slice(0, 10),
    },
  };
}
