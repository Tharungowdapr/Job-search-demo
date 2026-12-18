// Jobs: Recommended, Approved, Held back and Saved lists with search, filters and a side drawer.
import { apiJson, escapeHtml } from "../api.js";
import {
  approvalJobs,
  approvedJobs,
  badgeList,
  decideJobs,
  heldBackJobs,
  heldReasons,
  isHeldBack,
  isRecommended,
  isSaved,
  jobId,
  jobInsight,
  matchReasons,
  matchScore,
  queuedOutcome,
  realJobs,
  savedJobs,
  saveData,
  sortByMatch,
  store,
} from "../store.js";
import { locationGroup, roleType, scoreRing } from "../components/format.js";
import { openJobDrawer } from "../components/job-drawer.js";
import { emptyState } from "../components/table.js";
import { toast } from "../toast.js";

const view = {
  tab: "recommended",
  q: "",
  role: "",
  location: "",
  source: "",
  employment: "",
  pay: "",
  fresher: "",
  limit: 50,
  selected: new Set(),
};

const EMPLOYMENT_FILTERS = [
  "Full-time",
  "Internship",
  "Part-time",
  "Contract",
  "Freelance",
];

function employmentOf(job) {
  const text = `${job.employmentType || ""} ${job.title || ""}`.toLowerCase();
  if (/intern/.test(text)) return "Internship";
  if (/part[- ]?time/.test(text)) return "Part-time";
  if (/contract|contractor|fixed[- ]?term/.test(text)) return "Contract";
  if (/freelanc/.test(text)) return "Freelance";
  if (/full[- ]?time|permanent/.test(text)) return "Full-time";
  return "";
}

const TABS = [
  ["recommended", "Recommended"],
  ["approved", "Approved"],
  ["held", "Held back"],
  ["saved", "Saved"],
];

function baseFor(tab) {
  if (tab === "approved") return approvedJobs();
  if (tab === "held") return heldBackJobs();
  if (tab === "saved") return savedJobs();
  return approvalJobs();
}

function filtered(jobs) {
  const query = view.q.trim().toLowerCase();
  return jobs.filter((job) => {
    if (view.role && roleType(job.title) !== view.role) return false;
    if (view.location && locationGroup(job) !== view.location) return false;
    if (view.source && (job.sourceName || job.source || "") !== view.source)
      return false;
    if (view.employment && employmentOf(job) !== view.employment) return false;
    if (view.pay) {
      const pay = jobInsight(job).pay;
      if (view.pay === "meets" && pay.target !== "meets") return false;
      if (view.pay === "below" && pay.target !== "below") return false;
      if (view.pay === "unlisted" && pay.listed) return false;
    }
    if (view.fresher) {
      const fresher = jobInsight(job).fresher;
      if (view.fresher === "fresher" && fresher.badge !== "Fresher-friendly") return false;
      if (view.fresher === "fresher-only" && fresher.badge !== "Fresher-friendly") return false;
    }
    if (!query) return true;
    return `${job.title || ""} ${job.company || ""} ${job.location || ""} ${job.description || ""}`
      .toLowerCase()
      .includes(query);
  });
}

function sourceNames() {
  return [
    ...new Set(
      realJobs().map((job) => job.sourceName || job.source || "Other"),
    ),
  ].sort();
}

function openAddJobDialog(ctx) {
  const dialog = document.getElementById("add-job-dialog");
  dialog.innerHTML = `
    <form id="add-job-form">
      <div class="dialog-head">
        <div>
          <div class="eyebrow">Add a job</div>
          <h2>Paste a role you found</h2>
        </div>
        <button type="button" class="icon-btn" data-close-dialog aria-label="Close">
          <svg class="icon" aria-hidden="true"><use href="#i-close"></use></svg>
        </button>
      </div>
      <div class="dialog-body">
        <div class="form-grid">
          <label class="field full">
            <span>Job link</span>
            <input type="url" name="url" placeholder="https://..." required />
          </label>
          <label class="field">
            <span>Role title</span>
            <input type="text" name="title" required maxlength="200" />
          </label>
          <label class="field">
            <span>Company</span>
            <input type="text" name="company" required maxlength="160" />
          </label>
          <label class="field">
            <span>Location</span>
            <input type="text" name="location" maxlength="160" placeholder="Bengaluru, India or Remote" />
          </label>
          <label class="field">
            <span>Pay (optional)</span>
            <input type="text" name="pay" maxlength="120" placeholder="12 LPA or 20-25 LPA" />
          </label>
          <label class="field full">
            <span>Description or requirements</span>
            <textarea name="description" rows="5" maxlength="8000" placeholder="Paste the job description here"></textarea>
          </label>
        </div>
      </div>
      <div class="dialog-foot">
        <button type="button" class="btn btn-secondary" data-close-dialog>Cancel</button>
        <button type="submit" class="btn btn-primary">Add job</button>
      </div>
    </form>
  `;
  dialog
    .querySelectorAll("[data-close-dialog]")
    .forEach((node) => node.addEventListener("click", () => dialog.close()));
  dialog
    .querySelector("#add-job-form")
    .addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = new FormData(event.target);
      const url = String(form.get("url") || "").trim();
      const title = String(form.get("title") || "").trim();
      const company = String(form.get("company") || "").trim();
      if (!/^https?:\/\//i.test(url)) {
        toast("Paste a full job link that starts with https://", {
          error: true,
        });
        return;
      }
      const location = String(form.get("location") || "").trim();
      const pay = String(form.get("pay") || "").trim();
      const now = new Date().toISOString();
      const job = {
        id: `manual-${Date.now().toString(36)}`,
        title,
        company,
        location,
        remote: /remote|anywhere|worldwide/i.test(location),
        url,
        applyUrl: url,
        description: String(form.get("description") || "").trim(),
        salaryText: pay,
        compensation: pay,
        postedAt: now,
        firstSeenAt: now,
        source: "Added by you",
        sourceName: "Added by you",
        status: "new",
        lane: "manual",
        sources: [{ provider: "manual", url, seenAt: now }],
      };
      try {
        await saveData((current) => {
          current.jobs = [job, ...(current.jobs || [])];
        });
        dialog.close();
        view.tab = "recommended";
        view.q = "";
        view.role = "";
        view.location = "";
        view.source = "";
        view.employment = "";
        toast("Job added");
        ctx.rerender();
      } catch (error) {
        toast(error.message, { error: true });
      }
    });
  if (!dialog.open) dialog.showModal();
}

function openAddCompanyDialog(company, careersUrl) {
  const dialog = document.getElementById("add-company-dialog");
  dialog.innerHTML = `
    <div class="dialog-head">
      <div>
        <div class="eyebrow">Add a company</div>
        <h2>Find a company's job board</h2>
        <p class="muted small">Paste their careers page link. Northstar checks it once before adding.</p>
      </div>
      <button type="button" class="icon-btn" data-close-dialog aria-label="Close">
        <svg class="icon" aria-hidden="true"><use href="#i-close"></use></svg>
      </button>
    </div>
    <div class="dialog-body">
      <label class="field">
        <span>Company name</span>
        <input type="text" id="company-add-name" maxlength="120" value="${escapeHtml(company || "")}" placeholder="Acme Labs" />
      </label>
      <label class="field">
        <span>Careers page link</span>
        <input type="url" id="company-add-url" value="${escapeHtml(careersUrl || "")}" placeholder="https://boards.greenhouse.io/acme or company careers page" />
      </label>
      <div id="company-add-result"></div>
    </div>
    <div class="dialog-foot">
      <button type="button" class="btn btn-secondary" data-close-dialog>Close</button>
      <button type="button" class="btn btn-primary" id="company-check-button">Check and add</button>
    </div>
  `;
  dialog
    .querySelectorAll("[data-close-dialog]")
    .forEach((node) => node.addEventListener("click", () => dialog.close()));
  const resultBox = dialog.querySelector("#company-add-result");
  const checkButton = dialog.querySelector("#company-check-button");
  checkButton.addEventListener("click", async () => {
    const name = dialog.querySelector("#company-add-name").value.trim();
    const link = dialog.querySelector("#company-add-url").value.trim();
    if (!link) {
      toast("Paste the company's careers page link.", { error: true });
      return;
    }
    checkButton.disabled = true;
    resultBox.innerHTML = `<div class="notice"><span class="spinner"></span> Checking the link...</div>`;
    try {
      const preview = await apiJson("/api/companies", {
        method: "POST",
        body: JSON.stringify({ company: name, careersUrl: link }),
      });
      resultBox.innerHTML = `
        <div class="notice ${preview.preview?.ok ? "notice-green" : "notice-amber"}">
          <strong>${escapeHtml(preview.entry?.company || name || preview.entry?.board || "Company")}</strong>
          · ${escapeHtml(preview.detected?.provider || "unknown")}
          · ${preview.preview?.ok ? `${preview.preview.count} open role${preview.preview.count === 1 ? "" : "s"} found` : `Could not read roles: ${escapeHtml(preview.preview?.ok === false ? "no answer from the job board" : "not checked")}`}
        </div>
      `;
      if (preview.preview?.ok) {
        const confirmButton = document.createElement("button");
        confirmButton.type = "button";
        confirmButton.className = "btn btn-primary";
        confirmButton.style.marginTop = "8px";
        confirmButton.textContent = "Add this company";
        confirmButton.addEventListener("click", async () => {
          confirmButton.disabled = true;
          try {
            await apiJson("/api/companies", {
              method: "POST",
              body: JSON.stringify({
                company: name,
                careersUrl: link,
                confirm: true,
              }),
            });
            toast("Company added");
            resultBox.innerHTML = `<div class="notice notice-green">Company added to your list.</div>`;
          } catch (error) {
            toast(error.message, { error: true });
            confirmButton.disabled = false;
          }
        });
        resultBox.appendChild(confirmButton);
      }
    } catch (error) {
      resultBox.innerHTML = `<div class="notice notice-red">${escapeHtml(error.message)}</div>`;
    } finally {
      checkButton.disabled = false;
    }
  });
  if (!dialog.open) dialog.showModal();
}

function rowHtml(job, index = null) {
  const id = jobId(job);
  const reasons = matchReasons(job);
  const reason =
    reasons[0] ||
    (isHeldBack(job)
      ? heldReasons(job)[0] || "Held back"
      : "Match score is not ready yet. Run a search to score this job.");
  const checked = view.selected.has(id) ? "checked" : "";
  const insight = jobInsight(job);
  const chips = [
    insight.location?.chips?.[0],
    insight.pay?.listed ? insight.pay.normalized : "Pay not listed",
    insight.fresher?.badge,
    insight.employment,
    insight.method?.label,
  ].filter(Boolean);
  return `
    <div class="job-row">
      <label class="check pick">
        <input type="checkbox" data-pick="${escapeHtml(id)}" ${checked} aria-label="Select ${escapeHtml(job.title || "job")}" />
      </label>
      ${index != null ? `<span class="rank" title="Rank by match score">#${index + 1}</span>` : ""}
      ${scoreRing(matchScore(job))}
      <button type="button" class="job-main" data-open-job="${escapeHtml(id)}">
        <span class="job-title">${escapeHtml(job.title || "Untitled role")}</span>
        <span class="job-sub"><span>${escapeHtml(job.company || "Company not listed")}</span><span>${escapeHtml(insight.location?.text || job.location || "")}</span></span>
        <span class="job-chips">${chips.map((chip) => `<span class="badge">${escapeHtml(chip)}</span>`).join("")}</span>
        <span class="job-reason">${escapeHtml(reason)}</span>
      </button>
      <div class="row">${badgeList(job)}</div>
    </div>
  `;
}

export function renderJobs(root, ctx) {
  const counts = {
    recommended: isRecommended ? realJobs().filter(isRecommended).length : 0,
    approved: approvedJobs().length,
    held: realJobs().filter(isHeldBack).length,
    saved: realJobs().filter(isSaved).length,
  };
  const base = baseFor(view.tab);
  const jobs = filtered(base);
  const page = sortByMatch(jobs).slice(0, view.limit);
  const rankOffset = 0;
  const sources = sourceNames();
  const selectedCount = view.selected.size;

  root.innerHTML = `
    <div class="stack">
      <div class="row-between">
        <div class="muted small">${jobs.length} role${jobs.length === 1 ? "" : "s"} in this view · ${counts.recommended} waiting for approval</div>
        <div class="btn-row">
          <button type="button" class="btn btn-secondary btn-sm" id="jobs-add-company">Add company</button>
          <button type="button" class="btn btn-primary btn-sm" id="jobs-add-job">Add a job</button>
        </div>
      </div>

      <div class="tabs" role="tablist" aria-label="Job lists">
        ${TABS.map(
          ([key, label]) => `
          <button type="button" class="tab" role="tab" data-tab="${key}" aria-selected="${view.tab === key}">
            ${label} (${counts[key] || 0})
          </button>`,
        ).join("")}
      </div>

      <div class="search-row" role="search">
        <input type="search" id="jobs-search" value="${escapeHtml(view.q)}" placeholder="Search title, company or place" aria-label="Search jobs" />
        <select id="jobs-role" aria-label="Role type">
          <option value="">All role types</option>
          ${["Software", "AI / ML", "Data", "DevOps / Cloud", "Other"]
            .map(
              (role) =>
                `<option value="${role}" ${view.role === role ? "selected" : ""}>${role}</option>`,
            )
            .join("")}
        </select>
        <select id="jobs-location" aria-label="Location">
          <option value="">All places</option>
          ${["India", "Remote", "Outside India"]
            .map(
              (place) =>
                `<option value="${place}" ${view.location === place ? "selected" : ""}>${place}</option>`,
            )
            .join("")}
        </select>
        <select id="jobs-employment" aria-label="Work type">
          <option value="">All work types</option>
          ${EMPLOYMENT_FILTERS.map(
            (type) =>
              `<option value="${type}" ${view.employment === type ? "selected" : ""}>${type}</option>`,
          ).join("")}
        </select>
        <select id="jobs-source" aria-label="Source">
          <option value="">All sources</option>
          ${sources
            .map(
              (source) =>
                `<option value="${escapeHtml(source)}" ${view.source === source ? "selected" : ""}>${escapeHtml(source)}</option>`,
            )
            .join("")}
        </select>
        <select id="jobs-pay" aria-label="Pay">
          <option value="">Any pay</option>
          <option value="meets" ${view.pay === "meets" ? "selected" : ""}>Meets my target</option>
          <option value="below" ${view.pay === "below" ? "selected" : ""}>Below my target</option>
          <option value="unlisted" ${view.pay === "unlisted" ? "selected" : ""}>Pay not listed</option>
        </select>
        <select id="jobs-fresher" aria-label="Experience">
          <option value="">Any experience</option>
          <option value="fresher" ${view.fresher === "fresher" ? "selected" : ""}>Fresher-friendly</option>
          <option value="fresher-only" ${view.fresher === "fresher-only" ? "selected" : ""}>Fresher-friendly only</option>
        </select>
      </div>

      ${
        selectedCount
          ? `<div class="card card-tight row-between" id="jobs-bulk">
              <span><strong>${selectedCount}</strong> selected</span>
              <div class="btn-row">
                <button type="button" class="btn btn-primary btn-sm" data-bulk="approve">Approve</button>
                <button type="button" class="btn btn-secondary btn-sm" data-bulk="skip">Skip</button>
                <button type="button" class="btn btn-ghost btn-sm" data-bulk="clear">Clear</button>
              </div>
            </div>`
          : ""
      }

      ${
        page.length
          ? `<div class="list" id="jobs-list">${page.map((job, index) => rowHtml(job, rankOffset + index)).join("")}</div>
             ${
               jobs.length > page.length
                 ? `<div class="pager"><button type="button" class="btn btn-secondary btn-sm" id="jobs-more">Show more (${jobs.length - page.length} left)</button></div>`
                 : ""
             }`
          : emptyState(
              view.tab === "recommended"
                ? "Nothing new to review"
                : "Nothing here yet",
              view.tab === "recommended"
                ? "Run a search from Today, or change the filters."
                : "Change the filters or approve some jobs first.",
              view.tab === "recommended"
                ? `<button type="button" class="btn btn-secondary btn-sm" id="jobs-empty-settings">Open job sources</button>`
                : "",
            )
      }
    </div>
  `;

  root.querySelectorAll("[data-tab]").forEach((button) =>
    button.addEventListener("click", () => {
      view.tab = button.dataset.tab;
      view.limit = 50;
      view.selected.clear();
      ctx.rerender();
    }),
  );
  const applyFilters = () => {
    view.limit = 50;
    ctx.rerender();
    const search = document.getElementById("jobs-search");
    if (search) {
      search.focus();
      search.setSelectionRange(search.value.length, search.value.length);
    }
  };
  let searchTimer = null;
  root.querySelector("#jobs-search").addEventListener("input", (event) => {
    view.q = event.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      const active = document.activeElement === event.target;
      ctx.rerender();
      if (active) {
        const search = document.getElementById("jobs-search");
        search.focus();
        search.setSelectionRange(search.value.length, search.value.length);
      }
    }, 250);
  });
  root.querySelector("#jobs-role").addEventListener("change", (event) => {
    view.role = event.target.value;
    applyFilters();
  });
  root.querySelector("#jobs-location").addEventListener("change", (event) => {
    view.location = event.target.value;
    applyFilters();
  });
  root.querySelector("#jobs-source").addEventListener("change", (event) => {
    view.source = event.target.value;
    applyFilters();
  });
  root.querySelector("#jobs-employment").addEventListener("change", (event) => {
    view.employment = event.target.value;
    applyFilters();
  });
  root.querySelector("#jobs-pay").addEventListener("change", (event) => {
    view.pay = event.target.value;
    applyFilters();
  });
  root.querySelector("#jobs-fresher").addEventListener("change", (event) => {
    view.fresher = event.target.value;
    applyFilters();
  });
  root.querySelectorAll("[data-pick]").forEach((box) =>
    box.addEventListener("change", () => {
      if (box.checked) view.selected.add(box.dataset.pick);
      else view.selected.delete(box.dataset.pick);
      ctx.rerender();
    }),
  );
  root.querySelectorAll("[data-bulk]").forEach((button) =>
    button.addEventListener("click", async () => {
      const action = button.dataset.bulk;
      if (action === "clear") {
        view.selected.clear();
        ctx.rerender();
        return;
      }
      const ids = [...view.selected];
      if (!ids.length) return;
      button.disabled = true;
      try {
        const result = await decideJobs(ids, action);
        view.selected.clear();
        toast(
          action === "approve"
            ? queuedOutcome(result) || `${ids.length} approved`
            : `${ids.length} skipped`,
        );
        ctx.rerender();
      } catch (error) {
        toast(error.message, { error: true });
        button.disabled = false;
      }
    }),
  );
  root.querySelectorAll("[data-open-job]").forEach((button) =>
    button.addEventListener("click", () => {
      const job = (store.data.jobs || []).find(
        (item) => jobId(item) === button.dataset.openJob,
      );
      if (job)
        openJobDrawer(job, {
          onAction: () => {
            view.selected.delete(button.dataset.openJob);
            ctx.rerender();
          },
        });
    }),
  );
  root.querySelector("#jobs-more")?.addEventListener("click", () => {
    view.limit += 50;
    ctx.rerender();
  });
  root.querySelector("#jobs-add-job")?.addEventListener("click", () => {
    openAddJobDialog(ctx);
  });
  root.querySelector("#jobs-add-company")?.addEventListener("click", () => {
    openAddCompanyDialog("", "");
  });
  root.querySelector("#jobs-empty-settings")?.addEventListener("click", () => {
    ctx.navigate("settings", { sub: "advanced" });
  });
  if (!ctx.state) ctx.state = {};
  ctx.state.jobsView = view;
}

export function resetJobsView() {
  view.selected.clear();
}
