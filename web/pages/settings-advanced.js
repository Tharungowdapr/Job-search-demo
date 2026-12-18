// Settings > Advanced: job sources, companies, feature toggles, budgets, model map,
// diagnostics, agent internals and cloud mode. Technical words are allowed here.
import { apiJson, escapeHtml } from "../api.js";
import { saveData, store } from "../store.js";
import { toast } from "../toast.js";
import { loadingState } from "../components/table.js";

const TASKS = [
  ["classify", "Classify emails", "local", "llama3.2:3b"],
  ["parse", "Parse job alerts", "local", "llama3.2:3b"],
  ["score", "Score jobs", "local", "llama3.2:3b"],
  ["extract", "Extract resume facts", "local", "llama3.2:3b"],
  ["tailoring", "Tailor resume", "cloud", "strong"],
  ["cover_letter", "Write cover letter", "cloud", "strong"],
  ["outreach", "Draft outreach", "cloud", "strong"],
  ["prep_pack", "Interview prep pack", "cloud", "strong"],
];

async function setFeatureToggle(key, enabled, body, ctx) {
  try {
    await apiJson("/api/features", {
      method: "POST",
      body: JSON.stringify({ key, enabled }),
    });
    toast("Feature updated");
    await renderAdvanced(body, ctx);
  } catch (error) {
    toast(error.message, { error: true });
  }
}

export async function renderAdvanced(body, ctx) {
  body.innerHTML = loadingState("Loading advanced settings...");
  const [sources, companies, features, runsData, llm, agentStatus] =
    await Promise.all([
      apiJson("/api/sources").catch(() => null),
      apiJson("/api/companies").catch(() => null),
      apiJson("/api/features").catch(() => null),
      apiJson("/api/agent/runs").catch(() => ({ runs: [] })),
      apiJson("/api/llm").catch(() => null),
      apiJson("/api/agent/status").catch(() => null),
    ]);
  const settings = store.data.settings || {};
  const providers = (sources && sources.providers) || [];
  const featureList =
    features && features.features ? Object.entries(features.features) : [];
  const usage = (llm && llm.usage) || [];
  const totals = usage.reduce(
    (acc, row) => {
      acc.calls += 1;
      acc.input += Number(row.inputTokens || 0);
      acc.output += Number(row.outputTokens || 0);
      return acc;
    },
    { calls: 0, input: 0, output: 0 },
  );

  body.innerHTML = `
    <div class="stack">
      <details class="collapsible" id="adv-apply-policy">
        <summary>Apply policy (per-site mode and caps)</summary>
        <div class="collapsible-body">
          <p class="small muted">Controls how Northstar submits applications. Public ATS pages (Greenhouse, Lever, Ashby) auto-submit after approval. Logged-in portals (LinkedIn, Naukri, Indeed) pause for you. Change a row to override.</p>
          <table class="table-compact">
            <thead><tr><th>Site type</th><th>Mode</th><th>Daily cap</th></tr></thead>
            <tbody>
              <tr><td>Public ATS (Greenhouse, Lever, Ashby)</td><td>Auto-submit after approval</td><td>15/day total</td></tr>
              <tr><td>Workday</td><td>Fill and pause</td><td>5/day</td></tr>
              <tr><td>Logged-in portals (LinkedIn, Naukri, Indeed)</td><td>Fill and pause (extension only)</td><td>10/day each</td></tr>
              <tr><td>SmartRecruiters</td><td>Discovery only</td><td>N/A</td></tr>
            </tbody>
          </table>
          <label class="check" style="margin-top:8px">
            <input type="checkbox" id="never-auto-submit" ${settings.neverAutoSubmit ? "checked" : ""} />
            <span>Never auto-submit (all sites pause for manual review)</span>
          </label>
          <div style="margin-top:12px">
            <p class="small muted">Apply mode: <strong>${settings.applyMode || "test"}</strong>. Test mode prepares applications but never submits them. Live mode submits approved jobs on supported public ATS pages. Review 3 filled forms before you go live.</p>
            <div class="row">
              <button type="button" class="btn btn-primary btn-sm" id="go-live-btn" ${settings.applyMode === "live" ? "disabled" : ""}>Go live</button>
              <button type="button" class="btn btn-secondary btn-sm" id="test-mode-btn" ${settings.applyMode === "live" ? "" : "disabled"}>Back to test mode</button>
            </div>
          </div>
        </div>
      </details>
      <details class="collapsible" id="adv-providers">
        <summary>Job sources and providers<span class="meta">${providers.filter((p) => p.enabled).length} of ${providers.length} on</span></summary>
        <div class="collapsible-body">
          <p class="small muted">Opt-in sources (Instahyre, Internshala, Wellfound) ship off. Turning one on asks you to accept its notice. Alert-email only: LinkedIn, Naukri, Glassdoor, Indeed.</p>
          <div class="list" id="provider-list">
            ${
              providers.length
                ? providers
                    .map(
                      (provider) => `
              <div class="provider-row" data-provider="${escapeHtml(provider.id)}">
                <div class="grow">
                  <strong>${escapeHtml(provider.label || provider.id)}</strong>
                  <div class="small muted">${escapeHtml(provider.statusLabel || "")} · risk: ${escapeHtml(provider.risk || "normal")} · ${escapeHtml(provider.kind || "")}${provider.health?.status && provider.health.status !== "unknown" ? ` · health: ${escapeHtml(provider.health.status)}` : ""}</div>
                  ${provider.notice ? `<div class="small muted">${escapeHtml(provider.notice)}</div>` : ""}
                </div>
                <label class="check"><input type="checkbox" data-provider-toggle ${provider.enabled ? "checked" : ""} /><span>On</span></label>
                <button type="button" class="btn btn-secondary btn-sm" data-provider-test>Test</button>
                <span class="small muted" data-provider-result></span>
              </div>`,
                    )
                    .join("")
                : `<p class="small muted">No providers were loaded.</p>`
            }
          </div>
          ${
            ((sources && sources.errors) || []).length
              ? `<div class="notice notice-amber">${escapeHtml(sources.errors.join("; "))}</div>`
              : ""
          }
        </div>
      </details>

      <details class="collapsible" id="adv-companies">
        <summary>Company list<span class="meta">${((companies && companies.companies) || []).length} saved</span></summary>
        <div class="collapsible-body">
          <p class="small muted">Use "Add company" on the Jobs page to add a careers link. Companies on your watchlist get checked more often.</p>
          <div class="list">
            ${
              ((companies && companies.companies) || []).length
                ? companies.companies
                    .slice(0, 200)
                    .map(
                      (company) =>
                        `<div class="provider-row"><div class="grow"><strong>${escapeHtml(company.company || company.name || company.board)}</strong><div class="small muted">${escapeHtml(company.provider || "")} · ${escapeHtml(company.board || company.slug || "")}</div></div></div>`,
                    )
                    .join("")
                : `<p class="small muted">No companies saved yet. The starter catalog is used for scans.</p>`
            }
          </div>
          ${
            ((companies && companies.watchlist) || []).length
              ? `<p class="small muted">Watchlist: ${escapeHtml(companies.watchlist.join(", "))}</p>`
              : ""
          }
        </div>
      </details>

      <details class="collapsible" id="adv-features">
        <summary>Feature toggles<span class="meta">${featureList.filter(([, item]) => item.enabled).length} on</span></summary>
        <div class="collapsible-body">
          <div class="list">
            ${featureList
              .map(
                ([key, item]) => `
              <label class="check">
                <input type="checkbox" data-feature-toggle="${escapeHtml(key)}" ${item.enabled ? "checked" : ""} />
                <span><strong>${escapeHtml(item.label)}</strong> - <span class="small muted">${escapeHtml(item.note || "")}</span></span>
              </label>`,
              )
              .join("")}
          </div>
        </div>
      </details>

      <details class="collapsible" id="adv-model-map">
        <summary>Model map per task<span class="meta">${Object.keys(settings.taskModels || {}).length} overrides</span></summary>
        <div class="collapsible-body">
          <p class="small muted">Leave a row empty to use the default. Provider is usually "local" or "cloud".</p>
          <div class="form-grid">
            ${TASKS.map(
              ([task, label, provider, model]) => `
              <label class="field"><span>${escapeHtml(label)}</span>
                <div class="row">
                  <input type="text" data-task-provider="${task}" placeholder="${provider}" value="${escapeHtml(settings.taskModels?.[task]?.provider || "")}" aria-label="${escapeHtml(label)} provider" />
                  <input type="text" data-task-model="${task}" placeholder="${model}" value="${escapeHtml(settings.taskModels?.[task]?.model || "")}" aria-label="${escapeHtml(label)} model" />
                </div>
              </label>`,
            ).join("")}
          </div>
          <div><button type="button" class="btn btn-primary btn-sm" id="adv-save-taskmap">Save model map</button></div>
        </div>
      </details>

      <details class="collapsible" id="adv-budgets">
        <summary>Budgets and usage<span class="meta">${totals.calls} model calls recorded</span></summary>
        <div class="collapsible-body">
          <p class="small muted">${totals.calls} calls · ${totals.input} input units · ${totals.output} output units. Dollar cost is estimated only when the provider reports it.</p>
          <div class="form-grid">
            <label class="field"><span>Warn me above (USD)</span><input type="number" min="0" step="0.5" id="adv-budget-warn" value="${settings.budgetWarnUsd ?? 5}" /></label>
            <label class="field"><span>Stop above (USD)</span><input type="number" min="0" step="0.5" id="adv-budget-block" value="${settings.budgetBlockUsd ?? 20}" /></label>
          </div>
          <div><button type="button" class="btn btn-secondary btn-sm" id="adv-save-budgets">Save budgets</button></div>
          ${
            usage.length
              ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>When</th><th>Provider</th><th>Model</th><th>In</th><th>Out</th></tr></thead><tbody>${usage
                  .slice(-8)
                  .reverse()
                  .map(
                    (row) =>
                      `<tr><td data-label="When">${escapeHtml(
                        String(row.createdAt || "")
                          .slice(0, 16)
                          .replace("T", " "),
                      )}</td><td data-label="Provider">${escapeHtml(row.provider || "")}</td><td data-label="Model">${escapeHtml(row.model || "")}</td><td data-label="In">${escapeHtml(row.inputTokens ?? "")}</td><td data-label="Out">${escapeHtml(row.outputTokens ?? "")}</td></tr>`,
                  )
                  .join("")}</tbody></table></div>`
              : `<p class="small muted">No model usage recorded yet.</p>`
          }
        </div>
      </details>

      <details class="collapsible" id="adv-agent">
        <summary>Agent internals<span class="meta">${escapeHtml(agentStatus?.paused ? "paused" : "active")}</span></summary>
        <div class="collapsible-body">
          <p class="small muted">Mode: ${escapeHtml(agentStatus?.mode || "local")} · Last run: ${escapeHtml(agentStatus?.lastRunAt ? `${new Date(agentStatus.lastRunAt).toLocaleString()} (${agentStatus.lastRunStatus || "ok"})` : "never")} · Pending/running: ${escapeHtml(String((agentStatus?.queue?.counts?.pending || 0) + (agentStatus?.queue?.counts?.running || 0)))} · Need help: ${escapeHtml(String(agentStatus?.queue?.counts?.needs_help || 0))} · Failed: ${escapeHtml(String(agentStatus?.queue?.counts?.failed || 0))} · Last daemon heartbeat: ${escapeHtml(agentStatus?.queue?.lastSeenAt ? new Date(agentStatus.queue.lastSeenAt).toLocaleString() : "never")}${agentStatus?.lastRunError ? ` · Last error: ${escapeHtml(agentStatus.lastRunError)}` : ""}</p>
          <div class="btn-row">
            <button type="button" class="btn btn-primary btn-sm" id="adv-run-daily">Run daily job now</button>
            <button type="button" class="btn btn-secondary btn-sm" id="adv-refresh-runs">Refresh</button>
          </div>
          <div class="table-wrap"><table class="data-table">
            <thead><tr><th>Run</th><th>Status</th><th>Started</th><th>Summary</th></tr></thead>
            <tbody>
              ${
                (runsData.runs || []).length
                  ? runsData.runs
                      .slice(0, 10)
                      .map(
                        (run) =>
                          `<tr><td data-label="Run">${escapeHtml(run.kind || "")}</td><td data-label="Status">${escapeHtml(run.status || "")}</td><td data-label="Started">${escapeHtml(run.created_at || run.createdAt || "")}</td><td data-label="Summary">${escapeHtml(JSON.stringify(run.summary || {}).slice(0, 160))}</td></tr>`,
                      )
                      .join("")
                  : `<tr><td colspan="4" class="small muted">No runs recorded yet.</td></tr>`
              }
            </tbody>
          </table></div>
        </div>
      </details>

      <details class="collapsible" id="adv-diagnostics">
        <summary>Diagnostics<span class="meta">secrets are removed</span></summary>
        <div class="collapsible-body">
          <div class="btn-row">
            <button type="button" class="btn btn-secondary btn-sm" id="adv-load-diagnostics">Load diagnostics</button>
            <button type="button" class="btn btn-secondary btn-sm" id="adv-copy-diagnostics" disabled>Copy</button>
          </div>
          <pre id="adv-diagnostics-output" class="prose" hidden></pre>
        </div>
      </details>

      <details class="collapsible" id="adv-cloud">
        <summary>Cloud mode<span class="meta">${escapeHtml(settings.mode || "local")}</span></summary>
        <div class="collapsible-body">
          <p class="small muted">Local runs on this computer. Cloud runs from GitHub Actions with Neon. "Both" uses a shared lock so only one runs the daily job. See docs/DEPLOY.md for setup.</p>
          <div class="row">
            <select id="adv-mode" aria-label="Run mode">
              ${["local", "cloud", "both"]
                .map(
                  (mode) =>
                    `<option value="${mode}" ${(settings.mode || "local") === mode ? "selected" : ""}>${mode}</option>`,
                )
                .join("")}
            </select>
            <button type="button" class="btn btn-primary btn-sm" id="adv-save-mode">Save mode</button>
          </div>
        </div>
      </details>
    </div>
  `;

  // Providers
  body.querySelectorAll("[data-provider]").forEach((row) => {
    const id = row.dataset.provider;
    const provider = providers.find((item) => item.id === id);
    row
      .querySelector("[data-provider-toggle]")
      .addEventListener("change", async (event) => {
        const enabled = event.target.checked;
        try {
          let acceptNotice = false;
          if (enabled && provider && provider.optIn) {
            acceptNotice = window.confirm(
              `This source uses undocumented public endpoints; terms not verified; personal use; may break.\n\nTurn on ${provider.label || id}?`,
            );
            if (!acceptNotice) {
              event.target.checked = false;
              return;
            }
          }
          await apiJson("/api/sources/toggle", {
            method: "POST",
            body: JSON.stringify({ id, enabled, acceptNotice }),
          });
          toast(
            `${provider?.label || id} ${enabled ? "turned on" : "turned off"}`,
          );
          await renderAdvanced(body, ctx);
        } catch (error) {
          event.target.checked = !enabled;
          toast(error.message, { error: true });
        }
      });
    row
      .querySelector("[data-provider-test]")
      .addEventListener("click", async (event) => {
        const button = event.currentTarget;
        const out = row.querySelector("[data-provider-result]");
        button.disabled = true;
        out.innerHTML = `<span class="spinner"></span>`;
        try {
          const result = await apiJson("/api/sources/test", {
            method: "POST",
            body: JSON.stringify({ id }),
          });
          out.textContent =
            result.status === "OK"
              ? `${result.count || 0} roles`
              : `${result.status}${result.note ? `: ${result.note}` : ""}`;
        } catch (error) {
          out.textContent = error.message.slice(0, 80);
        } finally {
          button.disabled = false;
        }
      });
  });

  // Go live button: live mode needs both the mode flag and auto-submit approval.
  body
    .querySelector("#go-live-btn")
    ?.addEventListener("click", async () => {
      try {
        await saveData((current) => {
          current.settings.applyMode = "live";
          current.settings.autoSubmitApproved = true;
        });
        toast("Live mode is on. Approved jobs on supported ATS pages will be submitted.");
        await renderAdvanced(body, ctx);
      } catch (err) {
        toast(err.message, { error: true });
      }
    });

  // Back to test mode: nothing is submitted.
  body
    .querySelector("#test-mode-btn")
    ?.addEventListener("click", async () => {
      try {
        await saveData((current) => {
          current.settings.applyMode = "test";
          current.settings.autoSubmitApproved = false;
        });
        toast("Test mode is on. Nothing will be submitted.");
        await renderAdvanced(body, ctx);
      } catch (err) {
        toast(err.message, { error: true });
      }
    });

  // Never auto-submit toggle
  body
    .querySelector("#never-auto-submit")
    ?.addEventListener("change", async (e) => {
      try {
        await saveData((current) => {
          current.settings.neverAutoSubmit = e.target.checked;
        });
        toast("Setting saved");
      } catch (err) {
        toast(err.message, { error: true });
      }
    });

  // Features
  body
    .querySelectorAll("[data-feature-toggle]")
    .forEach((box) =>
      box.addEventListener("change", () =>
        setFeatureToggle(box.dataset.featureToggle, box.checked, body, ctx),
      ),
    );

  // Task map
  body
    .querySelector("#adv-save-taskmap")
    .addEventListener("click", async () => {
      try {
        await saveData(
          (current) => {
            current.settings.taskModels ||= {};
            for (const [task] of TASKS) {
              const provider = body
                .querySelector(`[data-task-provider="${task}"]`)
                .value.trim();
              const model = body
                .querySelector(`[data-task-model="${task}"]`)
                .value.trim();
              if (provider || model)
                current.settings.taskModels[task] = {
                  ...(current.settings.taskModels[task] || {}),
                  ...(provider ? { provider } : {}),
                  ...(model ? { model } : {}),
                };
              else delete current.settings.taskModels[task];
            }
          },
          { message: "Model map saved" },
        );
        await renderAdvanced(body, ctx);
      } catch (error) {
        toast(error.message, { error: true });
      }
    });

  // Budgets
  body
    .querySelector("#adv-save-budgets")
    .addEventListener("click", async () => {
      const warn = Number(body.querySelector("#adv-budget-warn").value);
      const block = Number(body.querySelector("#adv-budget-block").value);
      try {
        await saveData(
          (current) => {
            current.settings.budgetWarnUsd = Number.isFinite(warn) ? warn : 5;
            current.settings.budgetBlockUsd = Number.isFinite(block)
              ? block
              : 20;
          },
          { message: "Budgets saved" },
        );
      } catch (error) {
        toast(error.message, { error: true });
      }
    });

  // Agent internals
  body
    .querySelector("#adv-run-daily")
    .addEventListener("click", async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      button.textContent = "Starting...";
      try {
        await apiJson("/api/agent/run", { method: "POST", body: "{}" });
        toast("Daily job started in the background");
        setTimeout(async () => {
          if (body.querySelector("#adv-run-daily"))
            await renderAdvanced(body, ctx);
        }, 2500);
      } catch (error) {
        toast(error.message, { error: true });
        button.disabled = false;
        button.textContent = "Run daily job now";
      }
    });
  body.querySelector("#adv-refresh-runs").addEventListener("click", () => {
    renderAdvanced(body, ctx);
  });

  // Diagnostics
  let diagnosticsText = "";
  body
    .querySelector("#adv-load-diagnostics")
    .addEventListener("click", async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const bundle = await apiJson("/api/diagnostics");
        diagnosticsText = JSON.stringify(bundle, null, 2);
        const output = body.querySelector("#adv-diagnostics-output");
        output.hidden = false;
        output.textContent = diagnosticsText;
        body.querySelector("#adv-copy-diagnostics").disabled = false;
      } catch (error) {
        toast(error.message, { error: true });
      } finally {
        button.disabled = false;
      }
    });
  body
    .querySelector("#adv-copy-diagnostics")
    .addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(diagnosticsText);
        toast("Diagnostics copied");
      } catch {
        toast("Could not copy. Select the text and copy it manually.", {
          error: true,
        });
      }
    });

  // Cloud mode
  body.querySelector("#adv-save-mode").addEventListener("click", async () => {
    const mode = body.querySelector("#adv-mode").value;
    try {
      await apiJson("/api/settings/mode", {
        method: "POST",
        body: JSON.stringify({ mode }),
      });
      if (store.data) store.data.settings.mode = mode;
      toast(`Mode set to ${mode}`);
      await renderAdvanced(body, ctx);
    } catch (error) {
      toast(error.message, { error: true });
    }
  });
}
