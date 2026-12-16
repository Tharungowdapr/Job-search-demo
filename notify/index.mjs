import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { zonedParts } from "../services/scheduler.mjs";

const execFileAsync = promisify(execFile);

export function withinQuietHours(
  now,
  { quietStart = "", quietEnd = "", timezone = "UTC" } = {},
) {
  if (!quietStart || !quietEnd) return false;
  const parse = (value) => {
    const [h, m] = String(value).split(":").map(Number);
    return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
  };
  const start = parse(quietStart);
  const end = parse(quietEnd);
  if (start === null || end === null || start === end) return false;
  const current = zonedParts(now, timezone).minutes;
  return start < end
    ? current >= start && current < end
    : current >= start || current < end;
}

export function notificationConfig(env = process.env, settings = {}) {
  const source = settings && typeof settings === "object" ? settings : {};
  const pick = (envValue, settingValue, fallback = "") =>
    String(envValue || settingValue || fallback).trim();
  return {
    ntfyTopic: pick(env.NTFY_TOPIC, source.ntfyTopic),
    ntfyServer: pick(
      env.NTFY_SERVER,
      source.ntfyServer,
      "https://ntfy.sh",
    ).replace(/\/+$/, ""),
    telegramBotToken: pick(env.TELEGRAM_BOT_TOKEN, source.telegramBotToken),
    telegramChatId: pick(env.TELEGRAM_CHAT_ID, source.telegramChatId),
    slackWebhookUrl: pick(env.SLACK_WEBHOOK_URL, source.slackWebhookUrl),
  };
}

/**
 * Multi-channel notifier. Channels are enabled when their env/config exists.
 * Returns per-channel results; never throws for a channel failure.
 */
export function createNotifier({
  env = process.env,
  settings = {},
  fetchImpl = fetch,
  toast = null,
  sendGmail = null,
  now = () => new Date(),
} = {}) {
  const config = notificationConfig(env, settings);
  const sentStamps = [];
  const options = {
    quietStart: settings.quietStart || "",
    quietEnd: settings.quietEnd || "",
    timezone: settings.timezone || "UTC",
    rateLimitPerHour: Number(settings.rateLimitPerHour || 30),
    enabled: settings.enabled !== false,
    channels: settings.channels || {},
  };

  function channelEnabled(name, hasCredential) {
    if (!hasCredential) return false;
    if (options.channels[name] === false) return false;
    return true;
  }

  async function send({
    title = "Northstar",
    message = "",
    priority = 3,
    actions = [],
    url = "",
    force = false,
    skipQuietHours = false,
  } = {}) {
    if (!options.enabled)
      return [{ channel: "none", ok: false, skipped: "disabled" }];
    const stamp = now();
    if (!skipQuietHours && !force && withinQuietHours(stamp, options))
      return [{ channel: "none", ok: false, skipped: "quiet-hours" }];
    const cutoff = stamp.getTime() - 3600_000;
    while (sentStamps.length && sentStamps[0] < cutoff) sentStamps.shift();
    if (!force && sentStamps.length >= options.rateLimitPerHour)
      return [{ channel: "none", ok: false, skipped: "rate-limit" }];
    sentStamps.push(stamp.getTime());
    const results = [];
    const attempt = async (channel, fn) => {
      try {
        await fn();
        results.push({ channel, ok: true });
      } catch (error) {
        results.push({
          channel,
          ok: false,
          error: String(error.message).slice(0, 200),
        });
      }
    };
    if (channelEnabled("ntfy", config.ntfyTopic)) {
      await attempt("ntfy", async () => {
        const body = {
          title,
          message,
          priority,
          ...(url ? { click: url } : {}),
          ...(actions.length
            ? {
                actions: actions.map((action) => ({
                  action: "view",
                  label: action.label,
                  url: action.url,
                  clear: true,
                })),
              }
            : {}),
        };
        const response = await fetchImpl(
          `${config.ntfyServer}/${encodeURIComponent(config.ntfyTopic)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          },
        );
        if (!response.ok) throw new Error(`ntfy HTTP ${response.status}`);
      });
    }
    if (
      channelEnabled(
        "telegram",
        config.telegramBotToken && config.telegramChatId,
      )
    ) {
      await attempt("telegram", async () => {
        const lines = [`*${title}*`, message];
        for (const action of actions)
          lines.push(`[${action.label}](${action.url})`);
        const response = await fetchImpl(
          `https://api.telegram.org/bot${config.telegramBotToken}/sendMessage`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: config.telegramChatId,
              text: lines.join("\n"),
              parse_mode: "Markdown",
              disable_web_page_preview: true,
            }),
          },
        );
        if (!response.ok) throw new Error(`telegram HTTP ${response.status}`);
      });
    }
    if (channelEnabled("slack", config.slackWebhookUrl)) {
      await attempt("slack", async () => {
        const text = `*${title}*\n${message}${
          url ? `\n${url}` : ""
        }${actions.map((a) => `\n${a.label}: ${a.url}`).join("")}`;
        const response = await fetchImpl(config.slackWebhookUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text }),
        });
        if (!response.ok) throw new Error(`slack HTTP ${response.status}`);
      });
    }
    if (
      channelEnabled("gmail", Boolean(sendGmail) && options.gmailSend !== false)
    ) {
      await attempt("gmail", async () => {
        await sendGmail({
          subject: title,
          body: `${message}${url ? `\n\n${url}` : ""}`,
        });
      });
    }
    if (options.channels.toast !== false) {
      await attempt("toast", async () => {
        if (toast) return toast({ title, message });
        if (process.platform !== "win32") return;
        const safe = (value) => String(value).replace(/'/g, "''").slice(0, 200);
        const script = `Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; $n = New-Object System.Windows.Forms.NotifyIcon; $n.Icon = [System.Drawing.SystemIcons]::Information; $n.Visible = $true; $n.ShowBalloonTip(5000, '${safe(title)}', '${safe(message)}', [System.Windows.Forms.ToolTipIcon]::Info); Start-Sleep -Seconds 6; $n.Dispose()`;
        await execFileAsync(
          "powershell.exe",
          ["-NoProfile", "-NonInteractive", "-Command", script],
          { windowsHide: true, timeout: 12_000 },
        );
      });
    }
    return results;
  }

  return { send, config, options };
}
