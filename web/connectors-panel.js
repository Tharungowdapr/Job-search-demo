// MCP connectors page (Phase 9 UI) + clear notes about not scraping.
import { apiJson, escapeHtml } from "./api.js";

function ensurePanel() {
  let el = document.getElementById("mcp-connectors-panel");
  if (el) return el;
  const host =
    document.getElementById("page-settings") ||
    document.getElementById("page-overview") ||
    document.body;
  el = document.createElement("section");
  el.id = "mcp-connectors-panel";
  el.className = "panel form-panel";
  el.innerHTML = `
    <div class="form-section-heading"><div><h2>MCP connectors</h2>
    <p>Each MCP server signs in here separately. Connectors from ChatGPT or Claude do not carry over to this standalone app. LinkedIn and Google Jobs stay manual: open native search and import by URL or alert email. Northstar never scrapes those sites.</p></div></div>
    <div class="preference-grid">
      <label>Add by URL<input id="mcp-url" placeholder="https://example.com/mcp" /></label>
      <label>Or choose a preset<select id="mcp-preset"><option value="">Choose preset…</option></select></label>
    </div>
    <div class="button-row"><button class="button button-primary" id="mcp-add" type="button">Add connector</button></div>
    <div id="mcp-list" class="inline-note">Loading connectors…</div>
  `;
  host.appendChild(el);
  el.querySelector("#mcp-add").addEventListener("click", async () => {
    const url = document.getElementById("mcp-url").value.trim();
    const presetId = document.getElementById("mcp-preset").value || null;
    if (!url && !presetId) return;
    try {
      await apiJson("/api/mcp/connectors", {
        method: "POST",
        body: JSON.stringify({ url, presetId }),
      });
      await refreshMcpPanel();
    } catch (error) {
      alert(error.message);
    }
  });
  return el;
}

export async function refreshMcpPanel() {
  const el = ensurePanel();
  const select = el.querySelector("#mcp-preset");
  const body = el.querySelector("#mcp-list");
  try {
    const { presets, connectors } = await apiJson("/api/mcp");
    if (select.options.length <= 1) {
      for (const preset of presets) {
        const option = document.createElement("option");
        option.value = preset.id;
        option.textContent = `${preset.name}${preset.disabled ? " (unavailable)" : ""}`;
        option.disabled = Boolean(preset.disabled);
        option.title = preset.note || "";
        select.appendChild(option);
      }
    }
    if (!connectors.length) {
      body.textContent = "No connectors added yet.";
      return;
    }
    body.innerHTML = connectors
      .map(
        (connector) => `
      <article class="application-card" data-connector="${escapeHtml(connector.id)}">
        <strong>${escapeHtml(connector.name)}</strong>
        <span>${escapeHtml(connector.status)} · ${escapeHtml(connector.url)}</span>
        <small>Allowed tools: ${escapeHtml((connector.allowedTools || []).join(", ") || "none")}${connector.lastError ? ` · Error: ${escapeHtml(connector.lastError)}` : ""}</small>
        <div class="button-row">
          <button type="button" class="button button-outline" data-mcp-connect="${escapeHtml(connector.id)}">${connector.status === "connected" ? "Reconnect" : "Connect"}</button>
          <button type="button" class="button button-outline" data-mcp-disconnect="${escapeHtml(connector.id)}">Disconnect</button>
        </div>
        <div data-mcp-tools="${escapeHtml(connector.id)}">${(
          connector.tools || []
        )
          .map(
            (tool) =>
              `<label class="checkbox-field"><input type="checkbox" data-mcp-tool="${escapeHtml(connector.id)}:${escapeHtml(tool.name)}" ${connector.allowedTools?.includes(tool.name) ? "checked" : ""}><span>${escapeHtml(tool.name)}${tool.gated ? " (needs approval)" : ""}</span></label>`,
          )
          .join("")}</div>
        <button type="button" class="button button-secondary" data-mcp-save-tools="${escapeHtml(connector.id)}">Save allow-list</button>
      </article>`,
      )
      .join("");
    body.querySelectorAll("[data-mcp-connect]").forEach((button) =>
      button.addEventListener("click", async () => {
        const id = button.dataset.mcpConnect;
        button.disabled = true;
        try {
          await apiJson(`/api/mcp/connectors/${id}/connect`, {
            method: "POST",
            body: "{}",
          });
        } catch (error) {
          alert(error.message);
        }
        await refreshMcpPanel();
      }),
    );
    body.querySelectorAll("[data-mcp-disconnect]").forEach((button) =>
      button.addEventListener("click", async () => {
        const id = button.dataset.mcpDisconnect;
        await apiJson(`/api/mcp/connectors/${id}/disconnect`, {
          method: "POST",
          body: "{}",
        });
        await refreshMcpPanel();
      }),
    );
    body.querySelectorAll("[data-mcp-save-tools]").forEach((button) =>
      button.addEventListener("click", async () => {
        const id = button.dataset.mcpSaveTools;
        const allowedTools = [
          ...body.querySelectorAll(`[data-mcp-tool^="${id}:"]:checked`),
        ].map((input) => input.dataset.mcpTool.split(":").slice(1).join(":"));
        await apiJson(`/api/mcp/connectors/${id}/tools`, {
          method: "POST",
          body: JSON.stringify({ allowedTools }),
        });
        await refreshMcpPanel();
      }),
    );
  } catch (error) {
    body.textContent = `Connectors unavailable: ${error.message}`;
  }
}

if (typeof document !== "undefined") {
  const boot = () =>
    document.addEventListener("DOMContentLoaded", () => refreshMcpPanel());
  if (document.readyState === "loading") boot();
  else refreshMcpPanel();
}
