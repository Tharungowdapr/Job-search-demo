import { apiJson, downloadText, escapeHtml } from "../api.js";
import { saveData, saveProfile, setPaused, store } from "../store.js";
import { toast } from "../toast.js";
import { listText, toCsv } from "../components/format.js";
import { refreshStatus } from "../store.js";
import { SUBS, view, EMPLOYMENT_TYPES, PROVIDER_LABELS, FREE_POOL, yearsLabelText } from "./settings-shared.js";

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

export { renderPreferences, presetRegions };
