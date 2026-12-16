// Today: one calm home screen with approvals, help questions, coming up and this week.
import { apiJson, escapeHtml } from "../api.js";
import {
  approvalJobs,
  badgeList,
  decideJobs,
  jobId,
  matchReasons,
  matchScore,
  refreshStatus,
  runSearchScan,
  setPaused,
  store,
} from "../store.js";
import { toast } from "../toast.js";
import { formatDate, scoreRing, statusLine } from "../components/format.js";
import { openJobDrawer } from "../components/job-drawer.js";
import { openResumePicker } from "../components/resume-review.js";

function weekStats(data) {
  const weekAgo = Date.now() - 7 * 86_400_000;
  const withinWeek = (value) => {
    const time = new Date(value || 0).getTime();
    return Number.isFinite(time) && time >= weekAgo;
  };
  const apps = data.applications || [];
  const applied = apps.filter((app) =>
    withinWeek(app.appliedAt || app.submittedAt || app.createdAt),
  ).length;
  const replies = apps.filter(
    (app) =>
      withinWeek(app.updatedAt || app.createdAt) &&
      [
        "replied",
        "received",
        "acknowledged",
        "assessment",
        "interview",
        "offer",
      ].includes(String(app.stage || app.state || "").toLowerCase()),
  ).length;
  const interviews = apps.filter(
    (app) =>
      withinWeek(app.updatedAt || app.createdAt) &&
      String(app.stage || app.state || "").toLowerCase() === "interview",
  ).length;
  let tip = "Approve one strong match to start your week.";
  if (applied > 0 && replies === 0)
    tip =
      "Replies often take a few days. Keep approving roles that fit your skills.";
  if (replies > 0)
    tip = "You got a reply this week. Answer within one working day.";
  if (interviews > 0)
    tip = "Interview coming up? Open your prep notes the day before.";
  return { applied, replies, interviews, tip };
}

function upcomingEvents(data) {
  const now = Date.now() - 86_400_000;
  const events = (data.calendarEvents || [])
    .map((event) => ({
      title:
        event.title ||
        event.summary ||
        event.subject ||
        (event.type === "interview" ? "Interview" : "Upcoming event"),
      start:
        event.start?.dateTime ||
        event.start?.date ||
        event.start ||
        event.startTime ||
        event.date ||
        event.dueAt ||
        "",
      location: event.location || "",
      htmlLink: event.htmlLink || "",
    }))
    .filter((event) => {
      const time = new Date(event.start).getTime();
      return Number.isFinite(time) && time >= now;
    })
    .sort((a, b) => new Date(a.start) - new Date(b.start));
  return events.slice(0, 5);
}

function firstRunSteps(data, approvals) {
  const profile = data.structuredProfile || {};
  const resumeDone =
    (store.resumes || []).length > 0 ||
    (profile.skills || []).length > 0 ||
    Boolean((data.profile || {}).fullName || (data.profile || {}).fullname);
  const prefsDone = (profile.preferences?.roleFamilies || []).length > 0;
  const searched =
    (data.scanRuns || []).length > 0 ||
    Boolean(data.lastScheduledRunAt) ||
    approvals.length > 0 ||
    (data.jobs || []).length > 0;
  return [
    { id: "resume", label: "Upload your resume", done: resumeDone },
    {
      id: "preferences",
      label: "Choose the roles and places you want",
      done: prefsDone,
    },
    { id: "search", label: "Run your first search", done: searched },
  ];
}

export function renderToday(root, ctx) {
  const data = store.data;
  const status = store.status || {};
  const help = store.help || [];
  const approvals = approvalJobs();
  const firstName =
    (
      data.structuredProfile.identity.fullName ||
      data.profile.fullname ||
      "there"
    )
      .trim()
      .split(/\s+/)[0] || "there";
  const steps = firstRunSteps(data, approvals);
  const checklistDone = steps.every((step) => step.done);
  const events = upcomingEvents(data);
  const week = weekStats(data);

  root.innerHTML = `
    <div class="stack">
      <section class="hero">
        <div>
          <div class="eyebrow">Your job search today</div>
          <h1>Hello, ${escapeHtml(firstName)}</h1>
          <p id="today-status-line">${escapeHtml(statusLine(store.status, help.length))}</p>
        </div>
        <div class="btn-row">
          ${
            status.paused
              ? `<button type="button" class="btn btn-primary" id="today-resume">Resume</button>`
              : `<button type="button" class="btn btn-primary" id="today-search">Search now</button>
                 <button type="button" class="btn btn-secondary" id="today-pause">Pause</button>`
          }
        </div>
      </section>

      ${
        checklistDone
          ? ""
          : `<section class="card" id="first-run-card">
              <div class="card-head">
                <div>
                  <h2>Get set up in 3 steps</h2>
                  <p class="muted small">You can change anything later in Settings.</p>
                </div>
              </div>
              <ul class="steps">
                ${steps
                  .map(
                    (step, index) => `
                  <li>
                    <span class="step-dot${step.done ? " done" : ""}">${step.done ? "✓" : index + 1}</span>
                    <span class="grow">${escapeHtml(step.label)}</span>
                    ${
                      step.done
                        ? `<span class="badge badge-green">Done</span>`
                        : step.id === "resume"
                          ? `<button type="button" class="btn btn-secondary btn-sm" data-today-go="profile">Upload resume</button>`
                          : step.id === "preferences"
                            ? `<button type="button" class="btn btn-secondary btn-sm" data-today-settings="preferences">Choose roles</button>`
                            : `<button type="button" class="btn btn-secondary btn-sm" id="first-run-search">Run search</button>`
                    }
                  </li>`,
                  )
                  .join("")}
              </ul>
            </section>`
      }

      <section class="card" id="approvals-card">
        <div class="card-head">
          <div>
            <h2>Jobs waiting for your approval (${approvals.length})</h2>
            <p class="muted small">Approve the roles you want. Skip the rest. Nothing is sent without your OK.</p>
          </div>
          ${
            approvals.length
              ? `<button type="button" class="btn btn-ghost btn-sm" data-today-go="jobs">See all</button>`
              : ""
          }
        </div>
        ${
          approvals.length
            ? `<div class="list" id="approval-list">
                ${approvals
                  .slice(0, 5)
                  .map((job) => {
                    const id = jobId(job);
                    const reason =
                      matchReasons(job)[0] ||
                      "Match score is not ready yet. Run a search to score it.";
                    return `
                  <div class="job-row">
                    ${scoreRing(matchScore(job))}
                    <button type="button" class="job-main" data-open-job="${escapeHtml(id)}">
                      <span class="job-title">${escapeHtml(job.title || "Untitled role")}</span>
                      <span class="job-sub"><span>${escapeHtml(job.company || "Company not listed")}</span><span>${escapeHtml(job.location || "")}</span></span>
                      <span class="job-reason">${escapeHtml(reason)}</span>
                    </button>
                    <div class="row">${badgeList(job)}</div>
                    <div class="btn-row">
                      <button type="button" class="btn btn-primary btn-sm" data-approve-job="${escapeHtml(id)}">Approve</button>
                      <button type="button" class="btn btn-secondary btn-sm" data-skip-job="${escapeHtml(id)}">Skip</button>
                    </div>
                  </div>`;
                  })
                  .join("")}
              </div>`
            : `<div class="empty">
                <strong>No jobs waiting right now</strong>
                <span class="small">Run a search to find new roles, or check the Jobs page for saved ones.</span>
                <button type="button" class="btn btn-secondary btn-sm" id="empty-search">Search now</button>
              </div>`
        }
      </section>

      <section class="card" id="help-card">
        <div class="card-head">
          <div>
            <h2>I need your help (${help.length})</h2>
            <p class="muted small">Answer once. Northstar remembers it for next time.</p>
          </div>
        </div>
        ${
          help.length
            ? `<div class="stack">
                ${help
                  .map((task) => {
                    const question = task.last_error || "Needs your help";
                    const suggested =
                      task.suggested && task.suggested.answer
                        ? task.suggested.answer
                        : "";
                    return `
                  <article class="card card-tight" data-help-task="${escapeHtml(task.id)}">
                    <p><strong>${escapeHtml(question)}</strong></p>
                    ${
                      suggested
                        ? `<p class="small muted">Suggested answer: ${escapeHtml(suggested)}</p>`
                        : ""
                    }
                    <div class="row" style="margin-top: 8px">
                      <input type="text" class="grow" data-help-input="${escapeHtml(task.id)}" value="${escapeHtml(suggested)}" placeholder="Type your answer" aria-label="Your answer" />
                      <button type="button" class="btn btn-primary btn-sm" data-help-save="${escapeHtml(task.id)}">Save &amp; continue</button>
                    </div>
                  </article>`;
                  })
                  .join("")}
              </div>`
            : `<p class="muted small">Nothing needs your help right now.</p>`
        }
      </section>

      <div class="grid-2">
        <section class="card" id="coming-up-card">
          <div class="card-head"><h2>Coming up</h2></div>
          ${
            events.length
              ? `<div class="list">${events
                  .map(
                    (event) => `
                  <div class="row-between">
                    <div>
                      <strong>${escapeHtml(event.title)}</strong>
                      <div class="small muted">${escapeHtml(formatDate(event.start, { time: true }))}${event.location ? ` · ${escapeHtml(event.location)}` : ""}</div>
                    </div>
                    ${
                      event.htmlLink
                        ? `<a class="btn btn-ghost btn-sm" href="${escapeHtml(event.htmlLink)}" target="_blank" rel="noopener noreferrer">Open</a>`
                        : ""
                    }
                  </div>`,
                  )
                  .join("")}</div>`
              : `<p class="muted small">No interviews, tests or deadlines yet. They appear here when invites arrive.</p>`
          }
        </section>

        <section class="card" id="this-week-card">
          <div class="card-head"><h2>This week</h2></div>
          <div class="grid-stats">
            <div class="stat">
              <div class="stat-label">Applied</div>
              <div class="stat-value">${week.applied}</div>
            </div>
            <div class="stat">
              <div class="stat-label">Replies</div>
              <div class="stat-value">${week.replies}</div>
            </div>
            <div class="stat">
              <div class="stat-label">Interviews</div>
              <div class="stat-value">${week.interviews}</div>
            </div>
          </div>
          <p class="small muted" style="margin-top: 12px">${escapeHtml(week.tip)}</p>
        </section>
      </div>
    </div>
  `;

  root
    .querySelectorAll("[data-today-go]")
    .forEach((button) =>
      button.addEventListener("click", () =>
        ctx.navigate(button.dataset.todayGo),
      ),
    );
  root
    .querySelectorAll("[data-today-settings]")
    .forEach((button) =>
      button.addEventListener("click", () =>
        ctx.navigate("settings", { sub: button.dataset.todaySettings }),
      ),
    );
  const searchButtons = root.querySelectorAll(
    "#today-search, #empty-search, #first-run-search",
  );
  searchButtons.forEach((button) =>
    button.addEventListener("click", async () => {
      const original = button.textContent;
      searchButtons.forEach((node) => {
        node.disabled = true;
      });
      button.innerHTML = `<span class="spinner"></span> Searching...`;
      try {
        const result = await runSearchScan({ limit: 80, since: 14 });
        toast(
          result.summary
            ? `Search done. ${result.summary.newJobs || 0} new jobs found.`
            : "Search done.",
        );
        await refreshStatus();
        ctx.rerender();
      } catch (error) {
        toast(error.message, { error: true });
        button.textContent = original;
        searchButtons.forEach((node) => {
          node.disabled = false;
        });
      }
    }),
  );
  root.querySelector("#today-pause")?.addEventListener("click", async () => {
    try {
      await setPaused(true);
    } catch (error) {
      toast(error.message, { error: true });
    }
  });
  root.querySelector("#today-resume")?.addEventListener("click", async () => {
    try {
      await setPaused(false);
    } catch (error) {
      toast(error.message, { error: true });
    }
  });
  root.querySelectorAll("[data-open-job]").forEach((button) =>
    button.addEventListener("click", () => {
      const job = (store.data.jobs || []).find(
        (item) => jobId(item) === button.dataset.openJob,
      );
      if (job)
        openJobDrawer(job, {
          onAction: () => {
            ctx.rerender();
          },
        });
    }),
  );
  root.querySelectorAll("[data-approve-job]").forEach((button) =>
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        await decideJobs([button.dataset.approveJob], "approve");
        toast("Approved");
        ctx.rerender();
      } catch (error) {
        toast(error.message, { error: true });
        button.disabled = false;
      }
    }),
  );
  root.querySelectorAll("[data-skip-job]").forEach((button) =>
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        await decideJobs([button.dataset.skipJob], "skip");
        toast("Skipped");
        ctx.rerender();
      } catch (error) {
        toast(error.message, { error: true });
        button.disabled = false;
      }
    }),
  );
  root.querySelectorAll("[data-help-save]").forEach((button) =>
    button.addEventListener("click", async () => {
      const taskId = button.dataset.helpSave;
      const input = root.querySelector(
        `[data-help-input="${CSS.escape(taskId)}"]`,
      );
      const answer = input ? input.value.trim() : "";
      if (!answer) {
        toast("Type an answer first.", { error: true });
        return;
      }
      const task = help.find((item) => item.id === taskId);
      button.disabled = true;
      button.textContent = "Saving...";
      try {
        await apiJson(`/api/agent/tasks/${encodeURIComponent(taskId)}/resume`, {
          method: "POST",
          body: JSON.stringify({
            answer,
            question: task ? task.last_error : "Needs help",
          }),
        });
        toast("Saved. The task will pick it up on the next run.");
        await refreshStatus();
        ctx.rerender();
      } catch (error) {
        toast(error.message, { error: true });
        button.disabled = false;
        button.textContent = "Save & continue";
      }
    }),
  );
  if (!checklistDone) {
    root
      .querySelector('[data-today-go="profile"]')
      ?.addEventListener("click", () => {
        openResumePicker({
          onSaved: () => {
            ctx.rerender();
          },
        });
      });
  }
}
