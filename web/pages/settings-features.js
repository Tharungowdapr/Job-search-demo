import { apiJson, downloadText, escapeHtml } from "../api.js";
import { saveData, saveProfile, setPaused, store } from "../store.js";
import { toast } from "../toast.js";
import { listText, toCsv } from "../components/format.js";
import { refreshStatus } from "../store.js";
import { SUBS, view, EMPLOYMENT_TYPES, PROVIDER_LABELS, FREE_POOL, yearsLabelText } from "./settings-shared.js";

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

export { renderFeatures };
