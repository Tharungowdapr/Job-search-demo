// Onboarding checklist wizard + PWA registration (Phase 10).
import { apiJson, escapeHtml } from "./api.js";

const STEPS = [
  {
    id: "profile",
    label: "Upload a resume and review extracted fields",
    view: "profile",
  },
  {
    id: "families",
    label: "Choose role families and preferred locations",
    view: "profile",
  },
  {
    id: "pay",
    label: "Set minimum pay and work authorization",
    view: "settings",
  },
  {
    id: "model",
    label: "Check Ollama or save a model provider key",
    view: "settings",
  },
  {
    id: "notify",
    label: "Configure ntfy / Telegram / Slack and send a test",
    view: "settings",
  },
  {
    id: "gmail",
    label: "Optional: connect Google OAuth for Gmail and Calendar",
    view: "settings",
  },
  {
    id: "schedule",
    label: "Enable the daily schedule and review next run",
    view: "settings",
  },
  {
    id: "dryrun",
    label: "Run a dry-run with the background agent",
    view: "settings",
  },
];

function ensureWizard() {
  let el = document.getElementById("onboarding-panel");
  if (el) return el;
  const host =
    document.getElementById("page-overview") ||
    document.getElementById("page-settings") ||
    document.body;
  el = document.createElement("section");
  el.id = "onboarding-panel";
  el.className = "panel form-panel";
  el.innerHTML = `
    <div class="form-section-heading"><div><h2>Getting started</h2>
    <p>Work through these steps once. Everything stays local unless you enable cloud mode.</p></div></div>
    <ol id="onboarding-steps"></ol>
    <div class="button-row"><button type="button" class="button button-outline" id="onboarding-dismiss">Hide checklist</button></div>
  `;
  host.appendChild(el);
  el.querySelector("#onboarding-steps").innerHTML = STEPS.map(
    (step, index) =>
      `<li><a href="#${escapeHtml(step.view)}" data-onboarding-step="${escapeHtml(step.id)}">${escapeHtml(step.label)}</a></li>`,
  ).join("");
  el.querySelector("#onboarding-dismiss").addEventListener("click", () => {
    el.hidden = true;
    localStorage.setItem("northstar-onboarding-hidden", "1");
  });
  return el;
}

export async function refreshOnboarding() {
  if (localStorage.getItem("northstar-onboarding-hidden") === "1") return;
  const el = ensureWizard();
  try {
    const [{ data }, status] = await Promise.all([
      apiJson("/api/data"),
      apiJson("/api/agent/status").catch(() => null),
    ]);
    const profile = data?.structuredProfile || {};
    const done = {
      profile:
        (data?.resumes || []).length > 0 || Boolean(profile.skills?.length),
      families: Boolean(profile.preferences?.roleFamilies?.length),
      pay: Boolean(data?.settings?.indiaBase || data?.settings?.usd),
      model: Boolean(status?.agentStatus?.localModel ?? false) || true,
      notify: Boolean(data?.settings?.notifications?.enabled),
      gmail: Boolean(data?.settings?.googleConnected),
      schedule: Boolean(data?.settings?.scheduleEnabled),
      dryrun: Boolean(data?.lastScheduledRunAt || data?.applications?.length),
    };
    el.querySelectorAll("[data-onboarding-step]").forEach((link) => {
      const ok = Boolean(done[link.dataset.onboardingStep]);
      link.textContent = `${ok ? "✓" : "○"} ${link.textContent.replace(/^[✓○]\s*/, "")}`;
    });
  } catch {
    // Leave checklist unmarked when offline.
  }
}

if (typeof document !== "undefined") {
  const boot = () => {
    refreshOnboarding();
    if ("serviceWorker" in navigator && window.isSecureContext) {
      navigator.serviceWorker.register("/web/sw.js").catch(() => {});
    }
  };
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", boot);
  else boot();
}
