// Prepare: role skills, gaps, weekly study plan and upcoming interviews.
import { apiJson, escapeHtml } from "../api.js";
import { toast } from "../toast.js";
import { formatDate } from "../components/format.js";

let currentRole = "";
let currentDays = 90;

export async function renderPrepare(root) {
  root.innerHTML = `<div class="stack"><div class="skeleton" style="height:120px"></div></div>`;
  try {
    const [rolesData, interviewsData] = await Promise.all([
      apiJson("/api/prepare/roles"),
      apiJson("/api/prepare/interviews"),
    ]);
    const roles = rolesData.roles || [];
    if (!currentRole || !roles.includes(currentRole)) currentRole = roles[0] || "ml-engineer";
    const [skills, plan] = await Promise.all([
      apiJson(`/api/prepare/role-skills?role=${encodeURIComponent(currentRole)}&days=${currentDays}`),
      apiJson(`/api/prepare/plan?role=${encodeURIComponent(currentRole)}`),
    ]);
    const gaps = skills.rows?.filter((r) => r.level !== "Proven") || [];
    const byCategory = {};
    for (const row of skills.rows || []) {
      byCategory[row.category] ||= [];
      byCategory[row.category].push(row);
    }
    const interviews = interviewsData.interviews || [];
    const preparedMap = plan.progress?.prepared || {};
    const doneTopics = new Set(plan.progress?.doneTopics || []);
    root.innerHTML = `
      <div class="stack">
        <section class="card">
          <div class="card-head">
            <div>
              <h2>Pick a role</h2>
              <p class="muted small">Skills come from your saved job descriptions. Baseline skills are common requirements for the role.</p>
            </div>
            <div class="btn-row">
              <button type="button" class="btn btn-secondary btn-sm" data-prepare-days="30" aria-pressed="${currentDays === 30}">30 days</button>
              <button type="button" class="btn btn-secondary btn-sm" data-prepare-days="90" aria-pressed="${currentDays === 90}">90 days</button>
            </div>
          </div>
          <div class="row">
            ${roles.map((role) => `<button type="button" class="btn ${role === currentRole ? "btn-primary" : "btn-secondary"} btn-sm" data-prepare-role="${escapeHtml(role)}">${escapeHtml(role)}</button>`).join("")}
          </div>
        </section>

        <section class="card">
          <div class="card-head">
            <div>
              <h2>Skills for ${escapeHtml(currentRole)}</h2>
              <p class="muted small">Based on ${skills.total || 0} job description${skills.total === 1 ? "" : "s"} from your searches. Coverage: <strong>${skills.coverage}%</strong> (Proven ${skills.levels?.Proven || 0} · Listed ${skills.levels?.Listed || 0} · Missing ${skills.levels?.Missing || 0}).</p>
            </div>
          </div>
          ${skills.rows?.length ? Object.entries(byCategory).map(([category, rows]) => `
            <details class="collapsible" open>
              <summary>${escapeHtml(category)} <span class="meta">${rows.filter((r) => r.level === "Proven").length}/${rows.length} proven</span></summary>
              <div class="collapsible-body">
                <div class="table-wrap"><table class="table">
                  <thead><tr><th>Skill</th><th>Asked in</th><th>Level</th><th>Evidence</th></tr></thead>
                  <tbody>
                    ${rows.map((row) => `<tr>
                      <td>${escapeHtml(row.name)} ${row.source === "your jobs" ? '<span class="badge badge-green">from your jobs</span>' : '<span class="badge">baseline</span>'}</td>
                      <td>${row.count ? `${row.count} of ${row.total}` : "—"}</td>
                      <td><span class="badge ${row.level === "Proven" ? "badge-green" : row.level === "Listed" ? "badge" : "badge-amber"}">${escapeHtml(row.level)}</span></td>
                      <td class="small muted">${escapeHtml(row.evidence || "—")}</td>
                    </tr>`).join("")}
                  </tbody>
                </table></div>
              </div>
            </details>`).join("") : '<p class="muted small">No skills found yet. Run a job search first so job descriptions are saved.</p>'}
        </section>

        <section class="card">
          <div class="card-head">
            <div>
              <h2>What to study</h2>
              <p class="muted small">Prioritized gaps (demand × gap). Tick a topic when you finish it.</p>
            </div>
          </div>
          ${gaps.length ? `<div class="list" id="prepare-gaps">${gaps.slice(0, 12).map((gap) => `
            <div class="row-between" data-gap-row>
              <label class="check"><input type="checkbox" data-gap-tick="${escapeHtml(gap.name)}" ${doneTopics.has(gap.name) ? "checked" : ""} /> <strong>${escapeHtml(gap.name)}</strong></label>
              <span class="small muted">${escapeHtml(gap.why)} · ${gap.level} · priority ${gap.priority}${gap.resource?.url ? ` · <a href="${escapeHtml(gap.resource.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(gap.resource.label || "Study resource")}</a>` : ""}</span>
            </div>`).join("")}</div>` : '<p class="muted small">No gaps found. You have evidence for all skills in this role.</p>'}
        </section>

        <section class="card">
          <div class="card-head">
            <div>
              <h2>This week's study plan</h2>
              <p class="muted small">${plan.minutesPerDay} minutes per day. Change it in the box.</p>
            </div>
            <div class="row">
              <label class="field" style="margin:0"><span class="small muted">Minutes per day</span><input type="number" id="prepare-minutes" min="15" max="480" value="${plan.minutesPerDay}" style="width:100px" /></label>
              <button type="button" class="btn btn-secondary btn-sm" id="prepare-save-minutes">Save</button>
            </div>
          </div>
          ${plan.plan?.length ? `<div class="list">${plan.plan.map((day) => `
            <div class="row-between">
              <strong>${escapeHtml(formatDate(day.date))}</strong>
              <span class="small">${day.minutes} min · ${day.topics.map((t) => escapeHtml(t.name)).join(", ")}</span>
            </div>`).join("")}</div>` : '<p class="muted small">No gaps to plan yet.</p>'}
        </section>

        <section class="card">
          <div class="card-head">
            <div>
              <h2>Upcoming interviews and tests</h2>
              <p class="muted small">From your calendar, your applications, and manual entries.</p>
            </div>
          </div>
          ${interviews.length ? `<div class="list">${interviews.map((item) => `
            <div class="row-between">
              <div>
                <strong>${escapeHtml(item.title || item.role || item.company || "Interview")}</strong>
                <div class="small muted">${escapeHtml(item.company || "")} · ${escapeHtml(item.round || "")} · ${escapeHtml(formatDate(item.at, { time: true }))}</div>
              </div>
              <div class="row">
                ${preparedMap[item.id] ? '<span class="badge badge-green">Prepared</span>' : ""}
                <span class="badge">${escapeHtml(item.source || "manual")}</span>
                <button type="button" class="btn btn-secondary btn-sm" data-prep-interview="${escapeHtml(String(item.id))}">Prep pack</button>
              </div>
            </div>`).join("")}</div>` : `<p class="muted small">No upcoming interviews. Connect Calendar in Settings, or add one below.</p>`}
          <div id="prepare-interview-panel" style="margin-top:10px"></div>
          <details class="collapsible" style="margin-top:10px">
            <summary>Add interview or test</summary>
            <div class="collapsible-body">
              <div class="form-grid">
                <label class="field"><span>Company</span><input id="int-company" type="text" maxlength="160" /></label>
                <label class="field"><span>Role</span><input id="int-role" type="text" maxlength="160" /></label>
                <label class="field"><span>Round</span><select id="int-round"><option>Interview</option><option>Technical</option><option>Assessment</option><option>HR</option><option>Deadline</option></select></label>
                <label class="field"><span>Date and time</span><input id="int-at" type="datetime-local" /></label>
              </div>
              <button type="button" class="btn btn-primary btn-sm" id="int-add">Add</button>
            </div>
          </details>
        </section>
      </div>
    `;
    root.querySelectorAll("[data-prepare-role]").forEach((btn) =>
      btn.addEventListener("click", () => {
        currentRole = btn.dataset.prepareRole;
        renderPrepare(root);
      }),
    );
    root.querySelectorAll("[data-prepare-days]").forEach((btn) =>
      btn.addEventListener("click", () => {
        currentDays = Number(btn.dataset.prepareDays);
        renderPrepare(root);
      }),
    );
    root.querySelectorAll("[data-gap-tick]").forEach((box) =>
      box.addEventListener("change", async () => {
        const checked = [...root.querySelectorAll("[data-gap-tick]:checked")].map((n) => n.dataset.gapTick);
        try {
          await apiJson("/api/prepare/progress", { method: "POST", body: JSON.stringify({ doneTopics: checked }) });
          toast("Progress saved");
        } catch (error) {
          toast(error.message, { error: true });
        }
      }),
    );
    root.querySelector("#prepare-save-minutes")?.addEventListener("click", async () => {
      const minutes = Number(root.querySelector("#prepare-minutes").value);
      try {
        await apiJson("/api/prepare/progress", { method: "POST", body: JSON.stringify({ minutesPerDay: minutes }) });
        toast("Saved");
        renderPrepare(root);
      } catch (error) {
        toast(error.message, { error: true });
      }
    });
    root.querySelector("#int-add")?.addEventListener("click", async () => {
      const body = {
        company: root.querySelector("#int-company").value,
        role: root.querySelector("#int-role").value,
        round: root.querySelector("#int-round").value,
        at: root.querySelector("#int-at").value,
      };
      try {
        await apiJson("/api/prepare/interviews", { method: "POST", body: JSON.stringify(body) });
        toast("Interview added");
        renderPrepare(root);
      } catch (error) {
        toast(error.message, { error: true });
      }
    });
    root.querySelectorAll("[data-prep-interview]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const panel = root.querySelector("#prepare-interview-panel");
        if (!panel) return;
        btn.disabled = true;
        panel.innerHTML = `<div class="card card-tight"><p class="small muted">Building the prep pack...</p></div>`;
        try {
          const data = await apiJson(`/api/prepare/interview/${encodeURIComponent(btn.dataset.prepInterview)}/prep`);
          renderPrepPanel(panel, data, root);
        } catch (error) {
          panel.innerHTML = `<div class="card card-tight"><p class="small muted">${escapeHtml(error.message)}</p></div>`;
        } finally {
          btn.disabled = false;
        }
      }),
    );
  } catch (error) {
    root.innerHTML = `<div class="card"><p>Could not load the Prepare page: ${escapeHtml(error.message)}</p></div>`;
  }
}

function renderPrepPanel(panel, data, root) {
  const { interview, pack, plan, coverage } = data;
  const rounds = pack.rounds || {};
  const roundLabels = { recruiter: "Recruiter", coding: "Coding", system_ml: "System / ML design", hr: "HR" };
  panel.innerHTML = `<div class="card card-tight stack-sm">
    <div class="card-head">
      <div>
        <h3 style="margin:0">Prep pack: ${escapeHtml(pack.company)} — ${escapeHtml(pack.role)}</h3>
        <p class="small muted" style="margin:0">${escapeHtml(interview.round || "Interview")} · ${escapeHtml(formatDate(interview.at, { time: true }))}${data.preparedAt ? " · marked prepared" : ""}</p>
      </div>
    </div>
    <div><strong class="small">Topics</strong><div class="row">${(pack.topics || []).map((topic) => `<span class="badge">${escapeHtml(topic)}</span>`).join("")}</div></div>
    ${Object.keys(roundLabels).map((round) => (rounds[round] || []).length ? `<details class="collapsible"><summary>${roundLabels[round]} questions</summary><div class="collapsible-body"><ul class="checklist-bullets">${rounds[round].map((q) => `<li>${escapeHtml(q)}</li>`).join("")}</ul></div></details>` : "").join("")}
    <div><strong class="small">STAR stories from your projects</strong>${(pack.starStories || []).length ? `<ul class="checklist-bullets">${pack.starStories.slice(0, 5).map((story) => `<li><strong>${escapeHtml(story.title)}</strong><div class="small muted">S: ${escapeHtml(story.situation)} T: ${escapeHtml(story.task)} A: ${escapeHtml(story.action)} R: ${escapeHtml(story.result)}</div></li>`).join("")}</ul>` : `<p class="small muted">Add projects to your profile to build STAR stories.</p>`}</div>
    <div><strong class="small">Checklist</strong><ul class="checklist-bullets"><li>Review ${escapeHtml((pack.topics || []).join(", "))}</li><li>Practice the round questions aloud.</li>${(pack.questionsToAsk || []).length ? `<li>Ask them: ${escapeHtml(pack.questionsToAsk.slice(0, 2).join(" | "))}</li>` : ""}</ul></div>
    <div><strong class="small">Study plan</strong><p class="small muted" style="margin:4px 0">${plan.blocks.length} blocks · coverage ${coverage.percent}% · ${coverage.doneMinutes}/${coverage.totalMinutes} min done</p>
      <ul class="checklist-bullets small">${plan.blocks.slice(0, 7).map((block) => `<li>${escapeHtml(formatDate(block.startAt))} · ${block.durationMinutes} min · ${escapeHtml((block.topics || []).join(", "))}</li>`).join("")}</ul>
    </div>
    <div class="btn-row">
      <button type="button" class="btn btn-primary btn-sm" id="prep-mark-done">Mark prepared</button>
      <button type="button" class="btn btn-secondary btn-sm" id="prep-add-calendar">Add study blocks to calendar</button>
      <a class="btn btn-secondary btn-sm" href="/api/prepare/interview/${encodeURIComponent(interview.id)}/prep/download?format=html" download>Download HTML</a>
      <a class="btn btn-secondary btn-sm" href="/api/prepare/interview/${encodeURIComponent(interview.id)}/prep/download?format=md" download>Markdown</a>
      <a class="btn btn-secondary btn-sm" href="/api/prepare/interview/${encodeURIComponent(interview.id)}/prep/download?format=docx" download>Word</a>
    </div>
    <div class="small muted" id="prep-status" role="status"></div>
  </div>`;
  panel.querySelector("#prep-mark-done")?.addEventListener("click", async () => {
    const status = panel.querySelector("#prep-status");
    if (status) status.textContent = "Saving...";
    try {
      await apiJson("/api/prepare/progress", { method: "POST", body: JSON.stringify({ preparedInterviewId: interview.id }) });
      toast("Marked prepared");
      renderPrepare(root);
    } catch (error) {
      if (status) status.textContent = error.message;
      toast(error.message, { error: true });
    }
  });
  panel.querySelector("#prep-add-calendar")?.addEventListener("click", async () => {
    const status = panel.querySelector("#prep-status");
    if (status) status.textContent = "Adding...";
    try {
      const result = await apiJson(`/api/prepare/interview/${encodeURIComponent(interview.id)}/calendar`, { method: "POST", body: "{}" });
      toast(result.added ? `${result.added} study block${result.added === 1 ? "" : "s"} added to your calendar` : "Study blocks are already in your calendar");
      if (status) status.textContent = result.added ? "Added to calendar" : "Already in calendar";
    } catch (error) {
      if (status) status.textContent = error.message;
      toast(error.message, { error: true });
    }
  });
}
