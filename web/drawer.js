// Right-side drawer (bottom sheet on phones) used by Jobs and Applications.
const drawer = () => document.getElementById("drawer");
const backdrop = () => document.getElementById("drawer-backdrop");

export function openDrawer({
  title,
  subtitle = "",
  body,
  footer = "",
  onMount,
}) {
  const panel = drawer();
  const mask = backdrop();
  if (!panel || !mask) return;
  panel.innerHTML = `
    <div class="drawer-head">
      <div>
        <h2 id="drawer-title">${title}</h2>
        ${subtitle ? `<p class="muted small">${subtitle}</p>` : ""}
      </div>
      <button type="button" class="icon-btn" data-drawer-close aria-label="Close panel">
        <svg class="icon" aria-hidden="true"><use href="#i-close"></use></svg>
      </button>
    </div>
    <div class="drawer-body">${body}</div>
    ${footer ? `<div class="drawer-foot">${footer}</div>` : ""}
  `;
  panel.hidden = false;
  mask.hidden = false;
  document.body.style.overflow = "hidden";
  panel
    .querySelectorAll("[data-drawer-close]")
    .forEach((node) => node.addEventListener("click", closeDrawer));
  const first = panel.querySelector("button, a, input, select, textarea");
  if (first) first.focus();
  if (typeof onMount === "function") onMount(panel);
}

export function closeDrawer() {
  const panel = drawer();
  const mask = backdrop();
  if (panel) {
    panel.hidden = true;
    panel.innerHTML = "";
  }
  if (mask) mask.hidden = true;
  document.body.style.overflow = "";
}

export function wireDrawerClose() {
  const mask = backdrop();
  if (mask && !mask.dataset.wired) {
    mask.dataset.wired = "1";
    mask.addEventListener("click", closeDrawer);
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && drawer() && !drawer().hidden) closeDrawer();
    });
  }
}
