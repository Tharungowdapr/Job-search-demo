// Outreach: weekly referral goal, Monday target plan, draft notes, contacts and warm nudges.
// Northstar drafts only. The owner sends every message and logs it here.
import { apiJson, escapeHtml } from "../api.js";
import { toast } from "../toast.js";
import { formatDate } from "../components/format.js";

const KINDS = [
  ["referral", "Referral ask"],
  ["recruiter", "Recruiter intro"],
  ["founder", "Founder intro"],
  ["thank_you", "Thank you"],
  ["follow_up", "Follow-up"],
];
const CHANNELS = [
  ["linkedin", "LinkedIn"],
  ["email", "Email"],
  ["gmail_draft", "Gmail draft"],
  ["whatsapp", "WhatsApp"],
  ["other", "Other"],
];
const CONTACT_STATUSES = ["new", "drafted", "sent", "replied", "referred", "declined"];
const WARM_CONNECTIONS = [
  ["alumni", "Alumni"],
  ["placement_cell", "Placement cell"],
  ["project_collaborator", "Project collaborator"],
  ["previous_interviewer", "Previous interviewer"],
  ["other", "Other"],
];

let lastDraft = null;
let draftContext = {};

async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the textarea method.
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

function pct(value) {
  return `${Math.round(Number(value) || 0)}%`;
}

function renderDraft(root, ctx) {
  const box = root.querySelector("#outreach-draft-box");
  if (!box) return;
  if (!lastDraft) {
    box.innerHTML = `<p class="small muted">Pick a target and press Make draft. Edit the text in your own app before you send it.</p>`;
    return;
  }
  const draft = lastDraft;
  const issues = draft.confirmation?.issues || [];
  box.innerHTML = `<div class="stack-sm">
    <div class="row-between">
      <strong>${escapeHtml(draft.kind)} · variant ${escapeHtml(draft.variant)}</strong>
      <span class="badge">${Number(draft.words) || 0} words (max ${Number(draft.maxWords) || 0})</span>
    </div>
    <label class="field"><span>Subject</span><input type="text" id="outreach-subject" readonly value="${escapeHtml(draft.subject || "")}" /></label>
    <label class="field"><span>Message</span><textarea id="outreach-body" rows="7" readonly>${escapeHtml(draft.body || "")}</textarea></label>
    ${(draft.projects || []).length ? `<div class="small muted">Uses your projects: ${escapeHtml((draft.projects || []).join(", "))}</div>` : ""}
    ${
      issues.length
        ? `<div class="card card-tight" style="border-color: var(--amber, #d97706)"><strong class="small">Check before you send</strong><ul class="checklist-bullets small">${issues.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul></div>`
        : `<div class="small muted">Fact check passed. Every claim comes from your profile.</div>`
    }
    <div class="row">
      <label class="field" style="margin:0"><span class="small muted">Where will you send it?</span><select id="outreach-channel">${CHANNELS.map(([value, label]) => `<option value="${value}">${escapeHtml(label)}</option>`).join("")}</select></label>
      <button type="button" class="btn btn-secondary btn-sm" id="outreach-copy">Copy message</button>
      <button type="button" class="btn btn-primary btn-sm" id="outreach-log-sent">Log as sent</button>
    </div>
    <div class="small muted">Northstar never sends messages. Copy the text, send it in your own app, then log it here.</div>
  </div>`;
  box.querySelector("#outreach-copy")?.addEventListener("click", async () => {
    const text = `${draft.subject || ""}\n\n${draft.body || ""}`.trim();
    const ok = await copyText(text);
    if (ok) toast("Message copied");
    else toast("Could not copy. Select the text and copy it.", { error: true });
  });
  box.querySelector("#outreach-log-sent")?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await apiJson("/api/outreach/events", {
        method: "POST",
        body: JSON.stringify({
          kind: draft.kind,
          template: draft.kind,
          variant: draft.variant,
          channel: box.querySelector("#outreach-channel")?.value || "linkedin",
          type: "sent",
          jobId: draftContext.jobId || null,
          contactId: draftContext.contactId || null,
          note: draft.subject || "",
        }),
      });
      lastDraft = null;
      toast("Logged as sent");
      ctx.rerender();
    } catch (error) {
      toast(error.message, { error: true });
      button.disabled = false;
    }
  });
}

export async function renderOutreach(root, ctx) {
  root.innerHTML = `<div class="stack"><div class="skeleton" style="height:120px"></div></div>`;
  let plan;
  try {
    plan = await apiJson("/api/outreach/plan");
  } catch (error) {
    root.innerHTML = `<div class="card"><p>Could not load Outreach: ${escapeHtml(error.message)}</p></div>`;
    return;
  }
  const progress = plan.progress || {};
  const targets = plan.plan?.targets || [];
  const nudges = plan.nudges || { tasks: [], weekly: null };
  const analytics = plan.analytics || { totals: {} };
  const startup = plan.startup || { jobs: [] };
  const contacts = plan.contacts || [];
  const events = plan.events || [];
  const totals = analytics.totals || {};
  const targetOptions = targets
    .map((target) => `<option value="${escapeHtml(target.jobId || "")}">${escapeHtml(target.company || "Company")} — ${escapeHtml(target.title || "Role")}</option>`)
    .join("");
  const contactOptions = contacts
    .map((contact) => `<option value="${escapeHtml(contact.id)}">${escapeHtml(contact.name)}${contact.company ? ` (${escapeHtml(contact.company)})` : ""}</option>`)
    .join("");

  root.innerHTML = `<div class="stack">
    <section class="card" id="outreach-progress-card">
      <div class="card-head">
        <div>
          <h2>This week's outreach goal</h2>
          <p class="muted small">Drafts are for your review. Northstar never sends a message for you.</p>
        </div>
        <span class="badge ${progress.onTrack ? "badge-green" : ""}">${Number(progress.sent) || 0} of ${Number(progress.goal) || 0} sent</span>
      </div>
      <div class="progress" role="progressbar" aria-valuenow="${Number(progress.percent) || 0}" aria-valuemin="0" aria-valuemax="100" aria-label="Weekly referral progress"><span style="width: ${Math.max(0, Math.min(100, Number(progress.percent) || 0))}%"></span></div>
      <div class="row small muted" style="margin-top: 8px">
        <span>Sent: <strong>${Number(progress.sent) || 0}</strong></span>
        <span>Replied: <strong>${Number(progress.replied) || 0}</strong></span>
        <span>Referred: <strong>${Number(progress.referred) || 0}</strong></span>
        <span>Left this week: <strong>${Number(progress.remaining) || 0}</strong></span>
      </div>
    </section>

    <section class="card" id="outreach-targets-card">
      <div class="card-head">
        <div>
          <h2>Monday target list</h2>
          <p class="muted small">Strong matches from your saved jobs. Find people first, then make a short note.</p>
        </div>
      </div>
      ${
        targets.length
          ? `<div class="list">${targets
              .map(
                (target) => `<div class="stack-sm" style="padding: 10px 0; border-bottom: 1px solid var(--line)">
                  <div class="row-between">
                    <div class="grow">
                      <strong>${escapeHtml(target.company || "Company")}</strong> — ${escapeHtml(target.title || "Role")}
                      <div class="small muted">Score ${Number(target.score) || 0} · ${escapeHtml(target.reason || "strong match")}</div>
                    </div>
                    <div class="row">
                      <button type="button" class="btn btn-secondary btn-sm" data-outreach-draft="referral" data-job="${escapeHtml(target.jobId || "")}">Referral draft</button>
                      <button type="button" class="btn btn-secondary btn-sm" data-outreach-draft="recruiter" data-job="${escapeHtml(target.jobId || "")}">Recruiter draft</button>
                    </div>
                  </div>
                  ${
                    (target.links || []).length
                      ? `<details class="collapsible"><summary>Find people to contact<span class="meta">${(target.links || []).length} searches</span></summary><div class="collapsible-body"><ul class="checklist-bullets small">${(target.links || []).map((link) => `<li><a href="${escapeHtml(link.url || "#")}" target="_blank" rel="noopener noreferrer">${escapeHtml(link.label || "Search")}</a></li>`).join("")}</ul></div></details>`
                      : ""
                  }
                </div>`,
              )
              .join("")}</div>`
          : `<p class="muted small">No strong matches yet. Approve or save more jobs with a score of 70 or more.</p>`
      }
      <details class="collapsible" style="margin-top: 10px">
        <summary>Build a contact search for any company</summary>
        <div class="collapsible-body stack-sm">
          <div class="form-grid">
            <label class="field"><span>Company</span><input type="text" id="outreach-target-company" maxlength="120" placeholder="Acme" /></label>
            <label class="field"><span>Role</span><input type="text" id="outreach-target-role" maxlength="120" placeholder="Backend Engineer" /></label>
          </div>
          <div><button type="button" class="btn btn-secondary btn-sm" id="outreach-build-target">Find people</button></div>
          <div id="outreach-target-result"></div>
        </div>
      </details>
    </section>

    <section class="card" id="outreach-draft-card">
      <div class="card-head">
        <div>
          <h2>Make a note</h2>
          <p class="muted small">Short, honest notes built from your profile. Northstar does not invent experience.</p>
        </div>
      </div>
      <div class="form-grid">
        <label class="field"><span>Type</span><select id="outreach-kind">${KINDS.map(([value, label]) => `<option value="${value}">${escapeHtml(label)}</option>`).join("")}</select></label>
        <label class="field"><span>Variant</span><select id="outreach-variant"><option value="A">A</option><option value="B">B</option></select></label>
        <label class="field"><span>Target job</span><select id="outreach-job"><option value="">No specific job</option>${targetOptions}</select></label>
        <label class="field"><span>Saved contact</span><select id="outreach-contact"><option value="">No saved contact</option>${contactOptions}</select></label>
        <label class="field"><span>Or type a name</span><input type="text" id="outreach-contact-name" maxlength="80" placeholder="First name" /></label>
      </div>
      <div class="btn-row"><button type="button" class="btn btn-primary btn-sm" id="outreach-make-draft">Make draft</button></div>
      <div id="outreach-draft-box" class="card card-tight" style="margin-top: 10px"><p class="small muted">Pick a target and press Make draft.</p></div>
    </section>

    <section class="card" id="outreach-nudges-card">
      <div class="card-head">
        <div>
          <h2>Warm contacts</h2>
          <p class="muted small">Alumni, placement cell, project collaborators and previous interviewers.</p>
        </div>
      </div>
      ${nudges.weekly ? `<p class="small">${escapeHtml(nudges.weekly.message || "")}</p>` : ""}
      ${
        (nudges.tasks || []).length
          ? `<div class="list">${nudges.tasks
              .map(
                (task) => `<div class="row-between">
                  <div class="grow"><strong>${escapeHtml(task.name || "Contact")}</strong><div class="small muted">${escapeHtml(task.message || "")} · ${escapeHtml(formatDate(task.dueAt))}</div></div>
                  <button type="button" class="btn btn-secondary btn-sm" data-log-followup="${escapeHtml(task.contactId || "")}">Log follow-up sent</button>
                </div>`,
              )
              .join("")}</div>`
          : `<p class="small muted">No follow-ups due today.</p>`
      }
    </section>

    <section class="card" id="outreach-contacts-card">
      <div class="card-head">
        <div>
          <h2>Contacts (${contacts.length})</h2>
          <p class="muted small">People you plan to contact. Update their status as things move.</p>
        </div>
      </div>
      ${
        contacts.length
          ? `<div class="list">${contacts
              .map(
                (contact) => `<div class="row-between">
                  <div class="grow">
                    <strong>${escapeHtml(contact.name)}</strong>${contact.company ? ` <span class="small muted">· ${escapeHtml(contact.company)}${contact.role ? ` · ${escapeHtml(contact.role)}` : ""}</span>` : ""}
                    <div class="small muted">${escapeHtml(contact.channel || "linkedin")} · ${escapeHtml(contact.howConnected || "other")}${contact.link ? ` · <a href="${escapeHtml(contact.link)}" target="_blank" rel="noopener noreferrer">profile</a>` : ""}</div>
                  </div>
                  <div class="row">
                    <span class="badge ${contact.status === "replied" || contact.status === "referred" ? "badge-green" : ""}">${escapeHtml(contact.status || "new")}</span>
                    <select data-contact-status="${escapeHtml(contact.id)}" aria-label="Status for ${escapeHtml(contact.name)}">${CONTACT_STATUSES.map((status) => `<option value="${status}" ${status === contact.status ? "selected" : ""}>${status}</option>`).join("")}</select>
                  </div>
                </div>`,
              )
              .join("")}</div>`
          : `<p class="small muted">No contacts yet. Add one below.</p>`
      }
      <details class="collapsible" style="margin-top: 10px">
        <summary>Add a contact</summary>
        <div class="collapsible-body stack-sm">
          <div class="form-grid">
            <label class="field"><span>Name</span><input type="text" id="outreach-contact-new-name" maxlength="80" placeholder="Asha Rao" /></label>
            <label class="field"><span>Company</span><input type="text" id="outreach-contact-new-company" maxlength="120" placeholder="Acme" /></label>
            <label class="field"><span>Role</span><input type="text" id="outreach-contact-new-role" maxlength="120" placeholder="Engineering manager" /></label>
            <label class="field"><span>Profile link</span><input type="url" id="outreach-contact-new-link" maxlength="400" placeholder="https://linkedin.com/in/..." /></label>
            <label class="field"><span>Channel</span><select id="outreach-contact-new-channel">${CHANNELS.map(([value, label]) => `<option value="${value}">${escapeHtml(label)}</option>`).join("")}</select></label>
            <label class="field"><span>How you know them</span><select id="outreach-contact-new-connection">${WARM_CONNECTIONS.map(([value, label]) => `<option value="${value}">${escapeHtml(label)}</option>`).join("")}</select></label>
          </div>
          <div><button type="button" class="btn btn-primary btn-sm" id="outreach-add-contact">Add contact</button></div>
        </div>
      </details>
    </section>

    <section class="card" id="outreach-analytics-card">
      <div class="card-head">
        <div>
          <h2>Outreach results</h2>
          <p class="muted small">From what you log. No outside tracking.</p>
        </div>
      </div>
      <div class="row">
        <span class="badge">Sent ${Number(totals.sent) || 0}</span>
        <span class="badge">Replied ${Number(totals.replied) || 0}</span>
        <span class="badge">Referred ${Number(totals.referred) || 0}</span>
        <span class="badge">Reply rate ${pct(totals.replyRate)}</span>
        <span class="badge">Referral rate ${pct(totals.referralRate)}</span>
      </div>
      ${
        Object.keys(analytics.byTemplate || {}).length
          ? `<div class="table-wrap" style="margin-top: 10px"><table class="table"><thead><tr><th>Template</th><th>Sent</th><th>Replied</th><th>Referred</th><th>Reply rate</th></tr></thead><tbody>${Object.entries(analytics.byTemplate || {}).map(([name, row]) => `<tr><td>${escapeHtml(name)}</td><td>${Number(row.sent) || 0}</td><td>${Number(row.replied) || 0}</td><td>${Number(row.referred) || 0}</td><td>${pct(row.replyRate)}</td></tr>`).join("")}</tbody></table></div>`
          : ""
      }
    </section>

    ${
      (startup.jobs || []).length
        ? `<section class="card" id="outreach-startup-card">
            <div class="card-head"><div><h2>Startup lane</h2><p class="muted small">${escapeHtml(startup.note || "Track startup outcomes separately.")}</p></div></div>
            <div class="list">${(startup.jobs || []).slice(0, 8).map((job) => `<div class="row-between"><div class="grow"><strong>${escapeHtml(job.company || "Startup")}</strong> — ${escapeHtml(job.title || "Role")}</div>${job.url ? `<a class="btn btn-secondary btn-sm" href="${escapeHtml(job.url)}" target="_blank" rel="noopener noreferrer">Open job</a>` : ""}</div>`).join("")}</div>
          </section>`
        : ""
    }

    <section class="card" id="outreach-events-card">
      <div class="card-head"><div><h2>Recent activity</h2><p class="muted small">Latest notes you logged.</p></div></div>
      ${
        events.length
          ? `<div class="list">${events
              .slice(0, 8)
              .map(
                (event) => `<div class="row-between"><div class="grow"><strong>${escapeHtml(event.type || "sent")}</strong> · ${escapeHtml(event.kind || event.template || "referral")} <span class="small muted">via ${escapeHtml(event.channel || "other")}${event.note ? ` · ${escapeHtml(String(event.note).slice(0, 80))}` : ""}</span></div><span class="small muted">${escapeHtml(formatDate(event.sentAt))}</span></div>`,
              )
              .join("")}</div>`
          : `<p class="small muted">No activity logged yet.</p>`
      }
    </section>
  </div>`;

  renderDraft(root, ctx);

  const makeDraft = async (overrides = {}) => {
    const kind = overrides.kind || root.querySelector("#outreach-kind")?.value || "referral";
    const variant = root.querySelector("#outreach-variant")?.value || "A";
    const jobId = overrides.jobId !== undefined ? overrides.jobId : root.querySelector("#outreach-job")?.value || "";
    const contactId = root.querySelector("#outreach-contact")?.value || "";
    const contact = contacts.find((item) => item.id === contactId);
    const typedName = root.querySelector("#outreach-contact-name")?.value.trim() || "";
    const target = targets.find((item) => item.jobId === jobId);
    const button = root.querySelector("#outreach-make-draft");
    if (button) button.disabled = true;
    try {
      const draft = await apiJson("/api/outreach/drafts", {
        method: "POST",
        body: JSON.stringify({
          kind,
          variant,
          jobId: jobId || undefined,
          contact: {
            name: typedName || contact?.name || "",
            company: target?.company || contact?.company || "",
          },
        }),
      });
      lastDraft = draft;
      draftContext = { jobId: jobId || null, contactId: contactId || null };
      renderDraft(root, ctx);
      root.querySelector("#outreach-draft-box")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } catch (error) {
      toast(error.message, { error: true });
    } finally {
      if (button) button.disabled = false;
    }
  };

  root.querySelector("#outreach-make-draft")?.addEventListener("click", () => makeDraft());
  root.querySelectorAll("[data-outreach-draft]").forEach((button) =>
    button.addEventListener("click", () => {
      const kind = button.dataset.outreachDraft;
      const jobId = button.dataset.job || "";
      const kindSelect = root.querySelector("#outreach-kind");
      const jobSelect = root.querySelector("#outreach-job");
      if (kindSelect) kindSelect.value = kind;
      if (jobSelect) jobSelect.value = jobId;
      makeDraft({ kind, jobId });
    }),
  );

  root.querySelector("#outreach-build-target")?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    const company = root.querySelector("#outreach-target-company")?.value.trim() || "";
    const role = root.querySelector("#outreach-target-role")?.value.trim() || "";
    const result = root.querySelector("#outreach-target-result");
    if (!company) {
      toast("Type a company name first.", { error: true });
      return;
    }
    button.disabled = true;
    try {
      const links = await apiJson("/api/outreach/targets", {
        method: "POST",
        body: JSON.stringify({ company, title: role }),
      });
      result.innerHTML = `<ul class="checklist-bullets small">${(Array.isArray(links) ? links : []).map((link) => `<li><a href="${escapeHtml(link.url || "#")}" target="_blank" rel="noopener noreferrer">${escapeHtml(link.label || "Search")}</a></li>`).join("")}</ul>`;
    } catch (error) {
      toast(error.message, { error: true });
    } finally {
      button.disabled = false;
    }
  });

  root.querySelectorAll("[data-log-followup]").forEach((button) =>
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        await apiJson("/api/outreach/events", {
          method: "POST",
          body: JSON.stringify({
            type: "sent",
            kind: "follow_up",
            template: "follow_up",
            channel: button.closest(".row-between")?.querySelector(".badge")?.textContent || "linkedin",
            contactId: button.dataset.logFollowup || null,
          }),
        });
        toast("Follow-up logged");
        ctx.rerender();
      } catch (error) {
        toast(error.message, { error: true });
        button.disabled = false;
      }
    }),
  );

  root.querySelectorAll("[data-contact-status]").forEach((select) =>
    select.addEventListener("change", async () => {
      select.disabled = true;
      try {
        await apiJson("/api/outreach/contacts", {
          method: "POST",
          body: JSON.stringify({
            id: select.dataset.contactStatus,
            patch: { status: select.value },
          }),
        });
        toast("Contact updated");
        ctx.rerender();
      } catch (error) {
        toast(error.message, { error: true });
        select.disabled = false;
      }
    }),
  );

  root.querySelector("#outreach-add-contact")?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    const name = root.querySelector("#outreach-contact-new-name")?.value.trim() || "";
    if (!name) {
      toast("Type a contact name first.", { error: true });
      return;
    }
    button.disabled = true;
    try {
      await apiJson("/api/outreach/contacts", {
        method: "POST",
        body: JSON.stringify({
          name,
          company: root.querySelector("#outreach-contact-new-company")?.value.trim() || "",
          role: root.querySelector("#outreach-contact-new-role")?.value.trim() || "",
          link: root.querySelector("#outreach-contact-new-link")?.value.trim() || "",
          channel: root.querySelector("#outreach-contact-new-channel")?.value || "linkedin",
          howConnected: root.querySelector("#outreach-contact-new-connection")?.value || "other",
          category: root.querySelector("#outreach-contact-new-connection")?.value || "other",
        }),
      });
      toast("Contact added");
      ctx.rerender();
    } catch (error) {
      toast(error.message, { error: true });
      button.disabled = false;
    }
  });
}
