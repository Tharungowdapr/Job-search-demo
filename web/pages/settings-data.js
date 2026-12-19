import { apiJson, downloadText, escapeHtml } from "../api.js";
import { saveData, saveProfile, setPaused, store } from "../store.js";
import { toast } from "../toast.js";
import { listText, toCsv } from "../components/format.js";
import { refreshStatus } from "../store.js";
import { SUBS, view, EMPLOYMENT_TYPES, PROVIDER_LABELS, FREE_POOL, yearsLabelText } from "./settings-shared.js";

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
          headers: { "x-workspace-revision": String(store.workspaceRevision ?? "new") },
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
        const { revision } = await apiJson("/api/data");
        await apiJson("/api/data", {
          method: "PUT",
          headers: { "x-workspace-revision": String(revision ?? "new") },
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

export { renderData };
