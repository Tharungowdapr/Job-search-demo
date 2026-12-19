import { apiJson, downloadText, escapeHtml } from "../api.js";
import { saveData, saveProfile, setPaused, store } from "../store.js";
import { toast } from "../toast.js";
import { listText, toCsv } from "../components/format.js";
import { refreshStatus } from "../store.js";
import { SUBS, view, EMPLOYMENT_TYPES, PROVIDER_LABELS, FREE_POOL, yearsLabelText } from "./settings-shared.js";

async function renderNotifications(body, ctx) {
  let n = { channels: {}, saved: {} };
  try {
    n = await apiJson("/api/notifications");
  } catch {
    n = store.data.settings.notifications || { channels: {}, saved: {} };
  }
  const channels = n.channels || {};
  const saved = n.saved || {};
  const placeholderFor = (label, fallback) =>
    saved[label]?.present
      ? `Saved (…${saved[label].last4 || ""}) - leave blank to keep it`
      : fallback;
  body.innerHTML = `
    <form class="card stack" id="settings-notify-form">
      <div class="card-head">
        <div>
          <h2>How should Northstar reach you?</h2>
          <p class="muted small">Alerts for new matches, help questions and updates. Tokens and webhook links are stored encrypted on this computer.</p>
        </div>
      </div>
      <div class="form-grid">
        <label class="field full"><span>Phone alerts with ntfy</span><input type="password" id="notify-ntfy-topic" autocomplete="off" placeholder="${escapeHtml(placeholderFor("ntfyTopic", "Your private topic name, e.g. northstar-tharun-8f2k"))}" /><small>Install the free ntfy app on your phone, subscribe to the same topic, and alerts arrive as push messages.</small></label>
        <label class="field"><span>Telegram bot key</span><input type="password" id="notify-telegram-key" autocomplete="off" placeholder="${escapeHtml(placeholderFor("telegramBotToken", "From @BotFather"))}" /></label>
        <label class="field"><span>Telegram chat ID</span><input type="password" id="notify-telegram-chat" autocomplete="off" placeholder="${escapeHtml(placeholderFor("telegramChatId", "Your chat ID"))}" /></label>
      </div>
      <div class="row">
        <label class="check"><input type="checkbox" id="notify-desktop" ${channels.toast !== false ? "checked" : ""} /><span>Desktop notification on this computer</span></label>
        <label class="check"><input type="checkbox" id="notify-email" ${channels.gmail ? "checked" : ""} /><span>Email me through Gmail (connect Gmail first)</span></label>
      </div>
      <details class="collapsible">
        <summary>Quiet hours and more<span class="meta">no alerts at night</span></summary>
        <div class="collapsible-body">
          <div class="form-grid">
            <label class="field"><span>Quiet hours start</span><input type="time" id="notify-quiet-start" value="${escapeHtml(n.quietStart || "")}" /></label>
            <label class="field"><span>Quiet hours end</span><input type="time" id="notify-quiet-end" value="${escapeHtml(n.quietEnd || "")}" /></label>
            <label class="field full"><span>ntfy server</span><input type="url" id="notify-ntfy-server" value="${escapeHtml(n.ntfyServer || "https://ntfy.sh")}" /></label>
            <label class="field full"><span>Slack webhook URL</span><input type="password" id="notify-slack" autocomplete="off" placeholder="${escapeHtml(placeholderFor("slackWebhookUrl", "https://hooks.slack.com/services/..."))}" /></label>
          </div>
          <label class="check"><input type="checkbox" id="notify-enabled" ${n.enabled !== false ? "checked" : ""} /><span>Send alerts at all</span></label>
        </div>
      </details>
      <div class="btn-row">
        <button type="submit" class="btn btn-primary">Save</button>
        <button type="button" class="btn btn-secondary" id="notify-test">Send a test alert</button>
      </div>
      <div class="small muted" id="notify-status" role="status"></div>
    </form>
  `;
  const read = () => {
    const payload = {
      enabled: body.querySelector("#notify-enabled").checked,
      ntfyServer:
        body.querySelector("#notify-ntfy-server").value.trim() ||
        "https://ntfy.sh",
      quietStart: body.querySelector("#notify-quiet-start").value,
      quietEnd: body.querySelector("#notify-quiet-end").value,
      channels: {
        ntfy: true,
        telegram: true,
        slack: true,
        toast: body.querySelector("#notify-desktop").checked,
        gmail: body.querySelector("#notify-email").checked,
      },
    };
    for (const [label, selector] of [
      ["ntfyTopic", "#notify-ntfy-topic"],
      ["telegramBotToken", "#notify-telegram-key"],
      ["telegramChatId", "#notify-telegram-chat"],
      ["slackWebhookUrl", "#notify-slack"],
    ]) {
      const value = body.querySelector(selector).value.trim();
      if (value) payload[label] = value;
    }
    return payload;
  };
  const saveNotifications = async (message = "") => {
    const result = await apiJson("/api/notifications", {
      method: "PUT",
      body: JSON.stringify(read()),
    });
    if (store.data?.settings) {
      const safe = { ...(store.data.settings.notifications || {}) };
      for (const key of [
        "ntfyTopic",
        "telegramBotToken",
        "telegramChatId",
        "slackWebhookUrl",
      ])
        delete safe[key];
      const updated = result.notifications || {};
      for (const key of [
        "ntfyTopic",
        "telegramBotToken",
        "telegramChatId",
        "slackWebhookUrl",
      ])
        delete updated[key];
      store.data.settings.notifications = { ...safe, ...updated };
    }
    if (message) toast(message);
  };
  body
    .querySelector("#settings-notify-form")
    .addEventListener("submit", async (event) => {
      event.preventDefault();
      try {
        await saveNotifications("Notifications saved");
        ctx.rerender();
      } catch (error) {
        toast(error.message, { error: true });
      }
    });
  body
    .querySelector("#notify-test")
    .addEventListener("click", async (event) => {
      const button = event.currentTarget;
      const status = body.querySelector("#notify-status");
      button.disabled = true;
      status.innerHTML = `<span class="spinner"></span> Sending...`;
      try {
        await saveNotifications();
        const result = await apiJson("/api/notify/test", {
          method: "POST",
          body: "{}",
        });
        const results = result.results || [];
        const ok = results
          .filter((item) => item.ok)
          .map((item) => item.channel);
        const skipped = results
          .filter((item) => !item.ok)
          .map(
            (item) =>
              `${item.channel}${item.error ? ` (${item.error})` : item.skipped ? ` (${item.skipped})` : ""}`,
          );
        status.textContent = ok.length
          ? `Sent through: ${ok.join(", ")}.${skipped.length ? ` Not sent: ${skipped.join(", ")}.` : ""}`
          : `Nothing was sent. ${skipped.length ? skipped.join(", ") : "Add a phone topic or Telegram details first."}`;
      } catch (error) {
        status.textContent = `Test failed: ${error.message}`;
      } finally {
        button.disabled = false;
      }
    });
}

export { renderNotifications };
