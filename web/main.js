// App shell: five pages, status chip, theme, drawer and first-run setup.
import { escapeHtml } from "./api.js";
import {
  loadCore,
  refreshStatus,
  store,
  subscribe,
  isStatusTopic,
  approvalJobs,
  realJobs,
  jobId,
  refreshFromServer,
} from "./store.js";
import { toast } from "./toast.js";
import { closeDrawer, wireDrawerClose } from "./drawer.js";
import { statusLine } from "./components/format.js";
import { errorState } from "./components/table.js";
import { renderToday } from "./pages/today.js";
import { renderJobs, resetJobsView } from "./pages/jobs.js";
import { renderApplications } from "./pages/applications.js";
import { renderCareerTools } from "./pages/career-tools.js";
import { renderProfile, invalidateProfileDraft } from "./pages/profile.js";
import { renderSettings } from "./pages/settings.js";
import { openWizard, shouldShowWizard } from "./wizard.js";

const PAGE_TITLES = {
  today: "Today",
  jobs: "Jobs",
  applications: "Applications",
  "career-tools": "Career tools",
  prepare: "Prepare",
  outreach: "Outreach",
  profile: "Profile",
  settings: "Settings",
};
const RENDERERS = {
  today: renderToday,
  jobs: renderJobs,
  applications: renderApplications,
  "career-tools": renderCareerTools,
  prepare: (root, ctx, opts) =>
    renderCareerTools(root, ctx, { ...opts, tab: "prepare" }),
  outreach: (root, ctx, opts) =>
    renderCareerTools(root, ctx, { ...opts, tab: "outreach" }),
  profile: renderProfile,
  settings: renderSettings,
};

let route = "today";
let routeOptions = {};
let renderSeq = 0;

function updateChip() {
  const status = store.status || {};
  const help = store.help || [];
  const chip = document.getElementById("status-chip");
  const label = document.getElementById("status-chip-label");
  if (chip && label) {
    chip.classList.toggle("is-paused", Boolean(status.paused));
    label.textContent = !store.status
      ? "Connecting..."
      : status.paused
        ? "Paused"
        : help.length
          ? `Needs your help: ${help.length}`
          : "Running";
    chip.title = store.status
      ? statusLine(store.status, help.length)
      : "Agent status";
  }
  const helpChip = document.getElementById("help-chip");
  const helpCount = document.getElementById("help-count");
  if (helpChip && helpCount) {
    helpChip.classList.toggle("hidden", !help.length);
    helpCount.textContent = String(help.length);
  }
  const approvals = approvalJobs().length;
  const apps = ((store.data || {}).applications || []).length;
  document.querySelectorAll('[data-count="approvals"]').forEach((node) => {
    node.textContent = String(approvals);
    node.classList.toggle("hidden", !approvals);
  });
  document.querySelectorAll('[data-count="applications"]').forEach((node) => {
    node.textContent = String(apps);
    node.classList.toggle("hidden", !apps);
  });
}

function updateNav() {
  document.querySelectorAll("[data-route]").forEach((node) => {
    const active = node.dataset.route === route;
    node.classList.toggle("active", active);
    if (active) node.setAttribute("aria-current", "page");
    else node.removeAttribute("aria-current");
  });
  const title = document.getElementById("page-title");
  if (title) title.textContent = PAGE_TITLES[route] || "Today";
}

async function renderCurrent() {
  const root = document.getElementById("page-root");
  if (!root) return;
  const seq = ++renderSeq;
  updateChip();
  try {
    await RENDERERS[route](root, ctx, routeOptions);
  } catch (error) {
    if (seq === renderSeq)
      root.innerHTML = `<div class="stack"><div class="card">${errorState(error.message, 'data-retry="1"')}</div></div>`;
    const retry = root.querySelector("[data-retry]");
    if (retry)
      retry.addEventListener("click", () => {
        renderCurrent();
      });
  }
}

const ctx = {
  _state: {},
  get state() {
    return this._state;
  },
  navigate(next, options = {}) {
    navigateTo(next, options);
  },
  rerender() {
    renderCurrent();
  },
};

function navigateTo(next, options = {}) {
  if (!RENDERERS[next]) next = "today";
  if (next === "jobs" && route !== "jobs") resetJobsView();
  if (next === "profile" && route !== "profile") invalidateProfileDraft();
  route = next;
  routeOptions = options && options.sub ? { sub: options.sub } : {};
  if (location.hash !== `#${next}`)
    history.replaceState(
      null,
      "",
      `${location.pathname}${location.search}#${next}`,
    );
  closeDrawer();
  updateNav();
  renderCurrent();
  window.scrollTo({ top: 0, behavior: "instant" });
}

export { navigateTo };

function wireTheme() {
  const button = document.getElementById("theme-toggle");
  if (!button) return;
  const apply = (theme) => {
    if (theme) document.documentElement.dataset.theme = theme;
    else delete document.documentElement.dataset.theme;
  };
  apply(localStorage.getItem("northstar-theme") || "");
  button.addEventListener("click", () => {
    const current =
      document.documentElement.dataset.theme ||
      (window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light");
    const next = current === "dark" ? "light" : "dark";
    apply(next);
    localStorage.setItem("northstar-theme", next);
    toast(next === "dark" ? "Dark look on" : "Light look on");
  });
}

function wireShell() {
  document
    .querySelectorAll("[data-route]")
    .forEach((node) =>
      node.addEventListener("click", () => navigateTo(node.dataset.route)),
    );
  document
    .getElementById("status-chip")
    ?.addEventListener("click", () => navigateTo("today"));
  document.getElementById("help-chip")?.addEventListener("click", () => {
    navigateTo("today");
    setTimeout(() => {
      document
        .getElementById("help-card")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeDrawer();
  });
  wireTheme();
  wireDrawerClose();
}

async function boot() {
  wireShell();
  subscribe((topic) => {
    if (isStatusTopic(topic)) {
      updateChip();
    } else {
      updateChip();
      renderCurrent();
    }
  });
  try {
    await loadCore();
  } catch (error) {
    const root = document.getElementById("page-root");
    if (root)
      root.innerHTML = `<div class="stack"><div class="card">${errorState(
        error.message || "Could not load your workspace.",
        'id="boot-retry"',
      )}</div></div>`;
    document.getElementById("boot-retry")?.addEventListener("click", () => {
      window.location.reload();
    });
    return;
  }
  const hash = (location.hash || "").replace(/^#/, "");
  route = RENDERERS[hash] ? hash : "today";
  updateNav();
  renderCurrent();

  const params = new URLSearchParams(location.search);
  if (params.get("google") === "connected") {
    toast("Google connected");
    history.replaceState(
      null,
      "",
      `${location.pathname}${location.hash || "#today"}`,
    );
  } else if (params.get("google") === "error") {
    const reason = params.get("reason") || "";
    history.replaceState(null, "", location.pathname);
    if (reason === "access_denied") {
      sessionStorage.setItem("northstar-google-error", "access_denied");
      toast(
        "Google blocked sign-in (403 access_denied). Add your Google email as a test user, then try again.",
        { error: true },
      );
    } else if (reason === "secret") {
      toast(
        "Google needs a client secret for this OAuth client. Open Change Google credentials below and paste the client secret from Google Cloud Console.",
        { error: true },
      );
    } else {
      toast("Google sign-in did not finish. Try Connect Google again.", {
        error: true,
      });
    }
    navigateTo("settings", { sub: "connections" });
  } else if (params.get("mcp") === "connected") {
    toast("Service connected");
    history.replaceState(
      null,
      "",
      `${location.pathname}${location.hash || "#settings"}`,
    );
  } else if (params.get("mcp") === "error") {
    toast("Service sign-in did not finish. Try Connect again.", {
      error: true,
    });
    history.replaceState(
      null,
      "",
      `${location.pathname}${location.hash || "#settings"}`,
    );
  }

  setInterval(() => {
    refreshStatus().catch(() => {});
  }, 30_000);
  window.addEventListener("focus", () => {
    refreshStatus().catch(() => {});
  });

  if (shouldShowWizard()) {
    openWizard({
      onDone: (completed) => {
        if (completed) {
          refreshFromServer().catch(() => {});
          navigateTo("today");
        }
      },
    });
  }

  // Register the offline shell when available.
  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("/web/sw.js").catch(() => {});
  }
  void escapeHtml;
  void realJobs;
  void jobId;
}

if (document.readyState === "loading")
  document.addEventListener("DOMContentLoaded", boot);
else boot();
