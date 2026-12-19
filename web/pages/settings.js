// Settings: a calm sub-menu. Advanced detail lives in settings-advanced.js.
import { apiJson, downloadText, escapeHtml } from "../api.js";
import { saveData, saveProfile, setPaused, store } from "../store.js";
import { toast } from "../toast.js";
import { listText, toCsv } from "../components/format.js";
import { renderAdvanced } from "./settings-advanced.js";
import { refreshStatus } from "../store.js";

const SUBS = [
  ["general", "General"],
  ["preferences", "Job preferences"],
  ["ai", "AI"],
  ["notifications", "Notifications"],
  ["connections", "Connections"],
  ["features", "Features"],
  ["data", "Data & privacy"],
  ["advanced", "Advanced"],
];

const view = { sub: "general" };
const EMPLOYMENT_TYPES = [
  ["full-time", "Full-time"],
  ["internship", "Internship"],
  ["part-time", "Part-time"],
  ["contract", "Contract"],
  ["freelance", "Freelance"],
];

function yearsLabelText(value) {
  const years = Number(value);
  if (!Number.isFinite(years) || years <= 0) return "Fresher only (0 years)";
  if (years >= 10) return "10+ years (no strong limit)";
  return `Up to ${years} year${years === 1 ? "" : "s"}`;
}

function renderGeneral(body, ctx) {
  const s = store.data.settings;
  const paused = Boolean(store.data.settings.paused || store.status?.paused);
  body.innerHTML = `
    <form class="card stack" id="settings-general-form">
      <div class="card-head">
        <div>
          <h2>Daily search</h2>
          <p class="muted small">When Northstar looks for new jobs and prepares your list.</p>
        </div>
        <button type="button" class="btn ${paused ? "btn-primary" : "btn-secondary"}" id="settings-pause">${paused ? "Resume" : "Pause everything"}</button>
      </div>
      <label class="check">
        <input type="checkbox" id="settings-schedule-enabled" ${s.scheduleEnabled ? "checked" : ""} />
        <span>Run a daily search at the time below</span>
      </label>
      <div class="form-grid">
        <label class="field"><span>Time</span><input type="time" id="settings-time" value="${escapeHtml(s.time || "08:00")}" /></label>
        <label class="field"><span>How often</span>
          <select id="settings-frequency">
            ${[
              ["daily", "Every day"],
              ["weekdays", "Weekdays only"],
              ["weekly", "Once a week (Monday)"],
            ]
              .map(
                ([value, label]) =>
                  `<option value="${value}" ${s.frequency === value ? "selected" : ""}>${label}</option>`,
              )
              .join("")}
          </select>
        </label>
        <label class="field"><span>Your time zone</span><input type="text" id="settings-timezone" value="${escapeHtml(s.timezone || "Asia/Kolkata")}" placeholder="Asia/Kolkata" /></label>
        <label class="field"><span>Jobs to review per day</span><input type="number" id="settings-limit" min="1" max="500" value="${escapeHtml(s.limit || 100)}" /></label>
      </div>

      <div class="btn-row">
        <button type="submit" class="btn btn-primary">Save</button>
      </div>
      <p class="small muted">A paused app does nothing until you press Resume. Pause also stops every background step.</p>
    </form>
    <section class="card stack" id="autostart-card">
      <div class="card-head">
        <div>
          <h2>Start Northstar when I sign in to Windows</h2>
          <p class="muted small">Keeps the app running in the background.</p>
        </div>
        <span class="badge" id="autostart-badge">Checking...</span>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-secondary btn-sm" id="autostart-enable">Turn on</button>
        <button type="button" class="btn btn-danger btn-sm" id="autostart-disable">Turn off</button>
        <button type="button" class="btn btn-secondary btn-sm" id="autostart-repair" hidden>Repair</button>
      </div>
      <p class="small muted" id="autostart-note"></p>
    </section>
  `;
  const autostartBadge = body.querySelector("#autostart-badge");
  const autostartNote = body.querySelector("#autostart-note");
  const autostartRepair = body.querySelector("#autostart-repair");
  const refreshAutostart = async () => {
    try {
      const s = await apiJson("/api/autostart/status");
      autostartBadge.textContent =
        s.status === "enabled"
          ? "On"
          : s.status === "needs_repair"
            ? "Needs repair"
            : s.supported
              ? "Off"
              : "Not supported";
      autostartRepair.hidden = s.status !== "needs_repair";
      autostartNote.textContent = s.needsRepair
        ? "The task points to an old folder or Node path. Press Repair."
        : s.message || "";
    } catch {
      autostartBadge.textContent = "Unknown";
    }
  };
  refreshAutostart();
  body
    .querySelector("#autostart-enable")
    ?.addEventListener("click", async () => {
      const r = await apiJson("/api/autostart/enable", {
        method: "POST",
        body: "{}",
      });
      toast(
        r.ok ? "Autostart turned on" : r.error || "Could not turn on autostart",
        { error: !r.ok },
      );
      refreshAutostart();
    });
  body
    .querySelector("#autostart-disable")
    ?.addEventListener("click", async () => {
      const r = await apiJson("/api/autostart/disable", {
        method: "POST",
        body: "{}",
      });
      toast(
        r.ok
          ? "Autostart turned off"
          : r.error || "Could not turn off autostart",
        { error: !r.ok },
      );
      refreshAutostart();
    });
  body
    .querySelector("#autostart-repair")
    ?.addEventListener("click", async () => {
      const r = await apiJson("/api/autostart/repair", {
        method: "POST",
        body: "{}",
      });
      toast(r.ok ? "Autostart repaired" : r.error || "Repair failed", {
        error: !r.ok,
      });
      refreshAutostart();
    });
  body
    .querySelector("#settings-pause")
    .addEventListener("click", async (event) => {
      event.currentTarget.disabled = true;
      try {
        await setPaused(!paused);
        ctx.rerender();
      } catch (error) {
        toast(error.message, { error: true });
        event.currentTarget.disabled = false;
      }
    });
  body
    .querySelector("#settings-general-form")
    .addEventListener("submit", async (event) => {
      event.preventDefault();
      const payload = {
        scheduleEnabled: body.querySelector("#settings-schedule-enabled")
          .checked,
        time: body.querySelector("#settings-time").value || "08:00",
        frequency: body.querySelector("#settings-frequency").value,
        timezone:
          body.querySelector("#settings-timezone").value.trim() ||
          "Asia/Kolkata",
        limit: Math.max(
          1,
          Number(body.querySelector("#settings-limit").value) || 100,
        ),
      };
      try {
        await saveData(
          (current) => {
            Object.assign(current.settings, payload);
          },
          { message: "Settings saved" },
        );
        await refreshStatus();
        ctx.rerender();
      } catch (error) {
        toast(error.message, { error: true });
      }
    });
}

function presetRegions(prefs = {}) {
  if (Array.isArray(prefs.regions) && prefs.regions.length)
    return prefs.regions;
  const min = prefs.minimumCompensation;
  return [
    {
      id: "india",
      label: "India (Bengaluru + remote)",
      countries: ["IN"],
      cities: ["Bengaluru"],
      remoteScope: "country",
      minPay:
        min && min.currency === "INR"
          ? {
              amount: min.amount,
              currency: "INR",
              period: min.basis === "monthly" ? "month" : "year",
            }
          : { amount: 2000000, currency: "INR", period: "year" },
      enabled: true,
    },
    {
      id: "abroad",
      label: "Abroad (non-India + worldwide remote)",
      countries: ["US", "GB", "CA", "DE", "NL", "SG", "AE", "AU"],
      cities: [],
      remoteScope: "worldwide",
      minPay:
        min && min.currency !== "INR"
          ? { amount: min.amount, currency: min.currency, period: "year" }
          : { amount: 90000, currency: "USD", period: "year" },
      enabled: false,
    },
    {
      id: "remote",
      label: "Remote (worldwide)",
      countries: [],
      cities: [],
      remoteScope: "worldwide",
      minPay: null,
      enabled: true,
    },
  ];
}

function renderPreferences(body, ctx) {
  const profile = store.data.structuredProfile;
  const prefs = profile.preferences || {};
  const regions = presetRegions(prefs);
  const abroad = prefs.abroadOptions || {};
  body.innerHTML = `
    <form class="card stack" id="settings-preferences-form">
      <div class="card-head">
        <div>
          <h2>What you are looking for</h2>
          <p class="muted small">Used to score and filter every job.</p>
        </div>
      </div>
      <div class="form-grid">
        <label class="field full"><span>Roles you want</span><input type="text" id="pref-roles" value="${escapeHtml((prefs.roleFamilies || []).join(", "))}" placeholder="software-engineer, backend, ml-engineer" /><small>Separate with commas. Use families or words.</small></label>
        <label class="field full"><span>Job title words to watch</span><input type="text" id="pref-title-keywords" value="${escapeHtml((prefs.titleKeywords || []).join(", "))}" placeholder="Software Engineer, Backend, Machine Learning" /></label>
        <label class="field full"><span>Job title words to avoid</span><input type="text" id="pref-avoid-title" value="${escapeHtml((prefs.avoidTitleKeywords || []).join(", "))}" placeholder="Senior, Staff, Manager" /></label>
        <label class="field full"><span>Places you want</span><input type="text" id="pref-locations" value="${escapeHtml((prefs.locations || []).join(", "))}" placeholder="Bengaluru, Remote from India, Hyderabad" /></label>
        <div class="field full">
          <span>Your regions and pay targets</span>
          <div class="stack-sm">
            ${regions
              .map(
                (r) => `
              <div class="card" data-region-id="${escapeHtml(r.id)}" style="padding:10px">
                <label class="check"><input type="checkbox" data-region-field="enabled" ${r.enabled !== false ? "checked" : ""} /><span><strong>${escapeHtml(r.label)}</strong></span></label>
                <div class="form-grid" style="margin-top:8px">
                  <label class="field"><span>Countries (codes, comma separated)</span><input type="text" data-region-field="countries" value="${escapeHtml((r.countries || []).join(", "))}" /></label>
                  <label class="field"><span>Cities</span><input type="text" data-region-field="cities" value="${escapeHtml((r.cities || []).join(", "))}" /></label>
                  <label class="field"><span>Lowest pay</span><input type="number" data-region-field="amount" min="0" value="${r.minPay ? r.minPay.amount : ""}" placeholder="No limit" /></label>
                  <label class="field"><span>Currency / period</span>
                    <select data-region-field="currencyPeriod">
                      ${[
                        ["INR", "year"],
                        ["INR", "month"],
                        ["USD", "year"],
                        ["EUR", "year"],
                        ["GBP", "year"],
                      ]
                        .map(
                          ([c, p]) =>
                            `<option value="${c}|${p}" ${r.minPay && r.minPay.currency === c && (r.minPay.period || "year") === p ? "selected" : ""}>${c} per ${p}</option>`,
                        )
                        .join("")}
                    </select>
                  </label>
                </div>
              </div>
            `,
              )
              .join("")}
          </div>
          <small>Off by default for Abroad. Turn it on to include jobs outside India.</small>
        </div>
        <label class="check"><input type="checkbox" id="pref-visa" ${abroad.requireVisaOrRelocationMention !== false ? "checked" : ""} /><span>Abroad jobs must mention visa or relocation support</span></label>
        <label class="check"><input type="checkbox" id="pref-unknown-pay" ${abroad.showUnknownPay !== false ? "checked" : ""} /><span>Keep jobs when pay is not listed</span></label>
        <label class="field full"><span>Work authorization notes</span><input type="text" id="pref-work-auth" value="${escapeHtml(abroad.workAuthorization || "")}" placeholder="e.g. Indian citizen, needs sponsorship" /></label>
      </div>
      <div class="row">
        <label class="check"><input type="checkbox" id="pref-remote" ${prefs.remoteFromIndia !== false ? "checked" : ""} /><span>Open to remote roles</span></label>
        <label class="check"><input type="checkbox" id="pref-relocation" ${prefs.relocation !== false ? "checked" : ""} /><span>Open to moving city or country</span></label>
      </div>
      <div class="field">
        <span>Employment type (pick one or more)</span>
        <div class="check-grid">
          ${EMPLOYMENT_TYPES.map(
            ([value, label]) =>
              `<label class="check"><input type="checkbox" data-pref-employment="${value}" ${(prefs.employmentTypes || []).includes(value) ? "checked" : ""} /><span>${label}</span></label>`,
          ).join("")}
        </div>
        <small>Leave all empty to allow any type.</small>
      </div>
      <label class="field" style="max-width: 360px">
        <span>Experience a job can ask for: <strong id="pref-years-label">${escapeHtml(yearsLabelText(prefs.maxYearsExperience ?? 0))}</strong></span>
        <input type="range" id="pref-years" min="0" max="10" step="1" value="${Math.min(10, Math.max(0, Number(prefs.maxYearsExperience) || 0))}" />
        <small>Pick 0 if you are a fresher. Jobs that ask for more years get a lower score.</small>
      </label>
      <label class="field" style="max-width: 220px"><span>Graduation year</span><input type="text" id="pref-batch" maxlength="4" value="${escapeHtml(prefs.batchYear || "")}" placeholder="2027" /></label>

      <details class="collapsible">
        <summary>More preferences<span class="meta">avoid list, words, notice</span></summary>
        <div class="collapsible-body">
          <label class="field"><span>Companies to avoid</span><input type="text" id="pref-blacklist" value="${escapeHtml((prefs.blacklistCompanies || []).join(", "))}" placeholder="Company A, Company B" /></label>
          <label class="field"><span>Words you want in a job</span><input type="text" id="pref-must" value="${escapeHtml((prefs.mustHaveKeywords || []).join(", "))}" placeholder="Python, backend" /></label>
          <label class="field"><span>Words you do not want</span><input type="text" id="pref-avoid" value="${escapeHtml((prefs.avoidKeywords || []).join(", "))}" placeholder="Sales, support" /></label>
          <label class="field"><span>Notice period</span><input type="text" id="pref-notice" value="${escapeHtml(prefs.noticePeriod || "")}" placeholder="30 days" /></label>
        </div>
      </details>

      <div class="btn-row">
        <button type="submit" class="btn btn-primary">Save preferences</button>
      </div>
    </form>
  `;
  const prefYears = body.querySelector("#pref-years");
  prefYears.addEventListener("input", () => {
    body.querySelector("#pref-years-label").textContent = yearsLabelText(
      prefYears.value,
    );
  });
  body
    .querySelector("#settings-preferences-form")
    .addEventListener("submit", async (event) => {
      event.preventDefault();
      const next = structuredClone(store.data.structuredProfile);
      next.preferences ||= {};
      next.preferences.roleFamilies = listText(
        body.querySelector("#pref-roles").value,
      );
      next.preferences.locations = listText(
        body.querySelector("#pref-locations").value,
      );
      next.preferences.remoteFromIndia =
        body.querySelector("#pref-remote").checked;
      next.preferences.relocation =
        body.querySelector("#pref-relocation").checked;
      next.preferences.batchYear = body
        .querySelector("#pref-batch")
        .value.trim()
        .slice(0, 4);
      next.preferences.blacklistCompanies = listText(
        body.querySelector("#pref-blacklist").value,
      );
      next.preferences.mustHaveKeywords = listText(
        body.querySelector("#pref-must").value,
      );
      next.preferences.avoidKeywords = listText(
        body.querySelector("#pref-avoid").value,
      );
      next.preferences.noticePeriod = body
        .querySelector("#pref-notice")
        .value.trim();
      next.preferences.employmentTypes = [
        ...body.querySelectorAll("[data-pref-employment]:checked"),
      ].map((box) => box.dataset.prefEmployment);
      next.preferences.maxYearsExperience = Math.min(
        10,
        Math.max(0, Number(body.querySelector("#pref-years").value) || 0),
      );
      next.preferences.titleKeywords = listText(
        body.querySelector("#pref-title-keywords").value,
      );
      next.preferences.avoidTitleKeywords = listText(
        body.querySelector("#pref-avoid-title").value,
      );
      next.preferences.regions = [
        ...body.querySelectorAll("[data-region-id]"),
      ].map((card) => {
        const value = (name) =>
          card.querySelector(`[data-region-field="${name}"]`);
        const past = value("currencyPeriod").value.split("|");
        const amount = Number(value("amount").value);
        return {
          id: card.dataset.regionId,
          label: card.querySelector("strong").textContent.trim(),
          countries: listText(value("countries").value).map((c) =>
            c.toUpperCase(),
          ),
          cities: listText(value("cities").value),
          remoteScope:
            card.dataset.regionId === "india" ? "country" : "worldwide",
          minPay:
            Number.isFinite(amount) && amount > 0
              ? {
                  amount,
                  currency: past[0] || "INR",
                  period: past[1] || "year",
                }
              : null,
          enabled: value("enabled").checked,
        };
      });
      const firstEnabled = next.preferences.regions.find(
        (r) => r.enabled && r.minPay,
      );
      next.preferences.minimumCompensation = firstEnabled
        ? {
            amount: firstEnabled.minPay.amount,
            currency: firstEnabled.minPay.currency,
            basis:
              firstEnabled.minPay.period === "month" ? "monthly" : "annual",
          }
        : null;
      next.preferences.abroadOptions = {
        requireVisaOrRelocationMention:
          body.querySelector("#pref-visa").checked,
        showUnknownPay: body.querySelector("#pref-unknown-pay").checked,
        workAuthorization: body.querySelector("#pref-work-auth").value.trim(),
      };
      try {
        await saveProfile(next);
        ctx.rerender();
      } catch (error) {
        toast(error.message, { error: true });
      }
    });
}

const PROVIDER_LABELS = {
  groq: "Groq",
  openai: "OpenAI",
  anthropic: "Anthropic",
  gemini: "Google Gemini",
  openrouter: "OpenRouter",
  mistral: "Mistral",
  cerebras: "Cerebras",
  nvidia: "NVIDIA NIM",
  github: "GitHub Models",
  cloudflare: "Cloudflare Workers AI",
  zai: "Z.ai / Zhipu GLM",
  sambanova: "SambaNova",
  huggingface: "Hugging Face Inference",
  ollama: "Ollama (local)",
};

const FREE_POOL = [
  "groq", "cerebras", "gemini", "openrouter", "mistral", "nvidia",
  "github", "cloudflare", "zai", "sambanova", "huggingface", "ollama",
];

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

async function renderConnections(body, ctx) {
  body.innerHTML = `<div class="card"><div class="skeleton" style="height: 22px; width: 40%"></div><div class="skeleton" style="height: 80px; margin-top: 12px"></div></div>`;
  const [google, config, mcp] = await Promise.all([
    apiJson("/api/google/status").catch(() => ({
      configured: false,
      connected: false,
      email: "",
      lastSyncAt: null,
    })),
    apiJson("/api/config").catch(() => ({
      gmailConfigured: false,
      gmailClientId: "",
    })),
    apiJson("/api/mcp").catch(() => ({ presets: [], connectors: [] })),
  ]);
  const presets = (mcp.presets || []).filter(
    (preset) => !preset.disabled && preset.url,
  );
  const connectors = mcp.connectors || [];
  const googleConfigured = Boolean(google.configured || config.gmailConfigured);
  const connectorCard = (preset) => {
    const existing = connectors.find((item) => item.presetId === preset.id);
    const connected = existing && existing.status === "connected";
    return `<article class="card card-tight">
      <div class="row-between">
        <div class="grow">
          <strong>${escapeHtml(preset.name)}</strong>
          <div class="small muted">${escapeHtml(connected ? "Connected" : existing?.status === "signing_in" ? "Waiting for sign-in" : existing ? "Added, not connected yet" : "Not connected")}${existing?.lastError ? ` · Last problem: ${escapeHtml(existing.lastError)}` : ""}</div>
          <div class="small muted">${escapeHtml(preset.note || "")}</div>
        </div>
        <div class="btn-row">
          ${
            existing
              ? `<button type="button" class="btn btn-primary btn-sm" data-connect-preset="${escapeHtml(preset.id)}">${connected ? "Reconnect" : "Connect"}</button>
                 <button type="button" class="btn btn-danger btn-sm" data-disconnect-connector="${escapeHtml(existing.id)}">Disconnect</button>`
              : `<button type="button" class="btn btn-secondary btn-sm" data-connect-preset="${escapeHtml(preset.id)}">Connect</button>`
          }
        </div>
      </div>
    </article>`;
  };
  const googleError = sessionStorage.getItem("northstar-google-error") || "";
  const consoleLinks = google.consoleLinks || {};
  const consentUrl =
    consoleLinks.consent ||
    "https://console.cloud.google.com/apis/credentials/consent";
  const credentialsUrl =
    consoleLinks.credentials ||
    "https://console.cloud.google.com/apis/credentials";
  const googleRedirectUri = `${window.location.origin}/oauth/google/callback`;
  body.innerHTML = `
    <div class="stack">
      <div class="notice">Each service signs in here separately. Sign-ins from ChatGPT or Claude do not carry over.</div>
      ${
        googleError === "access_denied"
          ? `<div class="notice notice-red" role="alert">
               <strong>Google blocked sign-in: 403 access_denied</strong>
               <p class="small" style="margin: 6px 0">Your Google Cloud app is in <strong>Testing</strong> mode, so Google only lets accounts you added as Test users sign in. This is not a Northstar problem and cannot be fixed from inside the app.</p>
               <ol class="checklist-bullets small">
                 <li>Open the <a href="${escapeHtml(consentUrl)}" target="_blank" rel="noopener noreferrer">OAuth consent screen / Audience page</a>.</li>
                 <li>Under <strong>Test users</strong>, click <strong>Add users</strong> and add the exact Google account you sign in with (for example <code>tharun2005328@gmail.com</code> and <code>tharungowdapr@gmail.com</code>). Save.</li>
                 <li>Wait a minute, then come back here and press <strong>Connect Google</strong> again using that same account.</li>
                 <li>Still blocked? On the same page set <strong>Publishing status</strong> to <strong>In production</strong> (personal use). You may see a warning you can pass with <strong>Advanced → Go to jobsearch</strong>.</li>
               </ol>
             </div>`
          : ""
      }
      ${
        googleError === "secret"
          ? `<div class="notice notice-red" role="alert">
               <strong>Google needs a client secret</strong>
               <p class="small" style="margin: 6px 0">Your OAuth client is a Web application type, which requires a client secret. Google rejected the sign-in because none was provided.</p>
               <ol class="checklist-bullets small">
                 <li>Open <a href="${escapeHtml(credentialsUrl)}" target="_blank" rel="noopener noreferrer">Google Cloud Credentials</a> and click your OAuth client.</li>
                 <li>Copy the <strong>Client secret</strong> value.</li>
                 <li>Expand <strong>Change Google credentials</strong> below, paste both the client ID and secret, and press Save.</li>
                 <li>Press <strong>Connect Google</strong> again.</li>
               </ol>
               <p class="small" style="margin: 6px 0">You can also create an OAuth client of type <strong>Desktop app</strong> in Google Cloud Console. Note: Google's token endpoint still asks for the client secret for Desktop app clients in most cases, even with PKCE. Paste both the client ID and the client secret.</p>
             </div>`
          : ""
      }

      <section class="card stack">
        <div class="card-head">
          <div>
            <h3>Google: Gmail, Calendar and Sheets</h3>
            <p class="muted small">Reads job-related email, adds interview events to your calendar, and can sync your tracker to Sheets. Nothing is sent without your OK.</p>
          </div>
          <span class="badge ${google.connected ? "badge-green" : googleConfigured ? "badge-amber" : ""}">${google.connected ? `Connected${google.email ? `: ${escapeHtml(google.email)}` : ""}` : googleConfigured ? "Ready to connect" : "Needs setup"}</span>
        </div>
        ${
          googleConfigured
            ? `<div class="btn-row">
                 ${
                   google.connected
                     ? `<button type="button" class="btn btn-secondary btn-sm" id="google-sync">Sync mail now</button>`
                     : ""
                 }
                 <button type="button" class="btn btn-primary btn-sm" id="google-connect">${google.connected ? "Reconnect" : "Connect Google"}</button>
               </div>
               <div class="small muted" role="status" id="google-status">${google.lastSyncAt ? `Last mail sync: ${escapeHtml(new Date(google.lastSyncAt).toLocaleString())}` : ""}</div>
               <p class="small muted" style="margin: 0">If Google shows <strong>redirect_uri_mismatch</strong>, open <a href="${escapeHtml(credentialsUrl)}" target="_blank" rel="noopener noreferrer">Google Cloud Credentials</a>, edit this OAuth client, and add this exact <strong>Authorized redirect URI</strong>: <code>${escapeHtml(googleRedirectUri)}</code></p>
               <details class="collapsible">
                 <summary>Change Google credentials<span class="meta">client ID and secret</span></summary>
                 <div class="collapsible-body">
                   <form class="stack-sm" id="google-creds-form">
                     <label class="field"><span>Google client ID</span><input type="text" id="google-client-id" value="${escapeHtml(config.gmailClientId || "")}" placeholder="123456-abc.apps.googleusercontent.com" /></label>
                     <label class="field"><span>Google client secret (required for Web app type clients)</span><input type="password" id="google-client-secret" placeholder="Leave blank to keep the saved one" autocomplete="new-password" /></label>
                   ${config.gmailClientSecretPresent ? "" : `<p class="small muted" style="margin: 0; color: var(--color-warning, #b45309)">No client secret saved. If your OAuth client is a Web application type, sign-in will fail without it.</p>`}
                     <div class="btn-row"><button type="submit" class="btn btn-secondary btn-sm">Save</button></div>
                   </form>
                 </div>
               </details>
               <details class="collapsible">
                 <summary>What Google asks for<span class="meta">permissions</span></summary>
                 <div class="collapsible-body"><ul class="checklist-bullets"><li>Read job-related email</li><li>Create drafts and send email only if you turn it on</li><li>Add interview and deadline events to your calendar</li><li>Save your tracker to a Google Sheet if you use it</li></ul></div>
               </details>`
            : `<div class="notice notice-amber">Google sign-in needs a free Google Cloud client ID once. Paste it here - both the client ID and secret are stored encrypted on this computer.</div>
               <form class="stack-sm" id="google-creds-form" style="margin-top: 8px">
                 <label class="field"><span>Google client ID</span><input type="text" id="google-client-id" value="${escapeHtml(config.gmailClientId || "")}" placeholder="123456-abc.apps.googleusercontent.com" /></label>
                 <label class="field"><span>Google client secret</span><input type="password" id="google-client-secret" placeholder="Paste the secret from the same credentials page" autocomplete="new-password" /></label>
                 <div class="btn-row"><button type="submit" class="btn btn-primary btn-sm">Save Google credentials</button></div>
               </form>
               <details class="collapsible">
                 <summary>Exact setup steps<span class="meta">about 5 minutes, free</span></summary>
                 <div class="collapsible-body">
                   <ol class="checklist-bullets">
                     <li>Open <a href="${escapeHtml(credentialsUrl)}" target="_blank" rel="noopener noreferrer">Google Cloud Credentials</a> and create a project (or pick one).</li>
                     <li>Enable the Gmail API and Google Calendar API from the API Library.</li>
                     <li>Open <a href="${escapeHtml(consentUrl)}" target="_blank" rel="noopener noreferrer">OAuth consent screen / Audience</a>, choose External if asked, and under <strong>Test users</strong> add the Gmail address you sign in with.</li>
                     <li>Back on Credentials, create an OAuth client ID of type "Web application".</li>
                     <li>Under <strong>Authorized redirect URIs</strong>, add this exact link: <code>${escapeHtml(googleRedirectUri)}</code></li>
                     <li>Paste the client ID (ends with .apps.googleusercontent.com) and the client secret above, then Save.</li>
                     <li>Press Connect Google and sign in with the account you added as a test user.</li>
                   </ol>
                 </div>
               </details>`
        }
      </section>

      <section class="stack">
        <div>
          <h3>Job sites and work tools</h3>
          <p class="muted small">Connectors are optional. Each one signs in here and asks before any action. LinkedIn, Naukri, Glassdoor and Indeed stay manual: use alert emails or open them yourself.</p>
        </div>
        ${presets.map(connectorCard).join("") || `<p class="muted small">No connector options were loaded.</p>`}
        <details class="collapsible">
          <summary>Custom connector<span class="meta">advanced</span></summary>
          <div class="collapsible-body">
            <label class="field"><span>Connector address</span><input type="url" id="connector-custom-url" placeholder="https://example.com/mcp" /></label>
            <label class="field"><span>Name (optional)</span><input type="text" id="connector-custom-name" maxlength="80" placeholder="My job board" /></label>
            <div><button type="button" class="btn btn-secondary btn-sm" id="connector-custom-add">Add and connect</button></div>
          </div>
        </details>
      </section>
    </div>
  `;
  body
    .querySelector("#google-connect")
    ?.addEventListener("click", async (event) => {
      sessionStorage.removeItem("northstar-google-error");
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const result = await apiJson("/api/google/connect", {
          method: "POST",
          body: "{}",
        });
        if (!result.url)
          throw new Error("Google sign-in link was not returned.");
        toast("Opening Google sign-in...");
        window.location.href = result.url;
      } catch (error) {
        toast(error.message, { error: true });
        button.disabled = false;
      }
    });
  body
    .querySelector("#google-creds-form")
    ?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const clientId = body.querySelector("#google-client-id").value.trim();
      const secret = body.querySelector("#google-client-secret").value.trim();
      if (!clientId) {
        toast("Paste your Google client ID first.", { error: true });
        return;
      }
      try {
        await apiJson("/api/google/credentials", {
          method: "POST",
          body: JSON.stringify({ clientId, clientSecret: secret || undefined }),
        });
        toast("Google credentials saved in the encrypted vault");
        await renderConnections(body, ctx);
      } catch (error) {
        toast(error.message, { error: true });
      }
    });
  body
    .querySelector("#google-sync")
    ?.addEventListener("click", async (event) => {
      const button = event.currentTarget;
      const status = body.querySelector("#google-status");
      button.disabled = true;
      status.innerHTML = `<span class="spinner"></span> Reading job-related email...`;
      try {
        const result = await apiJson("/api/google/sync", {
          method: "POST",
          body: "{}",
        });
        status.textContent = result.message || "Mail sync finished.";
        toast("Mail sync finished");
      } catch (error) {
        status.textContent = `Sync failed: ${error.message}`;
        toast(error.message, { error: true });
      } finally {
        button.disabled = false;
      }
    });
  body.querySelectorAll("[data-connect-preset]").forEach((button) =>
    button.addEventListener("click", async () => {
      const presetId = button.dataset.connectPreset;
      button.disabled = true;
      button.innerHTML = `<span class="spinner"></span>`;
      try {
        const existing = connectors.find((item) => item.presetId === presetId);
        let connectorId = existing?.id;
        if (!connectorId) {
          const created = await apiJson("/api/mcp/connectors", {
            method: "POST",
            body: JSON.stringify({ presetId }),
          });
          connectorId = created.connector.id;
        }
        const result = await apiJson(
          `/api/mcp/connectors/${connectorId}/connect`,
          {
            method: "POST",
            body: "{}",
          },
        );
        if (result.authorizationUrl) {
          toast("Opening sign-in...");
          window.location.href = result.authorizationUrl;
          return;
        }
        toast("Connected");
        await renderConnections(body, ctx);
      } catch (error) {
        toast(error.message, { error: true });
        await renderConnections(body, ctx);
      }
    }),
  );
  body.querySelectorAll("[data-disconnect-connector]").forEach((button) =>
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        await apiJson(
          `/api/mcp/connectors/${button.dataset.disconnectConnector}/disconnect`,
          { method: "POST", body: "{}" },
        );
        toast("Disconnected");
        await renderConnections(body, ctx);
      } catch (error) {
        toast(error.message, { error: true });
        button.disabled = false;
      }
    }),
  );
  body
    .querySelector("#connector-custom-add")
    ?.addEventListener("click", async (event) => {
      const button = event.currentTarget;
      const url = body.querySelector("#connector-custom-url").value.trim();
      const name = body.querySelector("#connector-custom-name").value.trim();
      if (!url) {
        toast("Type the connector address first.", { error: true });
        return;
      }
      button.disabled = true;
      try {
        const created = await apiJson("/api/mcp/connectors", {
          method: "POST",
          body: JSON.stringify({ url, name }),
        });
        const result = await apiJson(
          `/api/mcp/connectors/${created.connector.id}/connect`,
          {
            method: "POST",
            body: "{}",
          },
        );
        if (result.authorizationUrl) {
          toast("Opening sign-in...");
          window.location.href = result.authorizationUrl;
          return;
        }
        toast("Connector added");
        await renderConnections(body, ctx);
      } catch (error) {
        toast(error.message, { error: true });
        button.disabled = false;
      }
    });
}

async function renderData(body, ctx) {
  let backups = [];
  try {
    backups = (await apiJson("/api/backups")).backups || [];
  } catch {
    backups = [];
  }
  body.innerHTML = `
    <div class="stack">
      <section class="card stack">
        <div>
          <h3>What leaves this computer</h3>
          <p class="muted small">Only these things, and only when you set them up:</p>
          <ul class="checklist-bullets">
            <li>Your AI provider gets the text it is asked to read (only if you use API keys).</li>
            <li>Job sites get search requests when you press Search now.</li>
            <li>Your phone or email alert service gets alert text (only if you turn alerts on).</li>
            <li>Google gets email and calendar requests (only after you connect it).</li>
          </ul>
          <p class="muted small" style="margin-top: 8px">Your resume files, profile, answers and applications stay on this computer.</p>
        </div>
      </section>

      <section class="card stack">
        <h3>Your data</h3>
        <div class="btn-row">
          <button type="button" class="btn btn-secondary" id="data-download">Download my data</button>
          <button type="button" class="btn btn-secondary" id="data-backup">Create a save point</button>
          <button type="button" class="btn btn-secondary" id="data-export-csv">Export applications as CSV</button>
        </div>
        ${
          backups.length
            ? `<div class="field"><span>Restore a save point</span>
                 <div class="row">
                   <select id="data-backup-select" style="max-width: 320px">${backups
                     .slice(0, 10)
                     .map(
                       (backup) =>
                         `<option value="${escapeHtml(backup.name)}">${escapeHtml(backup.name)} · ${escapeHtml(
                           String(backup.createdAt || backup.at || "")
                             .slice(0, 16)
                             .replace("T", " "),
                         )}</option>`,
                     )
                     .join("")}</select>
                   <button type="button" class="btn btn-secondary btn-sm" id="data-restore-backup">Restore</button>
                 </div>
               </div>`
            : `<p class="muted small">No save points yet.</p>`
        }
        <details class="collapsible">
          <summary>Restore from a downloaded file<span class="meta">JSON backup</span></summary>
          <div class="collapsible-body">
            <label class="field"><span>Backup file</span><input type="file" id="data-restore-file" accept="application/json,.json" /></label>
            <p class="small muted">This replaces your current jobs, profile and settings with the file contents.</p>
          </div>
        </details>
        <div class="notice notice-red">
          <strong>Delete everything</strong>
          <p class="small" style="margin-bottom: 8px">Removes your profile, jobs, applications, answers, saved alerts and uploaded resumes from this computer. This cannot be undone.</p>
          <button type="button" class="btn btn-danger btn-sm" id="data-delete-all">Delete all my data</button>
        </div>
      </section>
    </div>
  `;
  body.querySelector("#data-download").addEventListener("click", () => {
    downloadText(
      `northstar-data-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(store.data, null, 2),
      "application/json",
    );
    toast("Data file downloaded");
  });
  body
    .querySelector("#data-backup")
    .addEventListener("click", async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const result = await apiJson("/api/backups", {
          method: "POST",
          body: "{}",
        });
        toast(`Save point created: ${result.name}`);
        await renderData(body, ctx);
      } catch (error) {
        toast(error.message, { error: true });
        button.disabled = false;
      }
    });
  body.querySelector("#data-export-csv").addEventListener("click", () => {
    const jobs = store.data.jobs || [];
    const rows = [
      [
        "Company",
        "Role",
        "Stage",
        "Status",
        "Applied",
        "Updated",
        "Location",
        "Link",
        "Notes",
      ],
      ...(store.data.applications || []).map((app) => {
        const job = jobs.find((item) => item.id === app.jobId) || {};
        return [
          app.company || job.company || "",
          app.role || app.title || job.title || "",
          app.stage || app.state || "",
          app.state || "",
          app.appliedAt || app.submittedAt || app.createdAt || "",
          app.updatedAt || "",
          app.location || job.location || "",
          job.url || "",
          typeof app.notes === "string" ? app.notes : "",
        ];
      }),
    ];
    downloadText(
      `northstar-applications-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(rows),
      "text/csv",
    );
    toast("Applications exported as CSV");
  });
  body
    .querySelector("#data-restore-backup")
    ?.addEventListener("click", async () => {
      const name = body.querySelector("#data-backup-select").value;
      if (!name) return;
      if (!window.confirm("Replace your current data with this save point?"))
        return;
      try {
        await apiJson("/api/backups/restore", {
          method: "POST",
          body: JSON.stringify({ name }),
        });
        toast("Save point restored. Reloading...");
        setTimeout(() => window.location.reload(), 600);
      } catch (error) {
        toast(error.message, { error: true });
      }
    });
  body
    .querySelector("#data-restore-file")
    .addEventListener("change", async (event) => {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        const candidate = parsed.data || parsed;
        if (
          !candidate ||
          !Array.isArray(candidate.jobs) ||
          !candidate.profile ||
          !candidate.settings
        )
          throw new Error(
            "That file does not look like a Northstar data file.",
          );
        if (!window.confirm("Replace your current data with this file?"))
          return;
        await apiJson("/api/data", {
          method: "PUT",
          body: JSON.stringify(candidate),
        });
        toast("Data restored. Reloading...");
        setTimeout(() => window.location.reload(), 600);
      } catch (error) {
        toast(error.message, { error: true });
      }
    });
  body
    .querySelector("#data-delete-all")
    .addEventListener("click", async (event) => {
      const button = event.currentTarget;
      if (
        !window.confirm(
          "Delete all your Northstar data from this computer? This cannot be undone.",
        )
      )
        return;
      if (!window.confirm("Last check: delete everything now?")) return;
      button.disabled = true;
      try {
        for (const resume of store.resumes || []) {
          await apiJson(`/api/resumes/${encodeURIComponent(resume.id)}`, {
            method: "DELETE",
          }).catch(() => {});
        }
        const fresh = {
          jobs: [],
          profile: {},
          settings: {},
          structuredProfile: null,
          applications: [],
          answerBank: [],
          calendarEvents: [],
          activity: [],
          scanRuns: [],
        };
        await apiJson("/api/data", {
          method: "PUT",
          body: JSON.stringify(fresh),
        });
        toast("All data deleted. Reloading...");
        setTimeout(() => window.location.reload(), 600);
      } catch (error) {
        toast(error.message, { error: true });
        button.disabled = false;
      }
    });
}

async function renderFeatures(body, _ctx) {
  body.innerHTML = `<div class="card stack"><p class="muted small">Loading features...</p></div>`;
  let features = {};
  try {
    const result = await apiJson("/api/features");
    features = result.features || {};
  } catch (error) {
    body.innerHTML = `<div class="card stack"><p class="small muted">Could not load features: ${escapeHtml(error.message)}</p></div>`;
    return;
  }
  const entries = Object.entries(features);
  body.innerHTML = `
    <section class="card stack">
      <div class="card-head">
        <div>
          <h2>Features</h2>
          <p class="muted small">Turn parts of Northstar on or off. Off means the feature is skipped. Some features are partly wired: the page works, but the background step is not scheduled yet.</p>
        </div>
      </div>
      <div class="stack-sm">
        ${entries
          .map(
            ([key, meta]) => `
          <label class="check" style="justify-content: space-between; gap: 12px;">
            <span>
              <strong>${escapeHtml(meta.label || key)}</strong>
              <span class="small muted" style="display:block">${escapeHtml(meta.note || "")}</span>
            </span>
            <input type="checkbox" data-feature-key="${escapeHtml(key)}" ${meta.enabled ? "checked" : ""} />
          </label>`,
          )
          .join("")}
      </div>
      <p class="small muted">Changes save at once. A paused app still skips all background steps.</p>
    </section>
  `;
  body.querySelectorAll("[data-feature-key]").forEach((input) => {
    input.addEventListener("change", async () => {
      const key = input.dataset.featureKey;
      input.disabled = true;
      try {
        await apiJson("/api/features", {
          method: "POST",
          body: JSON.stringify({ key, enabled: input.checked }),
        });
        toast(input.checked ? "Feature turned on" : "Feature turned off");
      } catch (error) {
        input.checked = !input.checked;
        toast(error.message, { error: true });
      } finally {
        input.disabled = false;
      }
    });
  });
}

export function renderSettings(root, ctx, options = {}) {
  if (options.sub) view.sub = options.sub;
  root.innerHTML = `
    <div class="stack">
      <div class="subnav" role="tablist" aria-label="Settings sections">
        ${SUBS.map(
          ([id, label]) =>
            `<button type="button" class="tab" role="tab" data-sub="${id}" aria-current="${view.sub === id}">${label}</button>`,
        ).join("")}
      </div>
      <div id="settings-body"></div>
    </div>
  `;
  root.querySelectorAll("[data-sub]").forEach((button) =>
    button.addEventListener("click", () => {
      view.sub = button.dataset.sub;
      ctx.rerender();
    }),
  );
  const body = root.querySelector("#settings-body");
  if (view.sub === "preferences") renderPreferences(body, ctx);
  else if (view.sub === "ai") renderAi(body, ctx);
  else if (view.sub === "notifications") renderNotifications(body, ctx);
  else if (view.sub === "connections") renderConnections(body, ctx);
  else if (view.sub === "features") renderFeatures(body, ctx);
  else if (view.sub === "data") renderData(body, ctx);
  else if (view.sub === "advanced") renderAdvanced(body, ctx);
  else renderGeneral(body, ctx);
}
