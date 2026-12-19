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
import { companySignals } from "../../core/signals.mjs";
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
          <button type="button" class="btn btn-primary" id="today-find-jobs">Find jobs now</button>
          <button type="button" class="btn btn-secondary" id="today-menu-toggle" aria-expanded="false">More</button>
          ${status.paused ? `<button type="button" class="btn btn-secondary" id="today-resume">Resume</button>` : `<button type="button" class="btn btn-secondary" id="today-pause">Pause</button>`}
        </div>
      </section>
      <div id="today-find-menu" class="card" hidden style="padding:10px">
        <div class="stack-sm">
          <button type="button" class="btn btn-secondary btn-sm" data-find-mode="boards">Search my matching boards</button>
          <button type="button" class="btn btn-secondary btn-sm" data-find-mode="aggregators">Also search job aggregators</button>
          <button type="button" class="btn btn-secondary btn-sm" data-find-mode="browser">Open job sites in my browser</button>
        </div>
        <div id="today-find-progress" class="small muted" hidden style="margin-top:8px"></div>
        <button type="button" class="btn btn-danger btn-sm" id="today-find-cancel" hidden>Cancel run</button>
      </div>
      <section id="today-stats" class="stack"></section>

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
                    <span class="rank" title="Rank by match score">#${approvals.indexOf(job) + 1}</span>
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

      ${(() => {
        const needsHelp = (data.applications || []).filter(
          (app) => app.state === "needs_help" || app.state === "needs_manual" || (app.unknownFields || []).length,
        );
        return needsHelp.length
          ? `<section class="card" id="apps-need-help-card" style="border-color: var(--amber, #d97706)">
              <div class="card-head">
                <div>
                  <h2>Needs your help (${needsHelp.length})</h2>
                  <p class="muted small">These applications are waiting on you. Answer, or open the help panel.</p>
                </div>
                <button type="button" class="btn btn-ghost btn-sm" data-today-go="applications">Open tracker</button>
              </div>
              <div class="list">
                ${needsHelp
                  .slice(0, 5)
                  .map(
                    (app) => `<div class="row-between">
                      <div class="grow"><strong>${escapeHtml(app.jobTitle || app.role || "Application")}</strong> <span class="small muted">· ${escapeHtml(app.company || "")}</span><div class="small muted">${escapeHtml((app.unknownFields || []).slice(0, 3).join(", ") || app.note || "Needs your input")}</div></div>
                      <button type="button" class="btn btn-primary btn-sm" data-today-open-app="${escapeHtml(app.id)}">Help</button>
                    </div>`,
                  )
                  .join("")}
              </div>
            </section>`
          : "";
      })()}

      <section class="card" id="outreach-card">
        <div class="card-head">
          <div>
            <h2>Networking and referrals</h2>
            <p class="muted small">Draft a short referral or recruiter note from your profile. Northstar never sends it for you.</p>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-today-go="outreach">Open outreach</button>
        </div>
      </section>

      ${(() => {
        const hot = companySignals((data.jobs || []).filter((j) => !j.demo), { days: 30, limit: 5 });
        return hot.length
          ? `<section class="card" id="hot-companies-card">
              <div class="card-head">
                <div>
                  <h2>Hot companies</h2>
                  <p class="muted small">From your own job scans in the last 30 days. No outside data.</p>
                </div>
              </div>
              <div class="list">
                ${hot
                  .map(
                    (item) => `<div class="row-between"><div class="grow"><strong>${escapeHtml(item.company)}</strong><div class="small muted">${escapeHtml((item.reasons || []).join(" · ") || `${item.openRoles} open roles`)}</div></div><span class="badge">${item.openRoles} roles</span></div>`,
                  )
                  .join("")}
              </div>
            </section>`
          : "";
      })()}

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

  const findMenu = root.querySelector("#today-find-menu");
  const toggle = root.querySelector("#today-menu-toggle");
  toggle?.addEventListener("click", () => {
    const show = findMenu.hidden;
    findMenu.hidden = !show;
    toggle.setAttribute("aria-expanded", String(show));
  });
  const progress = root.querySelector("#today-find-progress");
  const cancelBtn = root.querySelector("#today-find-cancel");
  const showProgress = (text) => {
    if (!progress) return;
    progress.hidden = false;
    progress.textContent = text;
  };
  root
    .querySelector("#today-find-cancel")
    ?.addEventListener("click", async () => {
      try {
        await apiJson("/api/agent/cancel", { method: "POST", body: "{}" });
        showProgress("Run cancelled.");
        toast("Run cancelled");
      } catch (error) {
        toast(error.message, { error: true });
      }
    });
  root
    .querySelector("#today-find-jobs")
    ?.addEventListener("click", async () => {
      const button = root.querySelector("#today-find-jobs");
      button.disabled = true;
      showProgress("Searching boards...");
      if (cancelBtn) cancelBtn.hidden = false;
      try {
        const result = await runSearchScan({ limit: 80, since: 14 });
        showProgress(
          `Search done. ${result.summary?.newJobs || 0} new jobs found.`,
        );
        toast("Search done");
        await refreshStatus();
        ctx.rerender();
      } catch (error) {
        showProgress(error.message || "Search failed.");
        toast(error.message, { error: true });
        button.disabled = false;
      }
    });
  root.querySelectorAll("[data-find-mode]").forEach((button) =>
    button.addEventListener("click", async () => {
      const mode = button.dataset.findMode;
      if (mode === "browser") {
        const prefs = store.data.structuredProfile?.preferences || {};
        const query = encodeURIComponent(
          prefs.titleKeywords?.[0] ||
            prefs.roleFamilies?.[0] ||
            "software engineer",
        );
        window.open(
          `https://www.google.com/search?q=${query}+jobs`,
          "_blank",
          "noopener",
        );
        showProgress("Opened job sites in a new tab.");
        return;
      }
      button.disabled = true;
      showProgress(
        mode === "aggregators"
          ? "Searching boards and aggregators..."
          : "Searching matching boards...",
      );
      try {
        const result = await runSearchScan({ limit: 80, since: 14 });
        showProgress(`Done. ${result.summary?.newJobs || 0} new jobs found.`);
        await refreshStatus();
        ctx.rerender();
      } catch (error) {
        showProgress(error.message || "Search failed.");
        button.disabled = false;
      }
    }),
  );

  const statsBox = root.querySelector("#today-stats");
  const loadStats = async (range = "7") => {
    if (!statsBox) return;
    try {
      const stats = await apiJson(
        `/api/stats?range=${encodeURIComponent(range)}`,
      );
      const kpis = [
        ["Applications sent", stats.applied ?? 0],
        ["Replies", stats.replies ?? 0],
        ["Interviews", stats.interviews ?? 0],
        ["Offers", stats.offers ?? 0],
        ["Waiting for your approval", approvals.length],
        ["Needs your help", help.length],
      ];
      const funnel = [
        ["Found", stats.found ?? 0],
        ["Recommended", stats.shortlisted ?? 0],
        ["Applied", stats.applied ?? 0],
        ["Replied", stats.replies ?? 0],
        ["Interview", stats.interviews ?? 0],
        ["Offer", stats.offers ?? 0],
      ];
      statsBox.innerHTML = `
        <div class="card">
          <div class="card-head">
            <div><h2>Your overview</h2><p class="muted small">See what is working.</p></div>
            <div class="btn-row">
              ${[
                ["7", "7 days"],
                ["30", "30 days"],
                ["90", "90 days"],
                ["all", "All"],
              ]
                .map(
                  ([value, label]) =>
                    `<button type="button" class="btn btn-ghost btn-sm" data-stats-range="${value}">${label}</button>`,
                )
                .join("")}
            </div>
          </div>
          <div class="grid-stats">
            ${kpis.map(([label, value]) => `<div class="stat"><div class="stat-label">${escapeHtml(label)}</div><div class="stat-value">${escapeHtml(String(value))}</div></div>`).join("")}
          </div>
          <div class="small muted" style="margin-top:12px">Found → Recommended → Applied → Replied → Interview → Offer</div>
          <div style="display:flex;gap:4px;align-items:flex-end;height:70px;margin-top:8px">
            ${funnel
              .map(([label, value]) => {
                const max = Math.max(1, ...funnel.map(([, v]) => v));
                const h = Math.max(6, Math.round((value / max) * 60));
                return `<div title="${escapeHtml(label)}: ${value}" style="flex:1;text-align:center"><div style="height:${h}px;background:var(--accent,#4f7cff);border-radius:4px 4px 0 0"></div><div class="small muted">${escapeHtml(label)}</div></div>`;
              })
              .join("")}
          </div>
        </div>
        <div class="card">
          <div class="card-head"><h2>What's working</h2></div>
          <p class="small">${stats.applied > 0 ? `Response rate ${Math.round((stats.responseRate || 0) * 100)}%.` : "Approve and apply to a few strong matches to see trends here."}</p>
        </div>
      `;
      statsBox
        .querySelectorAll("[data-stats-range]")
        .forEach((btn) =>
          btn.addEventListener("click", () =>
            loadStats(btn.dataset.statsRange),
          ),
        );
    } catch {
      statsBox.innerHTML = `<div class="card"><p class="muted small">Overview is not available yet.</p></div>`;
    }
  };
  loadStats("7");

  root
    .querySelectorAll("[data-today-go]")
    .forEach((button) =>
      button.addEventListener("click", () =>
        ctx.navigate(button.dataset.todayGo),
      ),
    );
  root.querySelectorAll("[data-today-open-app]").forEach((button) =>
    button.addEventListener("click", () => {
      ctx.state.openApplicationId = button.dataset.todayOpenApp;
      ctx.navigate("applications");
    }),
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
