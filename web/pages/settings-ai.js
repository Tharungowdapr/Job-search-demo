import { apiJson, downloadText, escapeHtml } from "../api.js";
import { saveData, saveProfile, setPaused, store } from "../store.js";
import { toast } from "../toast.js";
import { listText, toCsv } from "../components/format.js";
import { refreshStatus } from "../store.js";
import { SUBS, view, EMPLOYMENT_TYPES, PROVIDER_LABELS, FREE_POOL, yearsLabelText } from "./settings-shared.js";

async function renderAi(body, ctx) {
  body.innerHTML = `<div class="card"><div class="skeleton" style="height: 22px; width: 40%"></div><div class="skeleton" style="height: 80px; margin-top: 12px"></div></div>`;
  let llm = { providers: [], keys: [], routes: [], usage: [] };
  try {
    llm = await apiJson("/api/llm");
  } catch (error) {
    body.innerHTML = `<div class="card"><p role="alert">Could not load AI settings: ${escapeHtml(error.message)}</p></div>`;
    return;
  }
  const settings = store.data.settings;
  const choice = settings.aiChoice || (llm.routes?.length ? "keys" : "local");
  const localModel =
    settings.localModel ||
    settings.model ||
    (store.status && store.status.localModel) ||
    "";
  const keys = llm.keys || [];
  const routes = llm.routes || [];
  const usage = Array.isArray(llm.usage) ? llm.usage : [];
  const usageTotals = usage.reduce(
    (acc, row) => {
      acc.calls += 1;
      acc.input += Number(row.inputTokens || 0);
      acc.output += Number(row.outputTokens || 0);
      return acc;
    },
    { calls: 0, input: 0, output: 0 },
  );
  const privacyOn = settings.privacyMode === "local_only";

  body.innerHTML = `
    <div class="card stack">
      <div class="card-head">
        <div>
          <h2>How should AI help?</h2>
          <p class="muted small">Job scoring, resume reading and cover letters use this choice. You can change it any time.</p>
        </div>
      </div>
      <div class="stack-sm" role="radiogroup" aria-label="AI choice">
        <label class="check"><input type="radio" name="ai-choice" value="local" ${choice === "local" ? "checked" : ""} /><span><strong>Free on this computer</strong> - uses Ollama, no account and no cost.</span></label>
        <label class="check"><input type="radio" name="ai-choice" value="keys" ${choice === "keys" ? "checked" : ""} /><span><strong>Use my API keys</strong> - Groq, OpenAI, Gemini or others, with a fallback order.</span></label>
        <label class="check"><input type="radio" name="ai-choice" value="none" ${choice === "none" ? "checked" : ""} /><span><strong>Do not use AI</strong> - simple rules only; some features stay basic.</span></label>
      </div>
    </div>
    <div id="ai-detail" class="stack" style="margin-top: 16px"></div>
    <div class="card stack" style="margin-top: 16px" id="ai-usage-card">
      <div class="card-head">
        <div>
          <h3>Usage and budget</h3>
          <p class="muted small">${usageTotals.calls ? `${usageTotals.calls} model call${usageTotals.calls === 1 ? "" : "s"} recorded · ${usageTotals.input.toLocaleString()} input tokens · ${usageTotals.output.toLocaleString()} output tokens.` : "No model calls recorded yet."} Dollar cost is estimated only when a provider reports it.</p>
        </div>
      </div>
      <div class="form-grid">
        <label class="field"><span>Warn me above (USD)</span><input type="number" min="0" step="0.5" id="ai-budget-warn" value="${escapeHtml(String(settings.budgetWarnUsd ?? 5))}" /></label>
        <label class="field"><span>Stop above (USD)</span><input type="number" min="0" step="0.5" id="ai-budget-block" value="${escapeHtml(String(settings.budgetBlockUsd ?? 20))}" /></label>
      </div>
      <div class="btn-row"><button type="button" class="btn btn-secondary btn-sm" id="ai-budget-save">Save budgets</button></div>
      ${usage.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>When</th><th>Provider</th><th>Model</th><th>In</th><th>Out</th></tr></thead><tbody>${usage.slice(-5).reverse().map((row) => `<tr><td data-label="When">${escapeHtml(String(row.createdAt || "").slice(0, 16).replace("T", " "))}</td><td data-label="Provider">${escapeHtml(row.provider || "")}</td><td data-label="Model">${escapeHtml(row.model || "")}</td><td data-label="In">${escapeHtml(String(row.inputTokens ?? ""))}</td><td data-label="Out">${escapeHtml(String(row.outputTokens ?? ""))}</td></tr>`).join("")}</tbody></table></div>` : ""}
      <div class="small muted" id="ai-budget-status" role="status"></div>
    </div>
    <div class="card stack" style="margin-top: 16px" id="ai-privacy-card">
      <div class="card-head">
        <div>
          <h3>Privacy mode</h3>
          <p class="muted small">When this is on, resume reading, cover letters, outreach drafts, application answers, job scoring and email classification use only Ollama or providers marked private. Hosted free providers are skipped for those tasks.</p>
        </div>
      </div>
      <label class="check"><input type="checkbox" id="ai-privacy-local" ${privacyOn ? "checked" : ""} /><span><strong>Keep personal data local</strong> - send private tasks only to a local or private model.</span></label>
    </div>
  `;
  body.querySelectorAll('input[name="ai-choice"]').forEach((radio) =>
    radio.addEventListener("change", async () => {
      try {
        await saveData((current) => {
          current.settings.aiChoice = radio.value;
        });
        ctx.rerender();
      } catch (error) {
        toast(error.message, { error: true });
      }
    }),
  );
  body.querySelector("#ai-budget-save")?.addEventListener("click", async () => {
    const warn = Number(body.querySelector("#ai-budget-warn").value);
    const block = Number(body.querySelector("#ai-budget-block").value);
    try {
      await saveData((current) => {
        current.settings.budgetWarnUsd = Number.isFinite(warn) && warn >= 0 ? warn : 5;
        current.settings.budgetBlockUsd = Number.isFinite(block) && block >= 0 ? block : 20;
      });
      const status = body.querySelector("#ai-budget-status");
      if (status) status.textContent = "Budgets saved.";
      toast("Budgets saved");
    } catch (error) {
      toast(error.message, { error: true });
    }
  });
  body.querySelector("#ai-privacy-local")?.addEventListener("change", async (event) => {
    const on = event.currentTarget.checked;
    try {
      await saveData((current) => {
        current.settings.privacyMode = on ? "local_only" : "standard";
      });
      toast(on ? "Privacy mode is on" : "Privacy mode is off");
    } catch (error) {
      toast(error.message, { error: true });
    }
  });
  const detail = body.querySelector("#ai-detail");

  if (choice === "local") {
    detail.innerHTML = `
      <div class="card stack">
        <div class="card-head">
          <div>
            <h3>Free local AI (Ollama)</h3>
            <p class="muted small">Runs on this computer. Nothing about your profile leaves it. Install Ollama once from ollama.com/download, then check it here.</p>
          </div>
        </div>
        <div class="form-grid">
          <label class="field"><span>Ollama address</span><input type="url" id="ai-ollama-url" value="${escapeHtml(settings.ollamaUrl || "http://127.0.0.1:11434")}" /></label>
          <label class="field"><span>Model name</span><input type="text" id="ai-ollama-model" value="${escapeHtml(localModel)}" placeholder="qwen2.5:7b" /></label>
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-secondary" id="ai-check-ollama">Check Ollama</button>
          <button type="button" class="btn btn-primary" id="ai-setup-ollama">Download and use</button>
        </div>
        <div class="small muted" id="ai-ollama-status" role="status">Not checked yet. Press Check Ollama to see what is installed.</div>
      </div>
    `;
    const statusBox = detail.querySelector("#ai-ollama-status");
    const urlValue = () => detail.querySelector("#ai-ollama-url").value.trim();
    detail
      .querySelector("#ai-check-ollama")
      .addEventListener("click", async (event) => {
        const button = event.currentTarget;
        button.disabled = true;
        statusBox.innerHTML = `<span class="spinner"></span> Checking Ollama...`;
        try {
          const result = await apiJson("/api/agent/ollama/scan", {
            method: "POST",
            body: JSON.stringify({ baseUrl: urlValue() }),
          });
          if (!result.available) {
            statusBox.textContent = `Ollama is not running at ${result.baseUrl}. Install it from ollama.com/download and open it once, then check again.`;
          } else {
            const suggested = result.suggestion || {};
            statusBox.textContent = result.models.length
              ? `Ollama is ready. Installed: ${result.models.join(", ")}. Suggested: ${suggested.recommended || result.models[0]}.`
              : `Ollama is running but has no models yet. Press Download and use to get ${suggested.recommended || "a small model"}.`;
            if (!detail.querySelector("#ai-ollama-model").value)
              detail.querySelector("#ai-ollama-model").value =
                suggested.recommended || result.models[0] || "";
          }
        } catch (error) {
          statusBox.textContent = `Could not check Ollama: ${error.message}`;
        } finally {
          button.disabled = false;
        }
      });
    detail
      .querySelector("#ai-setup-ollama")
      .addEventListener("click", async (event) => {
        const button = event.currentTarget;
        const model = detail.querySelector("#ai-ollama-model").value.trim();
        if (!model) {
          toast("Type a model name first, or press Check Ollama.", {
            error: true,
          });
          return;
        }
        button.disabled = true;
        button.innerHTML = `<span class="spinner"></span> Preparing...`;
        statusBox.textContent = `Asking Ollama to download ${model}. This can take a few minutes...`;
        try {
          await apiJson("/api/agent/ollama/setup", {
            method: "POST",
            body: JSON.stringify({
              consent: true,
              pull: true,
              model,
              baseUrl: urlValue(),
            }),
          });
          await saveData((current) => {
            current.settings.aiChoice = "local";
            current.settings.ollamaUrl = urlValue();
            current.settings.model = model;
            current.settings.localModel = model;
            current.settings.provider = "ollama";
          });
          statusBox.textContent = `Ready. ${model} is set for scoring, reading resumes and writing.`;
          toast("Local AI is ready");
          ctx.rerender();
        } catch (error) {
          statusBox.textContent = `Setup failed: ${error.message}`;
          toast(error.message, { error: true });
        } finally {
          button.disabled = false;
          button.textContent = "Download and use";
        }
      });
    return;
  }

  if (choice === "none") {
    detail.innerHTML = `<div class="card"><p class="muted small">AI features are off. Scoring uses your saved rules and keywords only. Resume reading falls back to basic text matching.</p></div>`;
    return;
  }

  // API keys mode: one clear Main AI, plus an optional Backup AI.
  const info = llm.providerInfo || {};
  const providerOrder = [
    ...FREE_POOL.filter((id) => info[id] || PROVIDER_LABELS[id]),
    ...Object.keys(info).filter((id) => !FREE_POOL.includes(id)),
    ...Object.keys(PROVIDER_LABELS).filter(
      (id) => !info[id] && !FREE_POOL.includes(id),
    ),
  ].filter((id, index, list) => list.indexOf(id) === index);
  const labelFor = (provider) =>
    info[provider]?.label || PROVIDER_LABELS[provider] || provider;
  const keyUrlFor = (provider) => info[provider]?.keyUrl || "";
  const hintFor = (provider) => info[provider]?.hint || "";
  const modelPlaceholder = (provider) =>
    info[provider]?.placeholderModel || "model name";
  const activeKeys = keys.filter((key) => !key.disabled);
  const mainRoute = routes[0] || null;
  const backupRoutes = routes.slice(1);
  const keyOptions = (selected = "") =>
    activeKeys
      .map(
        (key) =>
          `<option value="${escapeHtml(key.id)}" ${key.id === selected ? "selected" : ""}>${escapeHtml(labelFor(key.provider))}${key.last4 ? ` (…${escapeHtml(key.last4)})` : ""}</option>`,
      )
      .join("");
  const routeRow = (route, index, title) => `
            <div class="provider-row">
              <div class="grow"><strong>${title}: ${escapeHtml(labelFor(route.provider))}</strong><span class="small muted"> ${escapeHtml(route.model)}</span></div>
              <button type="button" class="btn btn-secondary btn-sm" data-test-route="${index}">Test</button>
              <button type="button" class="btn btn-danger btn-sm" data-remove-route="${index}">Remove</button>
            </div>`;
  detail.innerHTML = `
    <div class="card stack">
      <div class="card-head">
        <div>
          <h3>Free pool</h3>
          <p class="muted small">Free-tier providers, in the order Northstar tries them: ${FREE_POOL.map((id) => escapeHtml(labelFor(id))).join(", ")}. Free limits change; check each provider page.</p>
        </div>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-primary btn-sm" id="ai-free-pool">Use free-pool order with my keys</button>
        <a class="btn btn-secondary btn-sm" href="${escapeHtml(keyUrlFor(FREE_POOL[0]) || "#")}" target="_blank" rel="noopener noreferrer">Get a free Groq key</a>
      </div>
      <div class="small muted" id="ai-free-pool-status" role="status"></div>
    </div>

    <div class="card stack" style="margin-top: 16px">
      <div class="card-head">
        <div>
          <h3>Step 1: Add one API key</h3>
          <p class="muted small">You only need one key. It is stored encrypted on this computer and never shown again.</p>
        </div>
      </div>
      ${
        keys.length
          ? `<div class="list">${keys
              .map(
                (key) => `
            <div class="provider-row">
              <div class="grow"><strong>${escapeHtml(labelFor(key.provider))}</strong>${key.id === mainRoute?.keyId ? ` <span class="badge badge-green">Main AI key</span>` : ""}<span class="small muted"> …${escapeHtml(key.last4 || "")}${key.disabled ? " · paused after an error" : ""}</span></div>
              <button type="button" class="btn btn-danger btn-sm" data-remove-key="${escapeHtml(key.id)}">Remove</button>
            </div>`,
              )
              .join("")}</div>`
          : `<p class="muted small">No keys saved yet.</p>`
      }
      <form class="stack-sm" id="ai-key-form">
        <div class="form-grid">
          <label class="field"><span>Provider</span>
            <select id="ai-key-provider">
              ${providerOrder
                .map(
                  (value) =>
                    `<option value="${value}">${escapeHtml(labelFor(value))}${info[value]?.tier === "free" ? " · free tier" : info[value]?.tier === "local" ? " · local" : " · paid"}</option>`,
                )
                .join("")}
            </select>
          </label>
          <label class="field"><span>API key</span><input type="password" id="ai-key-value" autocomplete="new-password" placeholder="Paste the key here" /></label>
        </div>
        <div class="row-between">
          <a href="${escapeHtml(keyUrlFor(providerOrder[0]) || "#")}" id="ai-key-link" target="_blank" rel="noopener noreferrer">Get a ${escapeHtml(labelFor(providerOrder[0]))} API key →</a>
          <div class="btn-row">
            <button type="button" class="btn btn-secondary btn-sm" id="ai-key-test">Test connection</button>
            <button type="submit" class="btn btn-secondary btn-sm">Save key</button>
          </div>
        </div>
        <div class="small muted" id="ai-key-hint">${escapeHtml(hintFor(providerOrder[0]))}</div>
        <div class="small muted" id="ai-key-test-status" role="status"></div>
      </form>
    </div>

    <div class="card stack" style="margin-top: 16px">
      <div class="card-head">
        <div>
          <h3>Step 2: Choose your Main AI</h3>
          <p class="muted small">Northstar uses this one model for scoring, resume reading and cover letters.</p>
        </div>
      </div>
      ${
        mainRoute
          ? routeRow(mainRoute, 0, "Main AI")
          : `<p class="muted small">No Main AI set yet. Pick a saved key and a model below.</p>`
      }
      <form class="stack-sm" id="ai-main-form">
        <div class="form-grid">
          <label class="field"><span>Main key</span><select id="ai-main-key">${keyOptions(mainRoute?.keyId) || `<option value="">Save a key in Step 1 first</option>`}</select></label>
          <label class="field"><span>Main model</span><input type="text" id="ai-main-model" value="${escapeHtml(mainRoute?.model || "")}" placeholder="${escapeHtml(modelPlaceholder(mainRoute?.provider || activeKeys[0]?.provider || "groq"))}" /></label>
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-secondary btn-sm" id="ai-main-load">Load models from provider</button>
          <button type="submit" class="btn btn-primary btn-sm">${mainRoute ? "Update Main AI" : "Save as Main AI"}</button>
        </div>
        <div class="small muted" id="ai-main-status" role="status"></div>
      </form>
    </div>

    <div class="card stack" style="margin-top: 16px">
      <div class="card-head">
        <div>
          <h3>Backup AI <span class="muted small">(optional)</span></h3>
          <p class="muted small">Only used when the Main AI fails. Leave empty if you do not need a fallback.</p>
        </div>
      </div>
      ${
        backupRoutes.length
          ? `<div class="list">${backupRoutes
              .map((route, i) => routeRow(route, i + 1, "Backup AI"))
              .join("")}</div>`
          : `<p class="muted small">No backup AI added.</p>`
      }
      <form class="stack-sm" id="ai-backup-form">
        <div class="form-grid">
          <label class="field"><span>Backup key</span><select id="ai-backup-key">${keyOptions() || `<option value="">Save a key in Step 1 first</option>`}</select></label>
          <label class="field"><span>Backup model</span><input type="text" id="ai-backup-model" placeholder="${escapeHtml(modelPlaceholder(activeKeys[0]?.provider || "groq"))}" /></label>
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-secondary btn-sm" id="ai-backup-load">Load models from provider</button>
          <button type="submit" class="btn btn-secondary btn-sm">Add Backup AI</button>
        </div>
        <div class="small muted" id="ai-backup-status" role="status"></div>
      </form>
      <div class="small muted" id="ai-route-status" role="status"></div>
    </div>
  `;
  const syncKeyLink = () => {
    const provider = detail.querySelector("#ai-key-provider").value;
    const link = detail.querySelector("#ai-key-link");
    const url = keyUrlFor(provider);
    link.textContent = url
      ? `Get a ${labelFor(provider)} API key →`
      : `${labelFor(provider)} docs`;
    link.href = url || "#";
    link.style.display = url ? "" : "none";
    detail.querySelector("#ai-key-hint").textContent = hintFor(provider);
    const mainModel = detail.querySelector("#ai-main-model");
    const backupModel = detail.querySelector("#ai-backup-model");
    if (mainModel && !mainModel.value)
      mainModel.placeholder = modelPlaceholder(provider);
    if (backupModel && !backupModel.value)
      backupModel.placeholder = modelPlaceholder(provider);
  };
  detail
    .querySelector("#ai-key-provider")
    .addEventListener("change", syncKeyLink);
  syncKeyLink();
  const saveRoutes = async (nextRoutes, message) => {
    try {
      const result = await apiJson("/api/llm/routes", {
        method: "PUT",
        body: JSON.stringify({ routes: nextRoutes }),
      });
      if (store.data) store.data.settings.aiChoice = "keys";
      await saveData((current) => {
        current.settings.aiChoice = "keys";
      });
      toast(message || "Models saved");
      void result;
      ctx.rerender();
    } catch (error) {
      toast(error.message, { error: true });
    }
  };
  detail.querySelector("#ai-free-pool")?.addEventListener("click", async () => {
    const statusBox = detail.querySelector("#ai-free-pool-status");
    const order = new Map(FREE_POOL.map((id, index) => [id, index]));
    const usedProviders = new Set();
    const picked = [];
    for (const key of [...activeKeys].sort(
      (a, b) => (order.get(a.provider) ?? 99) - (order.get(b.provider) ?? 99),
    )) {
      if (usedProviders.has(key.provider)) continue;
      const provider = info[key.provider] || {};
      const existing = routes.find((route) => route.keyId === key.id);
      const model =
        existing?.model ||
        (provider.staticModels || [])[0] ||
        provider.placeholderModel ||
        "";
      if (!model) continue;
      usedProviders.add(key.provider);
      picked.push({ provider: key.provider, model, keyId: key.id });
      if (picked.length >= 6) break;
    }
    if (!picked.length) {
      if (statusBox) statusBox.textContent = "Save at least one free-provider key first.";
      toast("Save a free-provider API key first.", { error: true });
      return;
    }
    await saveRoutes(
      picked,
      `Free pool saved: ${picked.map((route) => labelFor(route.provider)).join(", ")}`,
    );
  });
  detail.querySelectorAll("[data-remove-key]").forEach((button) =>
    button.addEventListener("click", async () => {
      const id = button.dataset.removeKey;
      button.disabled = true;
      try {
        await apiJson(`/api/llm/keys/${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
        const nextRoutes = routes.filter((route) => route.keyId !== id);
        if (nextRoutes.length !== routes.length)
          await apiJson("/api/llm/routes", {
            method: "PUT",
            body: JSON.stringify({ routes: nextRoutes }),
          });
        toast("Key removed");
        ctx.rerender();
      } catch (error) {
        toast(error.message, { error: true });
        button.disabled = false;
      }
    }),
  );
  detail.querySelector("#ai-key-test")?.addEventListener("click", async () => {
    const button = detail.querySelector("#ai-key-test");
    const statusBox = detail.querySelector("#ai-key-test-status");
    const provider = detail.querySelector("#ai-key-provider").value;
    const secret = detail.querySelector("#ai-key-value").value.trim();
    button.disabled = true;
    statusBox.textContent = "Testing connection...";
    try {
      const result = await apiJson("/api/llm/test-key", {
        method: "POST",
        body: JSON.stringify({ provider, secret }),
      });
      statusBox.textContent = `Connected in ${result.latencyMs} ms. ${result.models?.length || 0} models available.`;
    } catch (error) {
      statusBox.textContent = `Test failed: ${error.message}`;
    } finally {
      button.disabled = false;
    }
  });
  detail
    .querySelector("#ai-key-form")
    .addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = event.target.querySelector('button[type="submit"]');
      const provider = detail.querySelector("#ai-key-provider").value;
      const secret = detail.querySelector("#ai-key-value").value.trim();
      if (!secret) {
        toast("Paste your API key first.", { error: true });
        return;
      }
      button.disabled = true;
      try {
        await apiJson("/api/llm/keys", {
          method: "POST",
          body: JSON.stringify({ provider, secret }),
        });
        detail.querySelector("#ai-key-value").value = "";
        toast(`${labelFor(provider)} key saved`);
        ctx.rerender();
      } catch (error) {
        toast(error.message, { error: true });
        button.disabled = false;
      }
    });
  const loadModels = async (prefix) => {
    const keyId = detail.querySelector(`#ai-${prefix}-key`).value;
    const key = keys.find((item) => item.id === keyId);
    const statusBox = detail.querySelector(`#ai-${prefix}-status`);
    const button = detail.querySelector(`#ai-${prefix}-load`);
    if (!key) {
      toast("Save a key in Step 1 first.", { error: true });
      return;
    }
    button.disabled = true;
    statusBox.textContent = "Loading models...";
    try {
      const result = await apiJson(
        `/api/llm/models?provider=${encodeURIComponent(key.provider)}&keyId=${encodeURIComponent(key.id)}`,
      );
      const models = result.models || [];
      if (models.length) {
        detail.querySelector(`#ai-${prefix}-model`).value = models[0];
        statusBox.innerHTML = `Loaded ${models.length} model${models.length === 1 ? "" : "s"}. Pick one: <select id="ai-${prefix}-picked">${models
          .slice(0, 40)
          .map(
            (model) =>
              `<option value="${escapeHtml(model)}">${escapeHtml(model)}</option>`,
          )
          .join("")}</select>`;
        detail
          .querySelector(`#ai-${prefix}-picked`)
          .addEventListener("change", (event) => {
            detail.querySelector(`#ai-${prefix}-model`).value =
              event.target.value;
          });
        detail.querySelector(`#ai-${prefix}-picked`).value = models[0];
      } else {
        statusBox.textContent =
          "No model list returned. Type a model name manually.";
      }
    } catch (error) {
      statusBox.textContent = `Could not load models: ${error.message}`;
      toast(error.message, { error: true });
    } finally {
      button.disabled = false;
    }
  };
  detail
    .querySelector("#ai-main-load")
    .addEventListener("click", () => loadModels("main"));
  detail
    .querySelector("#ai-backup-load")
    .addEventListener("click", () => loadModels("backup"));
  detail
    .querySelector("#ai-main-form")
    .addEventListener("submit", async (event) => {
      event.preventDefault();
      const keyId = detail.querySelector("#ai-main-key").value;
      const model = detail.querySelector("#ai-main-model").value.trim();
      const key = keys.find((item) => item.id === keyId);
      if (!key) {
        toast("Save a key in Step 1 first.", { error: true });
        return;
      }
      if (!model) {
        toast("Type or load a model name first.", { error: true });
        return;
      }
      await saveRoutes(
        [{ provider: key.provider, model, keyId: key.id }, ...backupRoutes],
        "Main AI saved",
      );
    });
  detail
    .querySelector("#ai-backup-form")
    .addEventListener("submit", async (event) => {
      event.preventDefault();
      const keyId = detail.querySelector("#ai-backup-key").value;
      const model = detail.querySelector("#ai-backup-model").value.trim();
      const key = keys.find((item) => item.id === keyId);
      if (!key) {
        toast("Save a key in Step 1 first.", { error: true });
        return;
      }
      if (!model) {
        toast("Type or load a model name first.", { error: true });
        return;
      }
      await saveRoutes(
        [
          ...(mainRoute ? [mainRoute] : []),
          ...backupRoutes,
          { provider: key.provider, model, keyId: key.id },
        ],
        "Backup AI added",
      );
    });
  detail.querySelectorAll("[data-test-route]").forEach((button) =>
    button.addEventListener("click", async () => {
      const route = routes[Number(button.dataset.testRoute)];
      const statusBox = detail.querySelector("#ai-route-status");
      button.disabled = true;
      button.innerHTML = `<span class="spinner"></span>`;
      try {
        await apiJson("/api/llm/test", {
          method: "POST",
          body: JSON.stringify({ route }),
        });
        statusBox.textContent = `${route.model} answered on a test message. It is ready.`;
        toast("Connection works");
      } catch (error) {
        statusBox.textContent = `${route.model} failed: ${error.message}`;
        toast(error.message, { error: true });
      } finally {
        button.disabled = false;
        button.textContent = "Test";
      }
    }),
  );
  detail.querySelectorAll("[data-remove-route]").forEach((button) =>
    button.addEventListener("click", () => {
      const index = Number(button.dataset.removeRoute);
      saveRoutes(
        routes.filter((_, position) => position !== index),
        "Model removed",
      );
    }),
  );
}

export { renderAi };
