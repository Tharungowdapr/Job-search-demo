// Prepare: role skills, gaps, weekly study plan and upcoming interviews.
import { apiJson, escapeHtml } from "../api.js";
import { toast } from "../toast.js";
import { formatDate } from "../components/format.js";

let currentRole = "";
let currentDays = 90;

export async function renderPrepare(root) {
  root.innerHTML = `<div class="stack"><div class="skeleton" style="height:120px"></div></div>`;
  try {
    const [rolesData, interviewsData, practiceData, offersData] = await Promise.all([
      apiJson("/api/prepare/roles"),
      apiJson("/api/prepare/interviews"),
      apiJson("/api/practice/questions").catch(() => ({})),
      apiJson("/api/offers").catch(() => ({ offers: [], reminders: [] })),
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
    const practice = practiceData || {};
    const practiceSummary = practice.summary || {};
    const practiceRounds = practice.rounds || ["recruiter", "coding", "system_ml", "hr"];
    const practiceDifficulties = practice.difficulties || ["easy", "medium", "hard"];
    const rubric = practice.rubric || [];
    const roundNames = { recruiter: "Recruiter", coding: "Coding", system_ml: "System / ML design", hr: "HR" };
    const offerList = offersData.offers || [];
    const offerReminders = offersData.reminders || [];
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

        <section class="card" id="prepare-practice">
          <div class="card-head">
            <div>
              <h2>Practice copilot</h2>
              <p class="muted small">Say your answer out loud, type what you said, and get rubric feedback. Practice hints only.</p>
            </div>
            <span class="badge">${Number(practiceSummary.answers) || 0} answers · avg ${Number(practiceSummary.averageScore) || 0}</span>
          </div>
          ${(practiceSummary.weakTopics || []).length ? `<p class="small muted">Topics to practise more: ${escapeHtml(practiceSummary.weakTopics.join(", "))}</p>` : ""}
          <div class="form-grid">
            <label class="field"><span>Role</span><input type="text" id="practice-role" maxlength="120" value="${escapeHtml(currentRole)}" placeholder="Backend Engineer" /></label>
            <label class="field"><span>Round</span><select id="practice-round">${practiceRounds.map((round) => `<option value="${escapeHtml(round)}">${escapeHtml(roundNames[round] || round)}</option>`).join("")}</select></label>
            <label class="field"><span>Difficulty</span><select id="practice-difficulty">${practiceDifficulties.map((level) => `<option value="${escapeHtml(level)}" ${level === "medium" ? "selected" : ""}>${escapeHtml(level)}</option>`).join("")}</select></label>
          </div>
          <div class="btn-row"><button type="button" class="btn btn-primary btn-sm" id="practice-start">Start practice</button></div>
          <div id="practice-session" style="margin-top:10px"></div>
          <div class="small muted" id="practice-status" role="status"></div>
        </section>

        <section class="card" id="prepare-offers">
          <div class="card-head">
            <div>
              <h2>Offer compare</h2>
              <p class="muted small">Paste an offer email to read pay, dates and benefits. Compare offers and draft a negotiation note. Check every number against your offer letter. This is not legal advice.</p>
            </div>
          </div>
          <div id="offer-reminders"></div>
          <div id="offer-list" style="margin-bottom:10px"></div>
          <div class="btn-row" style="margin-bottom:10px">
            <button type="button" class="btn btn-secondary btn-sm" id="offer-compare">Compare offers</button>
          </div>
          <div id="offer-compare-result"></div>
          <div id="offer-negotiation"></div>
          <details class="collapsible" style="margin-top:10px">
            <summary>Add an offer email</summary>
            <div class="collapsible-body stack-sm">
              <label class="field"><span>Company (optional)</span><input type="text" id="offer-company" maxlength="120" placeholder="Acme" /></label>
              <label class="field"><span>Offer email text</span><textarea id="offer-text" rows="5" maxlength="20000" placeholder="Paste the offer email here"></textarea></label>
              <div><button type="button" class="btn btn-primary btn-sm" id="offer-parse">Read offer</button></div>
              <div class="small muted" id="offer-status" role="status"></div>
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
    // Practice copilot
    const startPractice = async (questionOverride = null) => {
      const button = root.querySelector("#practice-start");
      const status = root.querySelector("#practice-status");
      if (button) button.disabled = true;
      if (status) status.textContent = "Starting...";
      try {
        const body = {
          role: root.querySelector("#practice-role")?.value.trim() || "Software Engineer",
          round: root.querySelector("#practice-round")?.value || "coding",
          difficulty: root.querySelector("#practice-difficulty")?.value || "medium",
        };
        if (questionOverride) body.question = questionOverride;
        const started = await apiJson("/api/practice/start", { method: "POST", body: JSON.stringify(body) });
        if (status) status.textContent = "";
        renderPracticeSession(root, started, started.rubric || rubric);
      } catch (error) {
        if (status) status.textContent = error.message;
        toast(error.message, { error: true });
      } finally {
        if (button) button.disabled = false;
      }
    };
    root.querySelector("#practice-start")?.addEventListener("click", () => startPractice());

    // Offer compare
    renderOfferList(root, offerList, offerReminders);
    root.querySelector("#offer-parse")?.addEventListener("click", async (event) => {
      const button = event.currentTarget;
      const status = root.querySelector("#offer-status");
      const bodyText = root.querySelector("#offer-text")?.value.trim() || "";
      if (bodyText.length < 10) {
        toast("Paste the offer email text first.", { error: true });
        return;
      }
      button.disabled = true;
      try {
        const result = await apiJson("/api/offers/parse", {
          method: "POST",
          body: JSON.stringify({
            company: root.querySelector("#offer-company")?.value.trim() || "",
            body: bodyText,
          }),
        });
        renderOfferList(root, result.offers || [], result.reminders || []);
        if (root.querySelector("#offer-text")) root.querySelector("#offer-text").value = "";
        if (status) status.textContent = `Saved${result.offer?.company ? ` for ${result.offer.company}` : ""}. Check the pay and dates.`;
        toast("Offer saved");
      } catch (error) {
        if (status) status.textContent = error.message;
        toast(error.message, { error: true });
      } finally {
        button.disabled = false;
      }
    });
    root.querySelector("#offer-compare")?.addEventListener("click", async (event) => {
      const button = event.currentTarget;
      const box = root.querySelector("#offer-compare-result");
      button.disabled = true;
      try {
        const result = await apiJson("/api/offers/compare", { method: "POST", body: "{}" });
        const ranked = result.ranked || [];
        box.innerHTML = `<div class="card card-tight stack-sm"><strong class="small">Comparison</strong>${ranked.map((row, index) => `<div class="row-between"><span>${index + 1}. ${escapeHtml(row.company || "Offer")}</span><span class="small">${escapeHtml(fmtPay(row.annualInr))} · score ${Number(row.weightedScore) || 0}/100</span></div>`).join("")}${result.winner ? `<div class="small muted">Top score: ${escapeHtml(result.winner.company || "Offer")}. ${escapeHtml(result.note || "")}</div>` : ""}</div>`;
      } catch (error) {
        box.innerHTML = `<p class="small muted">${escapeHtml(error.message)}</p>`;
        toast(error.message, { error: true });
      } finally {
        button.disabled = false;
      }
    });
    root.querySelector("#prepare-offers")?.addEventListener("click", async (event) => {
      const removeButton = event.target.closest?.("[data-offer-remove]");
      if (removeButton) {
        removeButton.disabled = true;
        try {
          const result = await apiJson("/api/offers/remove", { method: "POST", body: JSON.stringify({ id: removeButton.dataset.offerRemove }) });
          renderOfferList(root, result.offers || [], []);
          const box = root.querySelector("#offer-compare-result");
          if (box) box.innerHTML = "";;
          const note = root.querySelector("#offer-negotiation");
          if (note) note.innerHTML = "";
          toast("Offer removed");
        } catch (error) {
          toast(error.message, { error: true });
          removeButton.disabled = false;
        }
        return;
      }
      const negotiateButton = event.target.closest?.("[data-offer-negotiate]");
      if (negotiateButton) {
        const box = root.querySelector("#offer-negotiation");
        negotiateButton.disabled = true;
        try {
          const draft = await apiJson("/api/offers/negotiation", { method: "POST", body: JSON.stringify({ offerId: negotiateButton.dataset.offerNegotiate }) });
          box.innerHTML = `<div class="card card-tight stack-sm" style="margin-top:10px"><strong class="small">Negotiation note draft</strong><label class="field"><span>Subject</span><input type="text" readonly value="${escapeHtml(draft.subject || "")}" /></label><label class="field"><span>Message</span><textarea rows="6" readonly>${escapeHtml(draft.body || "")}</textarea></label>${(draft.issues || []).length ? `<ul class="checklist-bullets small">${draft.issues.map((issue) => `<li>${escapeHtml(issue)}</li>`).join("")}</ul>` : `<div class="small muted">Uses only your saved offers and profile. Northstar does not send it.</div>`}</div>`;
        } catch (error) {
          toast(error.message, { error: true });
        } finally {
          negotiateButton.disabled = false;
        }
      }
    });
  } catch (error) {
    root.innerHTML = `<div class="card"><p>Could not load the Prepare page: ${escapeHtml(error.message)}</p></div>`;
  }
}

function fmtPay(value) {
  const amount = Number(value) || 0;
  return amount > 0 ? `₹${(amount / 100000).toFixed(1)} LPA` : "Pay not found";
}

function renderOfferList(root, offers, reminders) {
  const listBox = root.querySelector("#offer-list");
  const reminderBox = root.querySelector("#offer-reminders");
  if (reminderBox) {
    reminderBox.innerHTML = (reminders || []).length
      ? `<div class="card card-tight" style="border-color: var(--amber, #d97706); margin-bottom: 10px"><strong class="small">Offer deadlines</strong><ul class="checklist-bullets small">${reminders.map((item) => `<li>${escapeHtml(item.message)} (${escapeHtml(formatDate(item.deadline))})</li>`).join("")}</ul></div>`
      : "";
  }
  if (!listBox) return;
  listBox.innerHTML = (offers || []).length
    ? `<div class="list">${offers.map((offer) => `<div class="row-between" style="padding: 8px 0; border-bottom: 1px solid var(--line)">
        <div class="grow">
          <strong>${escapeHtml(offer.company || "Offer")}</strong>${offer.role ? ` — ${escapeHtml(offer.role)}` : ""}
          <div class="small muted">${escapeHtml(fmtPay(offer.ctcAnnualInr))}${offer.joiningDate ? ` · joins ${escapeHtml(formatDate(offer.joiningDate))}` : ""}${offer.deadline ? ` · reply by ${escapeHtml(formatDate(offer.deadline))}` : ""}${(offer.benefits || []).length ? ` · ${escapeHtml((offer.benefits || []).join(", "))}` : ""}</div>
        </div>
        <div class="row">
          <button type="button" class="btn btn-secondary btn-sm" data-offer-negotiate="${escapeHtml(offer.id)}">Negotiation note</button>
          <button type="button" class="btn btn-danger btn-sm" data-offer-remove="${escapeHtml(offer.id)}">Remove</button>
        </div>
      </div>`).join("")}</div>`
    : `<p class="small muted">No offers saved yet.</p>`;
}

function renderPracticeSession(root, started, rubric) {
  const box = root.querySelector("#practice-session");
  if (!box) return;
  const session = started.session || {};
  box.innerHTML = `<div class="card card-tight stack-sm">
    <div class="row-between">
      <strong>${escapeHtml(session.role || "Practice")} · ${escapeHtml(session.round || "coding")} · ${escapeHtml(session.difficulty || "medium")}</strong>
      <span class="badge">Practice</span>
    </div>
    <div class="small"><strong>Question:</strong> <span id="practice-question">${escapeHtml(started.question || "")}</span></div>
    <label class="field"><span>Your answer (type what you would say)</span><textarea id="practice-answer" rows="5" maxlength="4000" placeholder="Type your answer here..."></textarea></label>
    <div class="btn-row"><button type="button" class="btn btn-primary btn-sm" id="practice-submit">Score answer</button></div>
    <div id="practice-feedback"></div>
  </div>`;
  box.querySelector("#practice-submit")?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    const answer = box.querySelector("#practice-answer")?.value.trim() || "";
    const feedback = box.querySelector("#practice-feedback");
    if (answer.length < 5) {
      toast("Type your answer first.", { error: true });
      return;
    }
    button.disabled = true;
    try {
      const result = await apiJson("/api/practice/answer", {
        method: "POST",
        body: JSON.stringify({ sessionId: started.sessionId || session.id, answer }),
      });
      const record = result.record || {};
      feedback.innerHTML = `<div class="card card-tight stack-sm">
        <div class="row-between"><strong>Score ${Number(record.total) || 0}/100</strong><span class="badge">${(record.weakTopics || []).length ? `Practise: ${escapeHtml((record.weakTopics || []).join(", "))}` : "Good coverage"}</span></div>
        <div class="row">${(rubric || []).map((item) => `<span class="badge">${escapeHtml(item.label)}: ${Number(record.scores?.[item.key]) || 0}/5</span>`).join("")}</div>
        ${(record.feedback || []).length ? `<ul class="checklist-bullets small">${record.feedback.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>` : `<div class="small muted">Clear answer. Keep practising.</div>`}
        ${result.nextQuestion ? `<div><button type="button" class="btn btn-secondary btn-sm" id="practice-next-question">Try next question</button></div>` : ""}
      </div>`;
      const status = root.querySelector("#practice-status");
      if (status && result.summary) status.textContent = `Practice answers so far: ${Number(result.summary.answers) || 0} · average score ${Number(result.summary.averageScore) || 0}`;
      feedback.querySelector("#practice-next-question")?.addEventListener("click", async () => {
        const role = root.querySelector("#practice-role")?.value.trim() || "Software Engineer";
        const round = root.querySelector("#practice-round")?.value || session.round || "coding";
        const difficulty = root.querySelector("#practice-difficulty")?.value || session.difficulty || "medium";
        try {
          const next = await apiJson("/api/practice/start", { method: "POST", body: JSON.stringify({ role, round, difficulty, question: result.nextQuestion }) });
          renderPracticeSession(root, next, next.rubric || rubric);
        } catch (error) {
          toast(error.message, { error: true });
        }
      });
    } catch (error) {
      toast(error.message, { error: true });
    } finally {
      button.disabled = false;
    }
  });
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
