// Apply queue: approved jobs for assist-mode sites, one at a time.
import { escapeHtml } from "../api.js";
import { saveData, store } from "../store.js";
import { toast } from "../toast.js";

export async function renderApplyQueue(body, ctx) {
  const data = store.data || {};
  const jobs = (data.jobs || []).filter(
    (j) => j.status === "approved" && !j.applied,
  );


  body.innerHTML = `
    <div class="stack">
      <div class="card">
        <div class="card-head">
          <div>
            <h2>Apply queue</h2>
            <p class="muted small">Approved jobs waiting for manual application. Click "Apply next" to open the next job in a new tab. The extension fills fields and pauses at Submit.</p>
          </div>
          <span class="badge">${jobs.length} pending</span>
        </div>
        ${jobs.length === 0 ? '<p class="muted small">No approved jobs in the queue.</p>' : ""}
        <div class="list" id="apply-queue-list">
          ${jobs
            .map(
              (job, i) => `
            <div class="queue-row" data-job-id="${escapeHtml(job.id)}">
              <div class="grow">
                <strong>${escapeHtml(job.title || "Untitled")}</strong>
                <div class="small muted">${escapeHtml(job.company || "")} · ${escapeHtml(job.location || "")}</div>
                <div class="small muted">${escapeHtml(job.url || "")}</div>
              </div>
              <div class="btn-row">
                ${i === 0 ? '<button type="button" class="btn btn-primary btn-sm" data-apply-next>Apply next</button>' : ""}
                <button type="button" class="btn btn-secondary btn-sm" data-open-job>Open</button>
                <button type="button" class="btn btn-danger btn-sm" data-skip-job>Skip</button>
              </div>
            </div>`,
            )
            .join("")}
        </div>
      </div>
      <div class="card">
        <div class="card-head">
          <h3>How it works</h3>
        </div>
        <ol class="small">
          <li>Approve jobs in the Jobs page.</li>
          <li>Click "Apply next" to open the first job in a new tab.</li>
          <li>The extension fills recognized fields from your profile and Answer Bank.</li>
          <li>Review the form, fill unknown fields, then click Submit yourself.</li>
          <li>Click "Done" in the extension to update the tracker and move to the next job.</li>
        </ol>
      </div>
    </div>
  `;

  body.querySelectorAll("[data-apply-next]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const first = jobs[0];
      if (first?.url) {
        window.open(first.url, "_blank");
        toast("Opened in new tab. The extension will fill the form.", {
          duration: 4000,
        });
      }
    });
  });

  body.querySelectorAll("[data-open-job]").forEach((btn, idx) => {
    btn.addEventListener("click", () => {
      const job = jobs[idx];
      if (job?.url) window.open(job.url, "_blank");
    });
  });

  body.querySelectorAll("[data-skip-job]").forEach((btn, idx) => {
    btn.addEventListener("click", async () => {
      const job = jobs[idx];
      if (!job) return;
      try {
        await saveData((current) => {
          const j = (current.jobs || []).find((x) => x.id === job.id);
          if (j) j.status = "skipped";
        });
        toast("Skipped");
        await renderApplyQueue(body, ctx);
      } catch (error) {
        toast(error.message, { error: true });
      }
    });
  });
}