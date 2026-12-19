// Applications: board/list tracker with stages, filters, saved views and a detail drawer.
import { apiJson, downloadFrom, downloadText, escapeHtml } from "../api.js";
import {
  refreshFromServer,
  refreshResumes,
  saveData,
  stageOfJobState,
  store,
} from "../store.js";
import {
  STAGES,
  formatDate,
  listText,
  stageOf,
  stateForStage,
  toCsv,
} from "../components/format.js";
import { dataTable, emptyState } from "../components/table.js";
import { toast } from "../toast.js";

const view = {
  mode: "board",
  search: "",
  status: "all",
  company: "all",
  resume: "all",
  date: "all",
  sort: "newest",
};

const VIEWS_KEY = "northstar-tracker-views-v1";

function loadSavedViews() {
  try {
    return JSON.parse(localStorage.getItem(VIEWS_KEY) || "[]");
  } catch {
    return [];
  }
}

function saveSavedViews(views) {
  localStorage.setItem(VIEWS_KEY, JSON.stringify(views.slice(0, 12)));
}

const STATE_LABELS = {
  needs_help: "Needs your answer",
  prepared: "Ready to apply (not sent yet)",
  awaiting_user_review: "Needs your review",
  filled: "Form filled, not sent yet",
  needs_manual: "Ready for you to submit",
  approved_to_submit: "Approved - submitting",
  submitted: "Applied",
  replied: "Replied",
  interview: "Interview",
  offer: "Offer",
  rejected: "Rejected",
  skipped: "Closed",
  withdrawn: "Cancelled",
};

function stateLabel(app) {
  const value = String(app.state || app.stage || "").toLowerCase();
  if (STATE_LABELS[value]) return STATE_LABELS[value];
  if (!value) return "Prepared";
  return value.replace(/_/g, " ").replace(/^./, (ch) => ch.toUpperCase());
}

function appInfo(app) {
  const data = store.data || {};
  const job = (data.jobs || []).find((item) => item.id === app.jobId) || {};
  return {
    id: app.id,
    role: app.role || app.title || app.jobTitle || job.title || "Untitled role",
    company: app.company || job.company || "Company not listed",
    location: app.location || job.location || "",
    stage: stageOf(app),
    state: app.stage || app.state || "",
    stateLabel: stateLabel(app),
    resumeId: app.resumeId || "",
    createdAt:
      app.createdAt || app.appliedAt || app.submittedAt || app.updatedAt,
    updatedAt: app.updatedAt || app.createdAt,
    appliedAt: app.appliedAt || app.submittedAt || app.createdAt,
  };
}

function allApplications() {
  return ((store.data || {}).applications || []).map((app) => ({
    raw: app,
    ...appInfo(app),
  }));
}

function filteredApps() {
  const query = view.search.trim().toLowerCase();
  const now = Date.now();
  let list = allApplications().filter((app) => {
    if (view.status !== "all" && app.stage !== view.status) return false;
    if (view.company !== "all" && app.company !== view.company) return false;
    if (view.resume !== "all") {
      const selected =
        view.resume === "default"
          ? ""
          : view.resume === "named"
            ? "__named__"
            : view.resume;
      if (selected === "__named__" ? !app.resumeId : app.resumeId !== selected)
        return false;
    }
    if (view.date !== "all") {
      const days = Number(view.date);
      const time = new Date(app.createdAt || 0).getTime();
      if (!Number.isFinite(time) || now - time > days * 86_400_000)
        return false;
    }
    if (query) {
      const text =
        `${app.role} ${app.company} ${app.state} ${app.raw.notes || ""}`.toLowerCase();
      if (!text.includes(query)) return false;
    }
    return true;
  });
  if (view.sort === "oldest")
    list = list.sort(
      (a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0),
    );
  else if (view.sort === "company")
    list = list.sort((a, b) => a.company.localeCompare(b.company));
  else if (view.sort === "stage")
    list = list.sort(
      (a, b) => STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage),
    );
  else
    list = list.sort(
      (a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0),
    );
  return list;
}

function exportCsv() {
  const rows = [
    [
      "Company",
      "Role",
      "Stage",
      "Status",
      "Applied",
      "Updated",
      "Resume",
      "Location",
      "Link",
      "Notes",
    ],
    ...allApplications().map((app) => [
      app.company,
      app.role,
      app.stage,
      app.state,
      formatDate(app.appliedAt),
      formatDate(app.updatedAt),
      (store.resumes || []).find((resume) => resume.id === app.resumeId)
        ?.name || "",
      app.location,
      (store.data.jobs || []).find((job) => job.id === app.raw.jobId)?.url ||
        "",
      typeof app.raw.notes === "string"
        ? app.raw.notes
        : JSON.stringify(app.raw.notes || ""),
    ]),
  ];
  downloadText(
    `northstar-applications-${new Date().toISOString().slice(0, 10)}.csv`,
    toCsv(rows),
    "text/csv",
  );
  toast("Applications exported as CSV");
}

function openAddApplicationDialog(ctx) {
  const dialog = document.getElementById("answer-dialog");
  dialog.innerHTML = `
    <form id="add-application-form">
      <div class="dialog-head">
        <div>
          <div class="eyebrow">Add manually</div>
          <h2>Add an application</h2>
          <p class="muted small">Use this for roles you applied to outside the app.</p>
        </div>
        <button type="button" class="icon-btn" data-close-dialog aria-label="Close">
          <svg class="icon" aria-hidden="true"><use href="#i-close"></use></svg>
        </button>
      </div>
      <div class="dialog-body">
        <div class="form-grid">
          <label class="field">
            <span>Company</span>
            <input type="text" name="company" required maxlength="160" />
          </label>
          <label class="field">
            <span>Role</span>
            <input type="text" name="role" required maxlength="200" />
          </label>
          <label class="field">
            <span>Stage</span>
            <select name="stage">
              ${STAGES.map((stage) => `<option value="${stage}">${stage}</option>`).join("")}
            </select>
          </label>
          <label class="field">
            <span>Date applied</span>
            <input type="date" name="date" value="${new Date().toISOString().slice(0, 10)}" />
          </label>
          <label class="field full">
            <span>Notes (optional)</span>
            <textarea name="notes" rows="3" maxlength="4000" placeholder="Recruiter name, referral, next step..."></textarea>
          </label>
        </div>
      </div>
      <div class="dialog-foot">
        <button type="button" class="btn btn-secondary" data-close-dialog>Cancel</button>
        <button type="submit" class="btn btn-primary">Add application</button>
      </div>
    </form>
  `;
  dialog
    .querySelectorAll("[data-close-dialog]")
    .forEach((node) => node.addEventListener("click", () => dialog.close()));
  dialog
    .querySelector("#add-application-form")
    .addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = new FormData(event.target);
      const now = new Date().toISOString();
      const stage = String(form.get("stage") || "Applied");
      const date = String(form.get("date") || "");
      const appliedAt = date ? new Date(`${date}T09:00:00`).toISOString() : now;
      const application = {
        id: `app-${Date.now().toString(36)}`,
        jobId: null,
        company: String(form.get("company") || "").trim(),
        role: String(form.get("role") || "").trim(),
        title: String(form.get("role") || "").trim(),
        state: stateForStage(stage),
        stage,
        createdAt: now,
        updatedAt: now,
        appliedAt,
        notes: String(form.get("notes") || "").trim(),
        history: [{ state: stateForStage(stage), at: appliedAt }],
      };
      try {
        await saveData((current) => {
          current.applications = [application, ...(current.applications || [])];
        });
        dialog.close();
        toast("Application added");
        ctx.rerender();
      } catch (error) {
        toast(error.message, { error: true });
      }
    });
  if (!dialog.open) dialog.showModal();
}

function applicationFieldControl(field) {
  const key = `${field.frameIndex}:${field.index}`;
  const immutable =
    field.disabled ||
    field.readOnly ||
    field.sensitive ||
    ["file", "radio", "hidden"].includes(field.type);
  const attrs = `data-real-form-field="${escapeHtml(key)}" data-frame="${Number(field.frameIndex)}" data-index="${Number(field.index)}" data-type="${escapeHtml(field.type || "text")}" data-label="${escapeHtml(field.label || "")}" ${immutable ? "disabled" : ""}`;
  const value = String(field.value ?? "");
  if (field.type === "checkbox")
    return `<input type="checkbox" ${attrs} ${value === "checked" || value === "true" ? "checked" : ""} aria-label="${escapeHtml(field.label || "Form checkbox")}" />`;
  if (field.options?.length)
    return `<select ${attrs} aria-label="${escapeHtml(field.label || "Form choice")}"><option value="">Choose an option</option>${field.options
      .map((option) => {
        const optionValue = String(option.value ?? option.label ?? "");
        return `<option value="${escapeHtml(optionValue)}" ${optionValue === value ? "selected" : ""}>${escapeHtml(option.label || option.value || "")}</option>`;
      })
      .join("")}</select>`;
  if (field.type === "textarea")
    return `<textarea ${attrs} rows="3" maxlength="10000">${escapeHtml(value)}</textarea>`;
  return `<input type="${["email", "tel", "url", "number"].includes(field.type) ? field.type : "text"}" ${attrs} value="${escapeHtml(value)}" />`;
}

function openApplicationDrawer(id, ctx) {
  const data = store.data || {};
  const app = (data.applications || []).find((item) => item.id === id);
  if (!app) return;
  const info = appInfo(app);
  const job = (data.jobs || []).find((item) => item.id === app.jobId);
  const resumes = store.resumes || [];
  const resume = resumes.find((item) => item.id === app.resumeId);
  const applyLink = app.alternativeApplyUrl || job?.applyUrl || job?.url || "";
  const timeline = [];
  if (Array.isArray(app.history))
    for (const entry of app.history)
      timeline.push({
        at: entry.at || entry.createdAt || "",
        text: `${entry.state || entry.status || "Update"}${entry.note ? ` - ${entry.note}` : ""}`,
      });
  if (Array.isArray(app.timeline))
    for (const entry of app.timeline)
      timeline.push({
        at: entry.at || entry.date || "",
        text: entry.text || entry.message || entry.event || "Update",
      });
  const statusEvents = (data.statusEvents || []).filter(
    (event) => event.applicationId === id || event.appId === id,
  );
  for (const entry of statusEvents)
    timeline.push({
      at: entry.at || entry.createdAt || "",
      text: `${entry.from || "?"} to ${entry.to || entry.status || "?"}${entry.source ? ` (${entry.source})` : ""}`,
    });
  if (app.followUpsSent)
    timeline.push({
      at: app.lastFollowUpAt || app.updatedAt || "",
      text: `Follow-up sent (${app.followUpsSent} total)`,
    });
  timeline.sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0));

  const emails = [
    ...(data.mailMessages || []),
    ...(data.emailMatches || []),
    ...(data.trackerEmails || []),
  ].filter(
    (mail) =>
      mail.applicationId === id ||
      (mail.company &&
        info.company &&
        String(mail.company).toLowerCase() === info.company.toLowerCase()),
  );
  const contacts = (data.contacts || []).filter(
    (contact) =>
      contact.applicationId === id ||
      (contact.company &&
        String(contact.company).toLowerCase() === info.company.toLowerCase()),
  );
  const archive = app.archive || app.artifacts || null;
  const fields = app.fields || [];
  const unknownFields = app.unknownFields || [];
  const tailored = (data.tailoredResumes || []).find(
    (item) => item.jobId === app.jobId,
  );
  const tailoredResumeId =
    tailored?.resumeId || app.resumeId || app.tailoredResume?.resumeId || "";
  const notes =
    typeof app.notes === "string"
      ? app.notes
      : Array.isArray(app.notes)
        ? app.notes.map((note) => note.text || note).join("\n")
        : "";
  const dialog = document.getElementById("drawer");
  dialog.innerHTML = `
    <div class="drawer-head">
      <div>
        <h2 id="drawer-title">${escapeHtml(info.role)}</h2>
        <p class="muted small">${escapeHtml(info.company)} · ${escapeHtml(info.stateLabel)}</p>
      </div>
      <button type="button" class="icon-btn" data-drawer-close aria-label="Close panel">
        <svg class="icon" aria-hidden="true"><use href="#i-close"></use></svg>
      </button>
    </div>
    <div class="drawer-body">
      <dl class="kv">
        <dt>Applied</dt><dd>${escapeHtml(formatDate(info.appliedAt) || "Not recorded")}</dd>
        <dt>Last update</dt><dd>${escapeHtml(formatDate(info.updatedAt, { time: true }) || "Not recorded")}</dd>
        <dt>Resume used</dt><dd>${escapeHtml(resume ? resume.name || resume.originalName : app.resumeId ? "Resume removed" : "Default resume")}${app.resumeId ? ` · <a href="/api/resumes/${encodeURIComponent(app.resumeId)}" target="_blank" rel="noopener noreferrer">Open resume</a>` : ""}</dd>
        <dt>Location</dt><dd>${escapeHtml(info.location || job?.location || "Not listed")}</dd>
        ${job?.url ? `<dt>Posting</dt><dd><a href="${escapeHtml(job.url)}" target="_blank" rel="noopener noreferrer">Open original posting</a></dd>` : ""}
        ${app.pageUrl ? `<dt>Employer form</dt><dd><a href="${escapeHtml(app.pageUrl)}" target="_blank" rel="noopener noreferrer">Open reviewed form page</a></dd>` : ""}
      </dl>

      ${
        unknownFields.length
          ? `<section class="card card-tight stack-sm">
               <h3 style="margin: 0">Needs your answer</h3>
               <p class="small muted" style="margin: 0">Answer these missing required fields. Northstar saves the answer and continues the application.</p>
               ${unknownFields
                 .map(
                   (label) =>
                     `<label class="field"><span>${escapeHtml(label)}</span><input type="text" data-answer-input="${escapeHtml(label)}" placeholder="Type your answer" /></label>`,
                 )
                 .join("")}
               <div class="btn-row" style="margin-top: 8px"><button type="button" class="btn btn-primary btn-sm" id="drawer-save-answers">Save answers</button></div>
               <div class="small muted" id="drawer-answer-status" role="status"></div>
             </section>`
          : ""
      }
      ${(app.humanBarriers || []).length ? `<section class="card card-tight stack-sm" style="border-color: var(--amber, #d97706)"><strong>Paused for your review</strong><ul class="checklist-bullets">${app.humanBarriers.map((barrier) => `<li>${escapeHtml(barrier.label || barrier.type)}</li>`).join("")}</ul><p class="small muted">Resolve the step in the employer form, then refresh it here. Northstar will not submit while a barrier remains.</p></section>` : ""}
      ${
        tailored || app.tailoredResume
          ? `<section class="card card-tight stack-sm">
               <h3 style="margin: 0">Tailored resume for this role</h3>
               <p class="small muted" style="margin: 0">Role family: ${escapeHtml(tailored?.roleFamily || app.tailoredResume?.roleFamily || "custom")}${tailored?.valid === false ? " · review unsupported claims" : ""}</p>
               ${
                 tailoredResumeId
                   ? `<div><button type="button" class="btn btn-secondary btn-sm" id="drawer-download-tailored">Download tailored PDF</button></div>`
                   : `<p class="small muted" style="margin: 0">Open the job and press Tailor resume to save a downloadable PDF.</p>`
               }
             </section>`
          : ""
      }
      ${
        fields.length
          ? `<section>
               <h3 style="margin-bottom: 6px">${app.sessionId ? "Employer form review" : "Prepared form answers"}</h3>
               <p class="small muted">${app.sessionId ? "These are the actual fields detected on the employer form. Review each answer and source before submitting." : "This is an initial draft. Open the real employer form to verify its exact questions before submitting."}</p>
               <div class="table-wrap"><table class="table"><thead><tr><th>Field</th><th>Answer</th>${app.sessionId ? "<th>Source</th>" : ""}</tr></thead><tbody>${fields
                 .slice(0, 30)
                 .map(
                   (field) =>
                     `<tr><td>${escapeHtml(field.label)}${field.required ? " *" : ""}</td><td>${app.sessionId ? applicationFieldControl(field) : escapeHtml(field.value || "(missing)")}</td>${app.sessionId ? `<td class="small muted">${escapeHtml(field.source || "Not filled")}${field.sensitive ? " · private/confirm manually" : ""}</td>` : ""}</tr>`,
                 )
                 .join("")}</tbody></table></div>
               ${app.sessionId ? `<div class="btn-row"><button type="button" class="btn btn-secondary btn-sm" id="save-real-form">Save form edits</button><span class="small muted" role="status" id="real-form-status"></span></div>` : ""}
             </section>`
          : ""
      }
      ${
        app.state === "awaiting_user_review" &&
        app.sessionId &&
        app.formDetected &&
        !(app.unresolvedRequired || []).length &&
        !(app.humanBarriers || []).length
          ? `<section class="card card-tight stack-sm" style="border-color: var(--accent)">
               <h3 style="margin:0">Final application review</h3>
               <p class="small muted" style="margin:0">Submitting sends the résumé and answers shown above to ${escapeHtml(info.company)}. This action cannot be undone.</p>
               <label class="check"><input type="checkbox" id="confirm-real-form-submit" /><span>I reviewed the employer, answers and résumé. Submit this application.</span></label>
               <button type="button" class="btn btn-primary" id="submit-reviewed-form" disabled>Submit this application</button>
               <div class="small muted" role="status" id="submit-real-form-status"></div>
             </section>`
          : ""
      }
      ${
        app.coverLetter?.text
          ? `<section>
               <details class="collapsible"><summary>Cover letter prepared</summary><div class="collapsible-body"><div class="prose">${escapeHtml(app.coverLetter.text)}</div></div></details>
             </section>`
          : ""
      }

      <section class="card card-tight stack-sm" id="help-application-panel">
        <h3 style="margin: 0">Help this application</h3>
        ${
          app.state === "needs_help" ||
          app.state === "needs_manual" ||
          unknownFields.length
            ? `<p class="small muted" style="margin: 0">Why it is stuck: ${escapeHtml(app.note || (unknownFields.length ? `Missing answers for: ${unknownFields.join(", ")}` : "The site needs you to finish this step"))}</p>`
            : `<p class="small muted" style="margin: 0">${app.state === "submitted" ? "This application was submitted. You can still add notes or mark it applied manually if you sent it elsewhere." : "Add information, mark it applied manually, or close it as not applying."}</p>`
        }
        ${app.skipReason ? `<p class="small muted" style="margin: 0">Closed as not applying: ${escapeHtml(app.skipReason)}</p>` : ""}
        <label class="field"><span>Add information for Northstar</span><textarea id="help-info-text" rows="3" maxlength="4000" placeholder="Anything the form needs: notice period, work authorization, portfolio link..."></textarea></label>
        <div class="btn-row">
          ${job && ["prepared", "needs_help", "awaiting_user_review", "awaiting_human"].includes(app.state) && !app.submissionPending ? `<button type="button" class="btn btn-secondary btn-sm" id="inspect-employer-form">${app.sessionId ? "Refresh employer form" : app.state === "prepared" ? "Inspect employer form" : "Reopen and review form"}</button>` : ""}
          <button type="button" class="btn btn-primary btn-sm" id="help-save-all">Save changes</button>
          <button type="button" class="btn btn-secondary btn-sm" id="help-manual-applied">I applied manually</button>
          <button type="button" class="btn btn-danger btn-sm" id="help-reject">Reject</button>
          <button type="button" class="btn btn-danger btn-sm" id="help-cancel">Cancel application</button>
          <button type="button" class="btn btn-secondary btn-sm" id="help-skip">Close as not applying</button>
          <button type="button" class="btn btn-secondary btn-sm" id="help-continue">Save &amp; continue</button>
          ${applyLink ? `<a class="btn btn-secondary btn-sm" href="${escapeHtml(applyLink)}" target="_blank" rel="noopener noreferrer">Open apply page</a>` : ""}
        </div>
        <div class="small muted" id="help-action-status" role="status"></div>
        <div id="help-suggestions"></div>
        <details class="collapsible">
          <summary>Resume, cover letter and extra files</summary>
          <div class="collapsible-body stack-sm">
            ${resumes.length ? `<label class="field"><span>Resume for this application</span><select id="help-resume"><option value="">Keep current resume</option>${resumes.map((item) => `<option value="${escapeHtml(item.id)}" ${item.id === app.resumeId ? "selected" : ""}>${escapeHtml(item.originalName || item.name || "Resume")}</option>`).join("")}</select></label>` : ""}
            <div class="btn-row" style="margin-top: 6px">
              <button type="button" class="btn btn-secondary btn-sm" id="drawer-upload-manual-resume">Upload manual resume</button>
              <select id="drawer-manual-resume-select" aria-label="Existing resume"><option value="">Choose an existing resume</option>${resumes.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.originalName || item.name || "Resume")}</option>`).join("")}</select>
              <button type="button" class="btn btn-secondary btn-sm" id="drawer-use-manual-resume">Use selected</button>
            </div>
            <label class="field"><span>Cover letter for this application</span><textarea id="help-cover-letter" rows="4" maxlength="6000" placeholder="Optional: paste a cover letter for this application">${escapeHtml(app.coverLetter?.text || "")}</textarea></label>
            <label class="field"><span>Apply page link</span><input type="url" id="help-apply-url" maxlength="500" value="${escapeHtml(applyLink)}" /></label>
            <div><button type="button" class="btn btn-secondary btn-sm" id="help-save-override">Save resume, cover letter and link</button></div>
            <label class="field"><span>Attachment name</span><input type="text" id="help-attach-name" maxlength="120" placeholder="Portfolio or certificate" /></label>
            <label class="field"><span>Attachment link (https://...)</span><input type="url" id="help-attach-url" maxlength="500" placeholder="https://..." /></label>
            <div><button type="button" class="btn btn-secondary btn-sm" id="help-add-attachment">Add attachment</button></div>
            <div id="help-attachments">${(app.attachments || []).length ? `<ul class="checklist-bullets">${app.attachments.map((item) => `<li><a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.name)}</a></li>`).join("")}</ul>` : `<p class="small muted" style="margin:0">No extra files added.</p>`}</div>
          </div>
        </details>
      </section>

      <section>
        <h3 style="margin-bottom: 6px">Timeline</h3>
        ${
          timeline.length
            ? `<ul class="checklist-bullets">${timeline
                .map(
                  (entry) =>
                    `<li><strong>${escapeHtml(entry.text)}</strong> <span class="muted">${escapeHtml(formatDate(entry.at, { time: true }))}</span></li>`,
                )
                .join("")}</ul>`
            : `<p class="muted small">No updates recorded yet.</p>`
        }
      </section>

      <section>
        <h3 style="margin-bottom: 6px">Emails matched</h3>
        ${
          emails.length
            ? `<ul class="checklist-bullets">${emails
                .slice(0, 10)
                .map(
                  (mail) =>
                    `<li><strong>${escapeHtml(mail.subject || mail.category || "Email")}</strong> <span class="muted">${escapeHtml(formatDate(mail.date || mail.receivedAt || mail.at))}</span></li>`,
                )
                .join("")}</ul>`
            : `<p class="muted small">No emails matched yet. Connect Gmail in Settings to fill this in.</p>`
        }
      </section>

      <section>
        <h3 style="margin-bottom: 6px">Contacts</h3>
        ${
          contacts.length
            ? `<ul class="checklist-bullets">${contacts
                .map(
                  (contact) =>
                    `<li><strong>${escapeHtml(contact.name || "Contact")}</strong> ${escapeHtml(contact.role || contact.title || "")} ${contact.email ? `· ${escapeHtml(contact.email)}` : ""}</li>`,
                )
                .join("")}</ul>`
            : `<p class="muted small">No contacts saved for this company yet.</p>`
        }
      </section>

      <section class="field">
        <span>Notes</span>
        <textarea id="drawer-notes" rows="4" maxlength="6000">${escapeHtml(notes)}</textarea>
        <button type="button" class="btn btn-secondary btn-sm" id="drawer-save-notes">Save notes</button>
      </section>

      <section>
        <h3 style="margin-bottom: 6px">What was sent</h3>
        ${
          archive
            ? `<p class="small muted">A saved copy exists for this application (posting, resume, answers and confirmation).</p>`
            : `<p class="small muted">No saved copy yet. It is stored when the agent prepares an application for you.</p>`
        }
        ${
          job?.description
            ? `<details class="collapsible" style="margin-top: 8px"><summary>Saved posting text</summary><div class="collapsible-body"><div class="prose">${escapeHtml(job.description)}</div></div></details>`
            : ""
        }
      </section>
    </div>
    <div class="drawer-foot">
      <button type="button" class="btn btn-secondary" data-drawer-close>Close</button>
      <button type="button" class="btn btn-primary" id="drawer-followup">Log a follow-up</button>
    </div>
  `;
  dialog.hidden = false;
  const backdrop = document.getElementById("drawer-backdrop");
  backdrop.hidden = false;
  document.body.style.overflow = "hidden";
  const close = () => {
    dialog.hidden = true;
    dialog.innerHTML = "";
    backdrop.hidden = true;
    document.body.style.overflow = "";
  };
  dialog
    .querySelector("#inspect-employer-form")
    ?.addEventListener("click", async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      button.textContent = "Inspecting employer form...";
      try {
        if (app.sessionId) {
          try {
            await apiJson(
              `/api/applications/${encodeURIComponent(id)}/refresh`,
              { method: "POST", body: "{}" },
            );
          } catch (error) {
            if (
              !/server restarted|session is closed|session is no longer available/i.test(
                error.message,
              )
            )
              throw error;
            await apiJson("/api/applications/prepare", {
              method: "POST",
              body: JSON.stringify({ jobId: app.jobId }),
            });
          }
        } else {
          await apiJson("/api/applications/prepare", {
            method: "POST",
            body: JSON.stringify({ jobId: app.jobId }),
          });
        }
        await refreshFromServer();
        close();
        ctx.rerender();
        openApplicationDrawer(id, ctx);
      } catch (error) {
        toast(error.message, { error: true });
        button.disabled = false;
        button.textContent = app.sessionId
          ? "Refresh employer form"
          : "Reopen and review form";
      }
    });
  dialog
    .querySelector("#save-real-form")
    ?.addEventListener("click", async (event) => {
      const button = event.currentTarget;
      const status = dialog.querySelector("#real-form-status");
      button.disabled = true;
      if (status) status.textContent = "Saving edits to the employer form...";
      try {
        const proposed = fields.map((field) => {
          const key = `${field.frameIndex}:${field.index}`;
          const control = dialog.querySelector(
            `[data-real-form-field="${CSS.escape(key)}"]`,
          );
          const value = control
            ? control.type === "checkbox"
              ? control.checked
                ? "checked"
                : ""
              : control.value
            : field.value || "";
          return { ...field, value };
        });
        await apiJson(`/api/applications/${encodeURIComponent(id)}/answers`, {
          method: "PATCH",
          body: JSON.stringify({ fields: proposed }),
        });
        await refreshFromServer();
        close();
        ctx.rerender();
        openApplicationDrawer(id, ctx);
        toast(
          "Form edits saved. Review the updated answers before submitting.",
        );
      } catch (error) {
        if (status) status.textContent = error.message;
        toast(error.message, { error: true });
        button.disabled = false;
      }
    });
  const submitCheckbox = dialog.querySelector("#confirm-real-form-submit");
  const submitButton = dialog.querySelector("#submit-reviewed-form");
  submitCheckbox?.addEventListener("change", () => {
    submitButton.disabled = !submitCheckbox.checked;
  });
  submitButton?.addEventListener("click", async () => {
    if (!submitCheckbox?.checked) return;
    const status = dialog.querySelector("#submit-real-form-status");
    submitButton.disabled = true;
    submitButton.textContent = "Checking form and submitting...";
    if (status)
      status.textContent =
        "Rechecking the live employer form and reviewed résumé.";
    try {
      const result = await apiJson(
        `/api/applications/${encodeURIComponent(id)}/approve-submit`,
        {
          method: "POST",
          body: JSON.stringify({
            confirmedByUser: true,
            revision: app.revision,
          }),
        },
      );
      await refreshFromServer();
      close();
      ctx.rerender();
      toast(result.message || "Submission outcome recorded");
    } catch (error) {
      if (status) status.textContent = error.message;
      toast(error.message, { error: true });
      submitButton.disabled = !submitCheckbox.checked;
      submitButton.textContent = "Submit this application";
    }
  });
  dialog
    .querySelectorAll("[data-drawer-close]")
    .forEach((node) => node.addEventListener("click", close));
  backdrop.onclick = close;
  dialog
    .querySelector("#drawer-save-answers")
    ?.addEventListener("click", async () => {
      const answers = [];
      dialog.querySelectorAll("[data-answer-input]").forEach((input) => {
        const label = input.dataset.answerInput;
        const value = input.value.trim();
        if (value) answers.push({ fieldId: label, value, remember: true });
      });
      const status = dialog.querySelector("#drawer-answer-status");
      if (!answers.length) {
        toast("Type at least one answer first.", { error: true });
        return;
      }
      const button = dialog.querySelector("#drawer-save-answers");
      button.disabled = true;
      try {
        await apiJson(`/api/applications/${encodeURIComponent(id)}/answers`, {
          method: "POST",
          body: JSON.stringify({ answers }),
        });
        toast("Answers saved");
        await refreshFromServer();
        close();
        ctx.rerender();
      } catch (error) {
        if (status) status.textContent = error.message;
        toast(error.message, { error: true });
        button.disabled = false;
      }
    });
  dialog
    .querySelector("#drawer-download-tailored")
    ?.addEventListener("click", async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const entry = (store.data.tailoredResumes || []).find(
          (item) => item.jobId === app.jobId,
        );
        const resumeId =
          entry?.resumeId || app.resumeId || app.tailoredResume?.resumeId;
        if (!resumeId) throw new Error("Tailored resume is missing.");
        await downloadFrom(
          `/api/resumes/${encodeURIComponent(resumeId)}`,
          {},
          `Tailored-${info.company}-${info.role}.pdf`,
        );
        toast("Tailored resume downloaded");
      } catch (error) {
        toast(error.message, { error: true });
      } finally {
        button.disabled = false;
      }
    });
  dialog
    .querySelector("#drawer-upload-manual-resume")
    ?.addEventListener("click", async () => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept =
        ".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      input.addEventListener("change", async () => {
        const file = input.files && input.files[0];
        if (!file) return;
        if (!/\.(pdf|docx)$/i.test(file.name)) {
          toast("Choose a PDF or Word (.docx) resume.", { error: true });
          return;
        }
        const reader = new FileReader();
        reader.onload = async () => {
          try {
            const dataBase64 = String(reader.result).split(",")[1] || "";
            const { resume } = await apiJson("/api/resumes", {
              method: "POST",
              body: JSON.stringify({
                name: file.name,
                type: file.type,
                dataBase64,
              }),
            });
            const appTarget = (store.data?.applications || []).find(
              (item) => item.id === id,
            );
            const jobId = appTarget?.jobId;
            await saveData((current) => {
              const target = (current.applications || []).find(
                (item) => item.id === id,
              );
              if (target) target.resumeId = resume.id;
              if (jobId) {
                current.jobResumeSelections ||= {};
                current.jobResumeSelections[jobId] = resume.id;
              }
            });
            await refreshResumes();
            await refreshFromServer();
            toast("Manual resume uploaded and selected");
            close();
            ctx.rerender();
          } catch (error) {
            toast(error.message, { error: true });
          }
        };
        reader.readAsDataURL(file);
      });
      input.click();
    });
  dialog
    .querySelector("#drawer-use-manual-resume")
    ?.addEventListener("click", async () => {
      const resumeId =
        dialog.querySelector("#drawer-manual-resume-select")?.value || "";
      if (!resumeId) {
        toast("Choose a resume first.", { error: true });
        return;
      }
      try {
        await apiJson(`/api/applications/${encodeURIComponent(id)}/help`, {
          method: "POST",
          body: JSON.stringify({ action: "override", resumeId }),
        });
        const appTarget = (store.data?.applications || []).find(
          (item) => item.id === id,
        );
        const jobId = appTarget?.jobId;
        await saveData((current) => {
          if (jobId) {
            current.jobResumeSelections ||= {};
            current.jobResumeSelections[jobId] = resumeId;
          }
          const target = (current.applications || []).find(
            (item) => item.id === id,
          );
          if (target) target.resumeId = resumeId;
        });
        await refreshResumes();
        await refreshFromServer();
        toast("Resume selected for this application");
        close();
        ctx.rerender();
      } catch (error) {
        toast(error.message, { error: true });
      }
    });
  const helpCall = async (action, extra = {}) => {
    const status = dialog.querySelector("#help-action-status");
    if (status) status.textContent = "Saving...";
    try {
      await apiJson(`/api/applications/${encodeURIComponent(id)}/help`, {
        method: "POST",
        body: JSON.stringify({ action, ...extra }),
      });
      toast("Saved");
      await refreshFromServer();
      close();
      ctx.rerender();
    } catch (error) {
      if (status) status.textContent = error.message;
      toast(error.message, { error: true });
    }
  };
  dialog
    .querySelector("#help-save-all")
    ?.addEventListener("click", async () => {
      const status = dialog.querySelector("#help-action-status");
      if (status) status.textContent = "Saving...";
      try {
        const text =
          dialog.querySelector("#help-info-text")?.value.trim() || "";
        if (text)
          await apiJson(`/api/applications/${encodeURIComponent(id)}/help`, {
            method: "POST",
            body: JSON.stringify({ action: "note", text }),
          });
        const resumeId = dialog.querySelector("#help-resume")?.value || "";
        const coverLetterText =
          dialog.querySelector("#help-cover-letter")?.value.trim() || "";
        const alternativeApplyUrl =
          dialog.querySelector("#help-apply-url")?.value.trim() || "";
        if (resumeId || coverLetterText || alternativeApplyUrl)
          await apiJson(`/api/applications/${encodeURIComponent(id)}/help`, {
            method: "POST",
            body: JSON.stringify({
              action: "override",
              resumeId,
              coverLetterText,
              alternativeApplyUrl,
            }),
          });
        const attachName =
          dialog.querySelector("#help-attach-name")?.value.trim() || "";
        const attachUrl =
          dialog.querySelector("#help-attach-url")?.value.trim() || "";
        if (attachName && attachUrl)
          await apiJson(`/api/applications/${encodeURIComponent(id)}/help`, {
            method: "POST",
            body: JSON.stringify({
              action: "attachment",
              name: attachName,
              url: attachUrl,
            }),
          });
        toast("Saved");
        await refreshFromServer();
        close();
        ctx.rerender();
      } catch (error) {
        if (status) status.textContent = error.message;
        toast(error.message, { error: true });
      }
    });
  dialog.querySelector("#help-reject")?.addEventListener("click", () => {
    const reason = window.prompt(
      "Why are you rejecting this application? (optional)",
    );
    if (reason === null) return;
    helpCall("reject", { reason });
  });
  dialog.querySelector("#help-cancel")?.addEventListener("click", () => {
    const reason = window.prompt(
      "Why are you cancelling this application? (optional)",
    );
    if (reason === null) return;
    helpCall("cancel", { reason });
  });
  dialog
    .querySelector("#help-manual-applied")
    ?.addEventListener("click", () => helpCall("manual_applied"));
  dialog.querySelector("#help-skip")?.addEventListener("click", () => {
    const reason = window.prompt(
      "Why are you closing this application? (optional)",
    );
    if (reason === null) return;
    helpCall("skip", { reason });
  });
  dialog
    .querySelector("#help-continue")
    ?.addEventListener("click", () => helpCall("continue"));
  dialog.querySelector("#help-save-override")?.addEventListener("click", () => {
    const resumeId = dialog.querySelector("#help-resume")?.value || "";
    const coverLetterText =
      dialog.querySelector("#help-cover-letter")?.value.trim() || "";
    const alternativeApplyUrl =
      dialog.querySelector("#help-apply-url")?.value.trim() || "";
    helpCall("override", {
      resumeId,
      coverLetterText,
      alternativeApplyUrl,
    });
  });
  dialog
    .querySelector("#help-add-attachment")
    ?.addEventListener("click", () => {
      const name =
        dialog.querySelector("#help-attach-name")?.value.trim() || "";
      const url = dialog.querySelector("#help-attach-url")?.value.trim() || "";
      if (!name || !url) {
        toast("Add a name and a link first.", { error: true });
        return;
      }
      helpCall("attachment", { name, url });
    });
  // Suggested answers with confidence for missing fields.
  apiJson(`/api/applications/${encodeURIComponent(id)}/help`)
    .then((info) => {
      const box = dialog.querySelector("#help-suggestions");
      if (!box || !info?.suggestions?.length) return;
      box.innerHTML = `<div class="stack-sm">${info.suggestions
        .map(
          (item) => `<div class="card card-tight">
            <div class="small"><strong>${escapeHtml(item.label)}</strong> <span class="badge">${item.confidence === "high" ? "High confidence" : item.confidence === "medium" ? "Medium confidence" : "No suggestion yet"}</span></div>
            ${
              item.answer
                ? `<p class="small" style="margin:4px 0">${escapeHtml(item.answer.slice(0, 220))}</p>
              <div class="row">
                <label class="check"><input type="checkbox" data-use-suggestion="${escapeHtml(item.label)}" /><span>Use this suggestion</span></label>
                <label class="check"><input type="checkbox" data-remember-suggestion="${escapeHtml(item.label)}" checked /><span>Remember for future</span></label>
              </div>`
                : `<p class="small muted" style="margin:4px 0">Add this in Profile or Answer Bank to reuse it.</p>`
            }
          </div>`,
        )
        .join("")}</div>`;
      box.querySelectorAll("[data-use-suggestion]").forEach((check) =>
        check.addEventListener("change", () => {
          const label = check.dataset.useSuggestion;
          const entry = info.suggestions.find((s) => s.label === label);
          const input = dialog.querySelector(
            `[data-answer-input="${CSS.escape(label)}"]`,
          );
          if (input && check.checked && entry?.answer)
            input.value = entry.answer;
        }),
      );
    })
    .catch(() => {});
  dialog
    .querySelector("#drawer-save-notes")
    .addEventListener("click", async () => {
      const value = dialog.querySelector("#drawer-notes").value;
      try {
        await saveData((current) => {
          const target = (current.applications || []).find(
            (item) => item.id === id,
          );
          if (target) {
            target.notes = value;
            target.updatedAt = new Date().toISOString();
          }
        });
        toast("Notes saved");
        ctx.rerender();
      } catch (error) {
        toast(error.message, { error: true });
      }
    });
  dialog
    .querySelector("#drawer-followup")
    .addEventListener("click", async () => {
      const button = dialog.querySelector("#drawer-followup");
      button.disabled = true;
      try {
        const now = new Date().toISOString();
        await saveData((current) => {
          const target = (current.applications || []).find(
            (item) => item.id === id,
          );
          if (!target) return;
          target.followUpsSent = Number(target.followUpsSent || 0) + 1;
          target.lastFollowUpAt = now;
          target.updatedAt = now;
          target.history = [
            ...(target.history || []),
            { state: "follow_up", note: "Owner logged a follow-up", at: now },
          ];
        });
        toast("Follow-up logged");
        close();
        ctx.rerender();
      } catch (error) {
        toast(error.message, { error: true });
        button.disabled = false;
      }
    });
}

export function renderApplications(root, ctx) {
  const apps = filteredApps();
  const all = allApplications();
  const companies = [...new Set(all.map((app) => app.company))].sort();
  const resumes = store.resumes || [];
  const savedViews = loadSavedViews();
  const filtersActive =
    view.search ||
    view.status !== "all" ||
    view.company !== "all" ||
    view.resume !== "all" ||
    view.date !== "all";

  const controls = `
    <div class="row-between">
      <div class="segmented" role="group" aria-label="Board or list view">
        <button type="button" data-mode="board" aria-pressed="${view.mode === "board"}">Board</button>
        <button type="button" data-mode="list" aria-pressed="${view.mode === "list"}">List</button>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-secondary btn-sm" id="apps-export">Export CSV</button>
        <button type="button" class="btn btn-primary btn-sm" id="apps-add">Add manually</button>
      </div>
    </div>
    <div class="search-row">
      <input type="search" id="apps-search" value="${escapeHtml(view.search)}" placeholder="Search company or role" aria-label="Search applications" />
      <select id="apps-status" aria-label="Status">
        <option value="all">All stages</option>
        ${STAGES.map(
          (stage) =>
            `<option value="${stage}" ${view.status === stage ? "selected" : ""}>${stage}</option>`,
        ).join("")}
      </select>
      <select id="apps-company" aria-label="Company">
        <option value="all">All companies</option>
        ${companies
          .map(
            (company) =>
              `<option value="${escapeHtml(company)}" ${view.company === company ? "selected" : ""}>${escapeHtml(company)}</option>`,
          )
          .join("")}
      </select>
      <select id="apps-resume" aria-label="Resume used">
        <option value="all">All resumes</option>
        <option value="default" ${view.resume === "default" ? "selected" : ""}>Default resume</option>
        <option value="named" ${view.resume === "named" ? "selected" : ""}>Any named resume</option>
        ${resumes
          .map(
            (resume) =>
              `<option value="${escapeHtml(resume.id)}" ${view.resume === resume.id ? "selected" : ""}>${escapeHtml(resume.name || resume.originalName)}</option>`,
          )
          .join("")}
      </select>
    </div>
    <div class="row-between">
      <div class="row">
        <label class="small muted" for="apps-date">Added</label>
        <select id="apps-date" aria-label="Date added" style="width: auto">
          <option value="all" ${view.date === "all" ? "selected" : ""}>Any time</option>
          <option value="7" ${view.date === "7" ? "selected" : ""}>Last 7 days</option>
          <option value="30" ${view.date === "30" ? "selected" : ""}>Last 30 days</option>
          <option value="90" ${view.date === "90" ? "selected" : ""}>Last 90 days</option>
        </select>
        <label class="small muted" for="apps-sort">Sort by</label>
        <select id="apps-sort" aria-label="Sort by" style="width: auto">
          <option value="newest" ${view.sort === "newest" ? "selected" : ""}>Newest first</option>
          <option value="oldest" ${view.sort === "oldest" ? "selected" : ""}>Oldest first</option>
          <option value="company" ${view.sort === "company" ? "selected" : ""}>Company</option>
          <option value="stage" ${view.sort === "stage" ? "selected" : ""}>Stage</option>
        </select>
      </div>
      <div class="row">
        <select id="apps-views" aria-label="Saved views" style="width: auto">
          <option value="">Saved views...</option>
          ${savedViews
            .map(
              (saved, index) =>
                `<option value="${index}">${escapeHtml(saved.name)}</option>`,
            )
            .join("")}
        </select>
        <button type="button" class="btn btn-ghost btn-sm" id="apps-save-view">Save view</button>
      </div>
    </div>
  `;

  const needingAction = all.filter(
    (app) =>
      app.raw.state === "needs_help" ||
      (app.raw.unknownFields || []).length > 0,
  );
  const actionPanel = needingAction.length
    ? `<div class="card card-tight stack-sm" style="border-color: var(--amber, #d97706)">
         <strong>Needs your action (${needingAction.length})</strong>
         <p class="small muted" style="margin: 0">Northstar prepared these applications and is waiting for your answer before it can continue.</p>
         ${needingAction
           .map(
             (app) =>
               `<div class="row-between"><div class="grow"><strong>${escapeHtml(app.role)}</strong> <span class="small muted">· ${escapeHtml(app.company)} · ${escapeHtml((app.raw.unknownFields || []).join(", ") || "Missing answer")}</span></div><button type="button" class="btn btn-primary btn-sm" data-open-app="${escapeHtml(app.id)}">Answer</button></div>`,
           )
           .join("")}
       </div>`
    : "";

  let content;
  if (!all.length) {
    content = emptyState(
      "No applications yet",
      "Approve a job and the agent prepares it, or add one you sent yourself.",
      `<button type="button" class="btn btn-secondary btn-sm" id="apps-empty-add">Add manually</button>`,
    );
  } else if (!apps.length) {
    content = emptyState(
      "No applications match these filters",
      "Clear the search or pick another stage.",
      `<button type="button" class="btn btn-secondary btn-sm" id="apps-clear-filters">Clear filters</button>`,
    );
  } else if (view.mode === "board") {
    content = `<div class="board">${STAGES.map((stage) => {
      const items = apps.filter((app) => app.stage === stage);
      return `<section class="board-col" aria-label="${stage}">
        <h3>${stage}<span class="badge">${items.length}</span></h3>
        ${
          items.length
            ? items
                .map(
                  (app) => `
              <button type="button" class="board-card" data-open-app="${escapeHtml(app.id)}">
                <strong>${escapeHtml(app.role)}</strong>
                <span class="small muted">${escapeHtml(app.company)}</span>
                <span class="small muted">${escapeHtml(app.stateLabel)} · ${escapeHtml(formatDate(app.createdAt))}</span>
              </button>`,
                )
                .join("")
            : `<p class="small muted">Nothing here yet.</p>`
        }
      </section>`;
    }).join("")}</div>`;
  } else {
    content = dataTable(
      [
        {
          key: "role",
          label: "Role",
          render: (app) =>
            `<button type="button" class="btn btn-ghost btn-sm" data-open-app="${escapeHtml(app.id)}">${escapeHtml(app.role)}</button>`,
        },
        {
          key: "company",
          label: "Company",
          render: (app) => escapeHtml(app.company),
        },
        {
          key: "stage",
          label: "Stage",
          render: (app) =>
            `<span class="badge ${app.stage === "Offer" ? "badge-green" : app.stage === "Closed" ? "badge-red" : "badge-accent"}">${escapeHtml(app.stateLabel)}</span>`,
        },
        {
          key: "applied",
          label: "Applied",
          render: (app) => escapeHtml(formatDate(app.appliedAt)),
        },
        {
          key: "resume",
          label: "Resume",
          render: (app) =>
            escapeHtml(
              (store.resumes || []).find((item) => item.id === app.resumeId)
                ?.name || "Default",
            ),
        },
      ],
      apps,
    );
  }

  root.innerHTML = `
    <div class="stack">
      ${controls}
      ${actionPanel}
      ${content}
    </div>
  `;

  root.querySelectorAll("[data-mode]").forEach((button) =>
    button.addEventListener("click", () => {
      view.mode = button.dataset.mode;
      ctx.rerender();
    }),
  );
  root.querySelector("#apps-export")?.addEventListener("click", exportCsv);
  root
    .querySelectorAll("#apps-add, #apps-empty-add")
    .forEach((button) =>
      button.addEventListener("click", () => openAddApplicationDialog(ctx)),
    );
  root.querySelector("#apps-clear-filters")?.addEventListener("click", () => {
    view.search = "";
    view.status = "all";
    view.company = "all";
    view.resume = "all";
    view.date = "all";
    view.sort = "newest";
    ctx.rerender();
  });
  const search = root.querySelector("#apps-search");
  let timer = null;
  search.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      view.search = search.value;
      ctx.rerender();
      const next = document.getElementById("apps-search");
      next.focus();
      next.setSelectionRange(next.value.length, next.value.length);
    }, 250);
  });
  root.querySelector("#apps-status").addEventListener("change", (event) => {
    view.status = event.target.value;
    ctx.rerender();
  });
  root.querySelector("#apps-company").addEventListener("change", (event) => {
    view.company = event.target.value;
    ctx.rerender();
  });
  root.querySelector("#apps-resume").addEventListener("change", (event) => {
    view.resume = event.target.value;
    ctx.rerender();
  });
  root.querySelector("#apps-date").addEventListener("change", (event) => {
    view.date = event.target.value;
    ctx.rerender();
  });
  root.querySelector("#apps-sort").addEventListener("change", (event) => {
    view.sort = event.target.value;
    ctx.rerender();
  });
  root.querySelector("#apps-views").addEventListener("change", (event) => {
    const saved = loadSavedViews()[Number(event.target.value)];
    if (!saved) return;
    Object.assign(view, saved.filters);
    ctx.rerender();
  });
  root.querySelector("#apps-save-view").addEventListener("click", () => {
    const name = window.prompt(
      "Name this view (for example: Interviews this month)",
    );
    if (!name || !name.trim()) return;
    const views = loadSavedViews().filter((item) => item.name !== name.trim());
    views.unshift({
      name: name.trim().slice(0, 60),
      filters: {
        search: view.search,
        status: view.status,
        company: view.company,
        resume: view.resume,
        date: view.date,
        sort: view.sort,
        mode: view.mode,
      },
    });
    saveSavedViews(views);
    toast("View saved");
    ctx.rerender();
  });
  root
    .querySelectorAll("[data-open-app]")
    .forEach((button) =>
      button.addEventListener("click", () =>
        openApplicationDrawer(button.dataset.openApp, ctx),
      ),
    );
  void filtersActive;
  void listText;
  void stageOfJobState;
  if (ctx.state?.openApplicationId) {
    const pendingId = ctx.state.openApplicationId;
    delete ctx.state.openApplicationId;
    openApplicationDrawer(pendingId, ctx);
  }
}
