// Job side drawer: cleaned description, why it matched, why held back, resume, actions.
import { apiJson, downloadFrom, escapeHtml } from "../api.js";
import { openDrawer } from "../drawer.js";
import {
  badgeList,
  decideJobs,
  heldReasons,
  jobId,
  jobInsight,
  matchReasons,
  matchScore,
  queuedOutcome,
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
  const insight = jobInsight(job);
  const pay = insight.pay?.listed ? insight.pay.normalized : "";
  const salaryQuery = [job.title, job.company, job.location, "salary range"]
    .filter(Boolean)
    .join(" ");
  const salaryResearchUrl = `https://www.google.com/search?q=${encodeURIComponent(salaryQuery)}`;
  const body = `
    <div class="row">
      ${scoreRing(matchScore(job))}
      <div class="grow">
        <div class="row">${badgeList(job)}</div>
        <p class="small muted" style="margin-top: 6px">
          ${escapeHtml(job.company || "Company not listed")} · ${escapeHtml(insight.location?.text || job.location || "Location not listed")}
          ${pay ? ` · ${escapeHtml(pay)}` : ""}
          ${!insight.pay?.listed ? ` · <a href="${escapeHtml(salaryResearchUrl)}" target="_blank" rel="noopener noreferrer">Research salary</a>` : ""}
          ${job.postedAt ? ` · Posted ${escapeHtml(timeAgo(job.postedAt))}` : ""}
        </p>
        <p class="small muted" style="margin-top: 4px">
          ${escapeHtml(insight.employment || "")} · ${escapeHtml(insight.method?.label || "")}
          ${insight.fresher?.evidence ? ` · <span title="${escapeHtml(insight.fresher.evidence)}">"${escapeHtml(insight.fresher.evidence.slice(0, 90))}"</span>` : ""}
        </p>
      </div>
    </div>
    <section>
      <h3 style="margin-bottom: 6px">Why this rank</h3>
      <table class="table-compact" aria-label="Rank breakdown">
        <tbody>
          ${(insight.why?.components || [])
            .map(
              (c) =>
                `<tr><td>${escapeHtml(c.label)}</td><td>${c.points}/${c.max}</td><td class="small muted">${escapeHtml(c.detail || "")}</td></tr>`,
            )
            .join("")}
          <tr><td><strong>Total</strong></td><td colspan="2"><strong>${insight.why?.total ?? "-"}/100</strong></td></tr>
        </tbody>
      </table>
    </section>
    <section>
      <h3 style="margin-bottom: 6px">Resume for this job</h3>
      <div id="drawer-resume-card"><span class="small muted">Finding the best resume...</span></div>
    </section>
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
      const resumeCard = panel.querySelector("#drawer-resume-card");
      if (resumeCard) {
        apiJson(`/api/jobs/resume-fit?jobId=${encodeURIComponent(id)}`)
          .then((fit) => {
            const best = fit.best || {};
            const chosen = fit.chosen || {};
            const alternatives = (fit.ranked || []).slice(0, 3);
            resumeCard.innerHTML = `
              <p class="small" style="margin:0 0 4px">
                <strong>${escapeHtml(chosen.name || best.name || "No resume yet")}</strong>
                ${typeof (chosen.score ?? best.score) === "number" ? ` · ${chosen.score ?? best.score}% fit` : ""}
              </p>
              ${(fit.matched || best.matched || []).length ? `<p class="small muted" style="margin:0 0 4px">Why: ${escapeHtml((fit.matched || best.matched || []).slice(0, 6).join(", "))}</p>` : ""}
              <details class="small"><summary>Alternatives (${alternatives.length})</summary>
                <ul>${alternatives.map((r) => `<li>${escapeHtml(r.name || r.resumeId)} · ${r.score}%${r.resumeId === chosen.resumeId ? " (selected)" : ""}</li>`).join("")}</ul>
              </details>
              <div class="btn-row" style="margin-top:6px">
                <button type="button" class="btn btn-secondary btn-sm" id="drawer-use-resume">Use for this job</button>
                ${fit.tailored ? `<a class="btn btn-secondary btn-sm" href="/api/resumes/${encodeURIComponent(fit.tailored.resumeId)}" target="_blank" rel="noopener">Preview tailored</a><span class="badge ${fit.tailored.valid === false ? "badge-amber" : "badge-green"}">${fit.tailored.valid === false ? "Fact-check failed" : "Fact-check passed"}</span>` : ""}
              </div>
              ${fit.tailored ? `<p class="small muted" style="margin:4px 0 0">${escapeHtml(fit.tailored.roleFamily || "")} · ${(fit.tailored.keywords || []).length} keywords · ${fit.tailored.valid === false ? `Unsupported: ${escapeHtml((fit.tailored.unsupportedClaims || []).join("; "))}` : "All claims from your profile"}</p>` : ""}
            `;
            resumeCard.querySelector("#drawer-use-resume")?.addEventListener("click", async () => {
              try {
                await apiJson("/api/jobs/resume-select", {
                  method: "POST",
                  body: JSON.stringify({ jobId: id, resumeId: chosen.resumeId || best.resumeId || null }),
                });
                await refreshFromServer();
                toast("Resume selected for this job");
              } catch (error) {
                toast(error.message, { error: true });
              }
            });
          })
          .catch(() => {
            if (resumeCard)
              resumeCard.innerHTML = `<span class="small muted">Could not load resume fit. You can still choose a resume below.</span>`;
          });
      }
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
              const result = await decideJobs([id], action);
              if (action !== "approve") toast("Skipped");
              else
                toast(
                  queuedOutcome(result) ||
                    "Approved. Nothing new was prepared.",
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
