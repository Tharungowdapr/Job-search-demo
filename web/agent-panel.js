// Background agent status panel (Phase 2): last/next run, queue, Run now,
// pause/resume, local model (Ollama) wizard.
import { apiJson, escapeHtml } from "./api.js";

function card() {
  let el = document.getElementById("agent-status-panel");
  if (el) return el;
  const host = document.getElementById("page-settings") || document.body;
  el = document.createElement("section");
  el.id = "agent-status-panel";
  el.className = "panel form-panel";
  el.innerHTML = `
    <div class="form-section-heading"><div><h2>Background agent</h2>
    <p>Runs daily without a browser tab. Missed runs catch up after sleep or boot.</p></div></div>
    <div id="agent-status-body" class="inline-note">Loading status…</div>
    <div class="button-row">
      <button class="button button-primary" id="agent-run-now" type="button">Run now</button>
      <button class="button button-outline" id="agent-toggle-pause" type="button">Pause</button>
      <button class="button button-outline" id="agent-scan-ollama" type="button">Check Ollama</button>
    </div>
    <div id="agent-ollama-result" class="inline-note" hidden></div>
  `;
  host.appendChild(el);
  el.querySelector("#agent-run-now").addEventListener("click", async () => {
    try {
      const result = await apiJson("/api/agent/run", {
        method: "POST",
        body: JSON.stringify({ dryRun: true }),
      });
      document.getElementById("agent-status-body").textContent =
        `Queued manual run ${result.runId} (${result.queued} steps). The daemon will process it.`;
    } catch (error) {
      alert(error.message);
    }
  });
  el.querySelector("#agent-toggle-pause").addEventListener(
    "click",
    async () => {
      const status = await apiJson("/api/agent/status");
      const target = status.paused ? "/api/agent/resume" : "/api/agent/pause";
      await apiJson(target, { method: "POST", body: "{}" });
      await refreshAgentStatus();
    },
  );
  el.querySelector("#agent-scan-ollama").addEventListener("click", async () => {
    const box = document.getElementById("agent-ollama-result");
    box.hidden = false;
    box.textContent = "Checking http://127.0.0.1:11434 …";
    try {
      const result = await apiJson("/api/agent/ollama/scan", {
        method: "POST",
        body: "{}",
      });
      if (!result.available) {
        box.textContent = `Ollama not found (${result.error || "not running"}). Install Ollama, start it, then scan again.`;
        return;
      }
      const model = result.suggestion.recommended;
      box.textContent = `Ollama ready. Models: ${result.models.join(", ") || "none"}. Recommended: ${model} (${result.suggestion.installed ? "installed" : "needs download"}). `;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button button-primary";
      button.textContent = result.suggestion.installed
        ? "Use this model"
        : "Download and use";
      button.addEventListener("click", async () => {
        button.disabled = true;
        button.textContent = result.suggestion.installed
          ? "Configuring…"
          : "Downloading…";
        try {
          await apiJson("/api/agent/ollama/setup", {
            method: "POST",
            body: JSON.stringify({
              model,
              consent: true,
              pull: result.suggestion.needsPull,
            }),
          });
          button.textContent = "Set as default (score/parse/classify)";
          await refreshAgentStatus();
        } catch (error) {
          box.textContent = `Setup failed: ${error.message}`;
        }
      });
      box.appendChild(button);
    } catch (error) {
      box.textContent = `Ollama check failed: ${error.message}`;
    }
  });
  return el;
}

export async function refreshAgentStatus() {
  const el = card();
  const body = el.querySelector("#agent-status-body");
  try {
    const status = await apiJson("/api/agent/status");
    const q = status.queue || {};
    const counts = q.counts || {};
    const last = status.lastRunAt
      ? `${new Date(status.lastRunAt).toLocaleString()} (${status.lastRunStatus || "ok"})`
      : "never";
    const next = status.schedule.nextRunAt || "schedule off";
    const pending = (counts.pending || 0) + (counts.running || 0);
    body.innerHTML = `
      <div class="inline-note${status.paused ? " warning-note" : ""}">
        <strong>${status.paused ? "Paused" : "Active"}</strong> · Mode: ${escapeHtml(status.mode)} ·
        Last run: ${escapeHtml(last)} · Next run: ${escapeHtml(next)}<br>
        Queue: ${pending} pending/running · ${counts.needs_help || 0} need help · ${counts.failed || 0} failed ·
        Last daemon heartbeat: ${escapeHtml(q.lastSeenAt ? new Date(q.lastSeenAt).toLocaleString() : "never")}
        ${status.lastRunError ? `<br>Last error: ${escapeHtml(status.lastRunError)}` : ""}
      </div>`;
    el.querySelector("#agent-toggle-pause").textContent = status.paused
      ? "Resume"
      : "Pause";
  } catch (error) {
    body.textContent = `Agent status unavailable: ${error.message}`;
  }
}

if (typeof document !== "undefined") {
  const boot = () => {
    refreshAgentStatus();
    setInterval(refreshAgentStatus, 20_000).unref?.();
  };
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", boot);
  else boot();
}
