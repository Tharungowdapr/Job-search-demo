// Job side drawer: cleaned description, why it matched, why held back, resume, actions.
import { apiJson, downloadFrom, escapeHtml } from "../api.js";
import { openDrawer } from "../drawer.js";
import {
  badgeList,
  decideJobs,
  heldReasons,
  jobId,
  matchReasons,
  matchScore,
  refreshFromServer,
  saveData,
  store,
} from "../store.js";
import { scoreRing } from "./format.js";
import { toast } from "../toast.js";

export function openJobDrawer(job, { onAction } = {}) {
  const id = jobId(job);
  const data = store.data || {};
  const reasons = matchReasons(job);
  const held = heldReasons(job);
  const selectedResume =
    (data.jobResumeSelections || {})[id] ||
    job.resumeId ||
    "" ||
    (data.profile || {}).activeResumeId ||
    "";
  const resumeOptions = (store.resumes || [])
    .map(
      (resume) =>
        `<option value="${escapeHtml(resume.id)}" ${resume.id === selectedResume ? "selected" : ""}>${escapeHtml(resume.name || resume.originalName || "Resume")}</option>`,
    )
    .join("");
  const url = job.url || job.applyUrl || "";
  const pay = job.salaryText || job.compensation || "";
  const body = `
    <div class="row">
      ${scoreRing(matchScore(job))}
      <div class="grow">
        <div class="row">${badgeList(job)}</div>
        <p class="small muted" style="margin-top: 6px">
          ${escapeHtml(job.company || "Company not listed")} · ${escapeHtml(job.location || "Location not listed")}
          ${pay ? ` · ${escapeHtml(pay)}` : ""}
          ${job.postedAt ? ` · Posted ${escapeHtml(timeAgo(job.postedAt))}` : ""}
        </p>
      </div>
    </div>
    ${
      held.length
        ? `<section>
            <h3 style="margin-bottom: 6px">Why it was held back</h3>
            <ul class="checklist-bullets">${held.map((reason) => `<li>${escapeHtml(reason)}</li>`).join("")}</ul>
          </section>`
        : ""
    }
    <section>
      <h3 style="margin-bottom: 6px">Why it matched</h3>
      ${
        reasons.length
          ? `<ul class="checklist-bullets">${reasons.map((reason) => `<li>${escapeHtml(reason)}</li>`).join("")}</ul>`
          : `<p class="muted small">No match reasons yet. Run a search to score this job against your profile.</p>`
      }
    </section>
    <section>
      <h3 style="margin-bottom: 6px">Description</h3>
      <div class="prose">${escapeHtml(job.description || "No description was saved for this posting.")}</div>
    </section>
    <section class="field">
      <span>Resume to send</span>
      <select id="drawer-resume-select" aria-label="Resume to send">
        <option value="">Use my default resume</option>
        ${resumeOptions}
      </select>
      <small>Used when the agent prepares this application.</small>
    </section>
    <section class="field">
      <span>Tailor a resume for this role</span>
      <div class="btn-row">
        <button type="button" class="btn btn-secondary btn-sm" id="drawer-tailor">Tailor resume (PDF)</button>
      </div>
      <small id="drawer-tailor-status" role="status">Creates a role-specific PDF from your saved profile and selects it for this job.</small>
    </section>
    <p class="small muted">Source: ${escapeHtml(job.sourceName || job.source || "Added by you")}${job.lane ? ` · ${escapeHtml(job.lane)}` : ""}</p>
  `;
  const footer = `
    <button type="button" class="btn btn-secondary" data-drawer-action="skip">Skip</button>
    <button type="button" class="btn btn-secondary" data-drawer-action="save">Save for later</button>
    ${
      url
        ? `<a class="btn btn-secondary" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Open original</a>`
        : ""
    }
    <button type="button" class="btn btn-primary" data-drawer-action="approve">Approve &amp; prepare</button>
  `;
  openDrawer({
    title: escapeHtml(job.title || "Untitled role"),
    subtitle: escapeHtml(job.company || ""),
    body,
    footer,
    onMount(panel) {
      const select = panel.querySelector("#drawer-resume-select");
      const tailorButton = panel.querySelector("#drawer-tailor");
      const tailorStatus = panel.querySelector("#drawer-tailor-status");
      tailorButton?.addEventListener("click", async () => {
        tailorButton.disabled = true;
        tailorButton.innerHTML = `<span class="spinner"></span> Tailoring...`;
        try {
          const result = await apiJson("/api/resumes/tailor", {
            method: "POST",
            body: JSON.stringify({ jobId: id }),
          });
          await refreshFromServer();
          const resume = result.resume;
          if (resume?.id)
            await downloadFrom(
              `/api/resumes/${encodeURIComponent(resume.id)}`,
              {},
              resume.name || "tailored-resume.pdf",
            );
          tailorStatus.textContent = `Tailored ${result.tailoredResume?.roleFamily || "role"} resume saved and selected for this job.`;
          toast("Tailored resume saved and selected");
        } catch (error) {
          tailorStatus.textContent = error.message;
          toast(error.message, { error: true });
        } finally {
          tailorButton.disabled = false;
          tailorButton.textContent = "Tailor resume (PDF)";
        }
      });
      panel.querySelectorAll("[data-drawer-action]").forEach((button) => {
        button.addEventListener("click", async () => {
          const action = button.dataset.drawerAction;
          const chosen = select ? select.value : "";
          panel.querySelectorAll("[data-drawer-action]").forEach((node) => {
            node.disabled = true;
          });
          try {
            if (chosen || (data.jobResumeSelections || {})[id]) {
              await saveData((current) => {
                current.jobResumeSelections ||= {};
                if (chosen) current.jobResumeSelections[id] = chosen;
                else delete current.jobResumeSelections[id];
              });
            }
            if (action === "save") {
              await saveData(
                (current) => {
                  const target = (current.jobs || []).find(
                    (item) => item.id === id,
                  );
                  if (target) target.status = "saved";
                },
                { message: "Saved for later" },
              );
            } else {
              await decideJobs([id], action);
              toast(
                action === "approve"
                  ? "Approved - preparing the application now"
                  : "Skipped",
              );
            }
            if (typeof onAction === "function") onAction();
          } catch (error) {
            toast(error.message, { error: true });
            panel.querySelectorAll("[data-drawer-action]").forEach((node) => {
              node.disabled = false;
            });
          }
        });
      });
    },
  });
}

function timeAgo(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const days = Math.round((Date.now() - date.getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return `${days} days ago`;
}
