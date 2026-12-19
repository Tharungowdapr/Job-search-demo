// Career tools: Prepare and Outreach in one place.
import { renderPrepare } from "./prepare.js";
import { renderOutreach } from "./outreach.js";

let activeTab = "prepare";

export async function renderCareerTools(root, _ctx, options = {}) {
  if (options.tab) activeTab = options.tab;
  root.innerHTML = `<div class="stack">
    <div class="card" style="padding:8px 12px">
      <div class="row" style="gap:8px">
        <button class="btn btn-secondary btn-sm" data-tab="prepare" type="button">Prepare</button>
        <button class="btn btn-secondary btn-sm" data-tab="outreach" type="button">Outreach</button>
      </div>
    </div>
    <div id="ct-prepare"></div>
    <div id="ct-outreach" class="hidden"></div>
  </div>`;

  const prepEl = root.querySelector("#ct-prepare");
  const outEl = root.querySelector("#ct-outreach");
  const tabs = root.querySelectorAll("[data-tab]");

  function showTab(name) {
    activeTab = name;
    tabs.forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
    prepEl.classList.toggle("hidden", name !== "prepare");
    outEl.classList.toggle("hidden", name !== "outreach");
  }

  tabs.forEach((btn) => {
    btn.addEventListener("click", async () => {
      const name = btn.dataset.tab;
      showTab(name);
      if (name === "outreach" && !outEl.dataset.rendered) {
        outEl.dataset.rendered = "pending";
        await renderOutreach(outEl);
        outEl.dataset.rendered = "1";
      }
    });
  });

  showTab(activeTab);
  await renderPrepare(prepEl);
  if (activeTab === "outreach") {
    outEl.dataset.rendered = "pending";
    await renderOutreach(outEl);
    outEl.dataset.rendered = "1";
  }
}