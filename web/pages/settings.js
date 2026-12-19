// Settings: a calm sub-menu. Advanced detail lives in settings-advanced.js.
import { renderAdvanced } from "./settings-advanced.js";
import { SUBS, view } from "./settings-shared.js";
import { renderGeneral } from "./settings-general.js";
import { renderPreferences } from "./settings-preferences.js";
import { renderAi } from "./settings-ai.js";
import { renderNotifications } from "./settings-notifications.js";
import { renderConnections } from "./settings-connections.js";
import { renderData } from "./settings-data.js";
import { renderFeatures } from "./settings-features.js";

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
