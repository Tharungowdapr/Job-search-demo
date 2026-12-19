import { apiJson, escapeHtml } from "./api.js";

const get = (id) => document.getElementById("mobile-" + id);
const status = get("status");
let busy = false;
let installPrompt;
const picks = () => [...get("jobs").querySelectorAll("[data-pick]")];

function syncSelection() {
  const boxes = picks();
  const count = boxes.filter((box) => box.checked).length;
  get("all").checked = count > 0 && count === boxes.length;
  get("all").indeterminate = count > 0 && count < boxes.length;
  get("all").disabled = busy || !boxes.length;
  get("approve").disabled = busy || !count;
  get("approve").textContent = count ? "Approve selected (" + count + ")" : "Approve selected";
}

async function refresh() {
  const auth = await apiJson("/api/auth/status");
  get("login").hidden = auth.authenticated;
  get("workspace").hidden = !auth.authenticated;
  if (!auth.authenticated) {
    status.textContent = "Sign in to your laptop.";
    return;
  }
  get("logout").hidden = !auth.enabled;
  const { jobs, applications } = await apiJson("/api/mobile/overview");
  const byId = new Map(jobs.map((job) => [job.id, job]));
  get("jobs").innerHTML = jobs.map((job) => {
    const canApprove = !["approved", "applied", "submitted", "tracking", "interview"].includes(job.status) &&
      job.eligibility !== "fail";
    return `<article class="card stack"><strong>${escapeHtml(job.title)}</strong>
      <span>${escapeHtml(job.company)} · ${escapeHtml(job.location || "Location unlisted")}</span>
      <span>${escapeHtml(job.salaryText || "Pay unlisted")} · ${escapeHtml(job.status || "New")}</span>
      <span>${escapeHtml(job.reason || "")}</span>
      ${job.description ? `<details><summary>Job details</summary><p>${escapeHtml(job.description)}</p></details>` : ""}
      ${canApprove ? `<div class="toolbar"><label><input type="checkbox" data-pick="${escapeHtml(job.id)}"> Select</label>
      <button class="btn" type="button" data-approve="${escapeHtml(job.id)}">Approve</button></div>` : ""}
      </article>`;
  }).join("") || "<p>No jobs yet.</p>";
  get("apps").innerHTML = applications.map((app) => {
    const job = byId.get(app.jobId);
    return `<article class="card"><strong>${escapeHtml(app.jobTitle || job?.title || "Application")}</strong>
      <p>${escapeHtml(app.company || job?.company || "")} · ${escapeHtml(String(app.state || "Unknown").replaceAll("_", " "))}</p></article>`;
  }).join("") || "<p>No applications yet.</p>";
  status.textContent = "Connected to your laptop.";
  syncSelection();
}

async function run(action) {
  if (busy) return;
  busy = true;
  syncSelection();
  try { await action(); }
  catch (error) { status.textContent = error.message === "Failed to fetch"
    ? "Laptop unreachable. Reconnect to your private network, then refresh." : error.message; }
  finally { busy = false; syncSelection(); }
}

function approve(jobIds) {
  if (!jobIds.length || !confirm("Approve " + jobIds.length + " job(s) for application preparation?")) return;
  return run(async () => {
    const result = await apiJson("/api/jobs/decide", {
      method: "POST", body: JSON.stringify({ jobIds, decision: "approve", source: "mobile" }),
    });
    await refresh();
    status.textContent = (result.updated?.length || 0) + " approved. Review prepared forms on your laptop.";
  });
}

get("login").addEventListener("submit", (event) => {
  event.preventDefault();
  run(async () => {
    await apiJson("/api/auth/login", {
      method: "POST", body: JSON.stringify(Object.fromEntries(new FormData(event.target))),
    });
    event.target.reset();
    await refresh();
  });
});
get("logout").addEventListener("click", () => run(async () => {
  await apiJson("/api/auth/logout", { method: "POST" });
  get("jobs").replaceChildren();
  get("apps").replaceChildren();
  await refresh();
}));
get("refresh").addEventListener("click", () => run(refresh));
get("all").addEventListener("change", (event) => {
  for (const box of picks()) box.checked = event.target.checked;
  syncSelection();
});
get("jobs").addEventListener("change", syncSelection);
get("jobs").addEventListener("click", (event) => {
  const button = event.target.closest("[data-approve]");
  if (button) approve([button.dataset.approve]);
});
get("approve").addEventListener("click", () =>
  approve(picks().filter((box) => box.checked).map((box) => box.dataset.pick)));
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
  get("install").hidden = false;
});
get("install").addEventListener("click", async () => {
  if (!installPrompt) return;
  await installPrompt.prompt();
  installPrompt = null;
  get("install").hidden = true;
});
if ("serviceWorker" in navigator && isSecureContext)
  navigator.serviceWorker.register("/web/mobile-sw.js", { scope: "/mobile" }).catch(console.error);
run(refresh);
