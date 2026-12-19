// Profile: completeness, resume auto-fill, collapsible sections, resumes and saved answers.
import { apiJson, downloadFrom, escapeHtml } from "../api.js";
import {
  checkResumeCompleteness,
  validateStructuredProfile,
} from "../components/profile-rules.js";
import {
  refreshAnswers,
  refreshFromServer,
  refreshResumes,
  saveData,
  saveProfile,
  store,
} from "../store.js";
import {
  openResumePicker,
  startResumeReview,
} from "../components/resume-review.js";
import { toast } from "../toast.js";
import {
  formatDate,
  guessResumeFamily,
  listText,
} from "../components/format.js";

const view = { tab: "overview" };
const openSections = new Set(["Basics", "Skills"]);
let draft = null;

const PROFICIENCIES = [
  "unspecified",
  "beginner",
  "intermediate",
  "advanced",
  "expert",
];
const CURRENCIES = ["INR", "USD", "EUR", "GBP"];
const BASES = ["annual", "monthly", "total"];
const EMPLOYMENT_TYPES = [
  ["full-time", "Full-time"],
  ["internship", "Internship"],
  ["part-time", "Part-time"],
  ["contract", "Contract"],
  ["freelance", "Freelance"],
];

function yearsLabelText(value) {
  const years = Number(value);
  if (!Number.isFinite(years) || years <= 0) return "Fresher only (0 years)";
  if (years >= 10) return "10+ years (no strong limit)";
  return `Up to ${years} year${years === 1 ? "" : "s"}`;
}

function mkId(prefix) {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

function cloneDraft() {
  const profile = store.data.structuredProfile;
  draft = structuredClone(profile);
  draft.summary ||= "";
  draft.identity ||= {};
  draft.links ||= {};
  draft.preferences ||= {};
  for (const key of [
    "education",
    "skills",
    "projects",
    "experience",
    "achievements",
  ])
    draft[key] ||= [];
  return draft;
}

function field(
  label,
  path,
  value,
  { type = "text", placeholder = "", full = false, hint = "" } = {},
) {
  return `<label class="field${full ? " full" : ""}">
    <span>${escapeHtml(label)}</span>
    <input type="${type}" data-profile-field="${path}" value="${escapeHtml(value ?? "")}" placeholder="${escapeHtml(placeholder)}" />
    ${hint ? `<small>${escapeHtml(hint)}</small>` : ""}
  </label>`;
}

function setPath(target, path, value) {
  const parts = path.split(".");
  let node = target;
  for (let index = 0; index < parts.length - 1; index += 1) {
    if (!node[parts[index]] || typeof node[parts[index]] !== "object")
      node[parts[index]] = {};
    node = node[parts[index]];
  }
  node[parts.at(-1)] = value;
}

function commaList(value) {
  return listText(value);
}

function collectDraft(root, target) {
  root.querySelectorAll("[data-profile-field]").forEach((input) => {
    setPath(target, input.dataset.profileField, input.value.trim());
  });

  const educationItems = root.querySelector("#list-education");
  if (educationItems) {
    target.education = [...educationItems.querySelectorAll("[data-item]")].map(
      (item) => {
        const value = (prop) =>
          item.querySelector(`[data-prop="${prop}"]`)?.value.trim() || "";
        return {
          degree: value("degree"),
          institution: value("institution"),
          university: value("university"),
          graduationYear: value("graduationYear"),
          score: value("score"),
        };
      },
    );
  }
  const skillItems = root.querySelector("#list-skills");
  if (skillItems) {
    target.skills = [...skillItems.querySelectorAll("[data-item]")].map(
      (item) => ({
        id: item.dataset.id || mkId("skill"),
        name: item.querySelector('[data-prop="name"]')?.value.trim() || "",
        group:
          item.querySelector('[data-prop="group"]')?.value.trim() || "General",
        proficiency:
          item.querySelector('[data-prop="proficiency"]')?.value ||
          "unspecified",
      }),
    );
  }
  for (const [kind, prefix] of [
    ["projects", "proj"],
    ["experience", "exp"],
  ]) {
    const container = root.querySelector(`#list-${kind}`);
    if (!container) continue;
    target[kind] = [...container.querySelectorAll("[data-item]")].map(
      (item) => {
        const id = item.dataset.id || mkId(prefix);
        const value = (prop) =>
          item.querySelector(`[data-prop="${prop}"]`)?.value.trim() || "";
        const previous = (target[kind] || []).find((entry) => entry.id === id);
        const bulletLines = value("bullets")
          .split("\n")
          .map((line) => line.replace(/^[-*•]\s*/, "").trim())
          .filter(Boolean);
        const bullets = bulletLines.map((text, index) => {
          const existing = (previous?.bullets || []).find(
            (bullet) => bullet.text === text,
          );
          return {
            id:
              existing?.id ||
              `${id}-b${index}-${Math.random().toString(36).slice(2, 6)}`,
            text,
            tags: existing?.tags || [],
          };
        });
        const base = {
          id,
          name: value("name") || value("organization") || "Untitled",
          organization:
            value("organization") || value("name") || "Organization",
          title: value("title") || value("name") || "Role",
          oneLiner: value("summary"),
          summary: value("summary"),
          stack: commaList(value("stack")),
          tags: previous?.tags || [],
          metrics: previous?.metrics || [],
          links: commaList(value("links")),
          bullets,
        };
        return base;
      },
    );
  }

  target.preferences ||= {};
  const prefs = target.preferences;
  const prefValue = (name) =>
    root.querySelector(`[data-pref="${name}"]`)?.value.trim() || "";
  prefs.roleFamilies = commaList(prefValue("roleFamilies"));
  prefs.locations = commaList(prefValue("locations"));
  prefs.batchYear = prefValue("batchYear").slice(0, 4);
  prefs.noticePeriod = prefValue("noticePeriod");
  prefs.blacklistCompanies = commaList(prefValue("blacklistCompanies"));
  prefs.mustHaveKeywords = commaList(prefValue("mustHaveKeywords"));
  prefs.avoidKeywords = commaList(prefValue("avoidKeywords"));
  prefs.remoteFromIndia = Boolean(
    root.querySelector('[data-pref="remoteFromIndia"]')?.checked,
  );
  prefs.relocation = Boolean(
    root.querySelector('[data-pref="relocation"]')?.checked,
  );
  prefs.employmentTypes = [
    ...root.querySelectorAll("[data-pref-employment]:checked"),
  ].map((box) => box.dataset.prefEmployment);
  const yearsValue = Number(prefValue("maxYearsExperience"));
  prefs.maxYearsExperience = Number.isFinite(yearsValue)
    ? Math.min(10, Math.max(0, yearsValue))
    : null;
  const payAmount = prefValue("payAmount");
  const amount = Number(payAmount);
  if (payAmount && Number.isFinite(amount) && amount > 0) {
    prefs.minimumCompensation = {
      amount,
      currency: prefValue("payCurrency") || "INR",
      basis: prefValue("payBasis") || "annual",
    };
  } else {
    prefs.minimumCompensation = null;
  }
  target.updatedAt = new Date().toISOString();
  return target;
}

function sectionDetails(name, meta, body) {
  return `<details class="collapsible" data-section="${name}" ${openSections.has(name) ? "open" : ""}>
    <summary>${escapeHtml(name)}<span class="meta">${escapeHtml(meta)}</span></summary>
    <div class="collapsible-body">${body}</div>
  </details>`;
}

function renderOverview(root) {
  const profile = draft;
  const pay = profile.preferences.minimumCompensation;
  const basics = `<div class="form-grid">
    ${field("Full name", "identity.fullName", profile.identity.fullName, { placeholder: "Tharun Gowda P R" })}
    ${field("Email", "identity.email", profile.identity.email, { type: "email", placeholder: "you@example.com" })}
    ${field("Phone", "identity.phone", profile.identity.phone, { type: "tel", placeholder: "+91 ..." })}
    ${field("City", "identity.city", profile.identity.city, { placeholder: "Bengaluru" })}
    ${field("Country", "identity.country", profile.identity.country, { placeholder: "India" })}
    ${field("Work authorization", "identity.workAuthorization", profile.identity.workAuthorization, { placeholder: "Allowed to work in India" })}
    ${field("Short summary", "summary", profile.summary, { full: true, placeholder: "One or two lines about you" })}
  </div>`;

  const education = `<div class="list" id="list-education">
      ${
        profile.education.length
          ? profile.education
              .map(
                (item, index) => `
          <div class="card card-tight" data-item="${index}">
            <div class="form-grid">
              <label class="field"><span>Degree</span><input type="text" data-prop="degree" value="${escapeHtml(item.degree || "")}" placeholder="B.E. Artificial Intelligence and Machine Learning" /></label>
              <label class="field"><span>College or university</span><input type="text" data-prop="institution" value="${escapeHtml(item.institution || "")}" placeholder="RV College of Engineering" /></label>
              <label class="field"><span>University or board</span><input type="text" data-prop="university" value="${escapeHtml(item.university || "")}" /></label>
              <label class="field"><span>Graduation year</span><input type="text" data-prop="graduationYear" value="${escapeHtml(item.graduationYear || "")}" placeholder="2027" /></label>
              <label class="field"><span>Score or CGPA</span><input type="text" data-prop="score" value="${escapeHtml(item.score || "")}" placeholder="8.5" /></label>
            </div>
            <div class="btn-row" style="margin-top: 8px"><button type="button" class="btn btn-danger btn-sm" data-remove-item="education" data-index="${index}">Remove</button></div>
          </div>`,
              )
              .join("")
          : `<p class="muted small">No education added yet.</p>`
      }
    </div>
    <div><button type="button" class="btn btn-secondary btn-sm" data-add-item="education">Add education</button></div>`;

  const skills = `<div class="list" id="list-skills">
      ${
        profile.skills.length
          ? profile.skills
              .map(
                (skill, index) => `
          <div class="row" data-item="${index}" data-id="${escapeHtml(skill.id)}" style="align-items: flex-end">
            <label class="field grow"><span>Skill</span><input type="text" data-prop="name" value="${escapeHtml(skill.name || "")}" placeholder="Python" /></label>
            <label class="field grow"><span>Group</span><input type="text" data-prop="group" value="${escapeHtml(skill.group || "")}" placeholder="Languages" /></label>
            <label class="field" style="width: 140px"><span>Level</span>
              <select data-prop="proficiency">${PROFICIENCIES.map((level) => `<option value="${level}" ${skill.proficiency === level ? "selected" : ""}>${level}</option>`).join("")}</select>
            </label>
            <button type="button" class="btn btn-danger btn-sm" data-remove-item="skills" data-index="${index}">Remove</button>
          </div>`,
              )
              .join("")
          : `<p class="muted small">No skills added yet. Upload your resume to fill these in.</p>`
      }
    </div>
    <div><button type="button" class="btn btn-secondary btn-sm" data-add-item="skills">Add skill</button></div>`;

  const projectList = profile.projects
    .map(
      (item, index) => `
    <div class="card card-tight" data-item="${index}" data-id="${escapeHtml(item.id)}">
      <div class="form-grid">
        <label class="field"><span>Project name</span><input type="text" data-prop="name" value="${escapeHtml(item.name || "")}" /></label>
        <label class="field"><span>Tech used (comma separated)</span><input type="text" data-prop="stack" value="${escapeHtml((item.stack || []).join(", "))}" placeholder="Python, PyTorch, FastAPI" /></label>
        <label class="field full"><span>One-line summary</span><input type="text" data-prop="summary" value="${escapeHtml(item.summary || item.oneLiner || "")}" /></label>
        <label class="field full"><span>Links (one per line)</span><textarea data-prop="links" rows="2">${escapeHtml((item.links || []).join("\n"))}</textarea></label>
        <label class="field full"><span>What you did (one point per line)</span><textarea data-prop="bullets" rows="3">${escapeHtml((item.bullets || []).map((bullet) => bullet.text).join("\n"))}</textarea></label>
      </div>
      <div class="btn-row" style="margin-top: 8px"><button type="button" class="btn btn-danger btn-sm" data-remove-item="projects" data-index="${index}">Remove</button></div>
    </div>`,
    )
    .join("");
  const projects = `<div class="list" id="list-projects">${projectList || `<p class="muted small">No projects added yet.</p>`}</div>
    <div><button type="button" class="btn btn-secondary btn-sm" data-add-item="projects">Add project</button></div>`;

  const experienceList = profile.experience
    .map(
      (item, index) => `
    <div class="card card-tight" data-item="${index}" data-id="${escapeHtml(item.id)}">
      <div class="form-grid">
        <label class="field"><span>Role title</span><input type="text" data-prop="title" value="${escapeHtml(item.title || "")}" /></label>
        <label class="field"><span>Organization</span><input type="text" data-prop="organization" value="${escapeHtml(item.organization || "")}" /></label>
        <label class="field full"><span>One-line summary</span><input type="text" data-prop="summary" value="${escapeHtml(item.summary || item.oneLiner || "")}" /></label>
        <label class="field full"><span>Tech used (comma separated)</span><input type="text" data-prop="stack" value="${escapeHtml((item.stack || []).join(", "))}" /></label>
        <label class="field full"><span>What you did (one point per line)</span><textarea data-prop="bullets" rows="3">${escapeHtml((item.bullets || []).map((bullet) => bullet.text).join("\n"))}</textarea></label>
      </div>
      <div class="btn-row" style="margin-top: 8px"><button type="button" class="btn btn-danger btn-sm" data-remove-item="experience" data-index="${index}">Remove</button></div>
    </div>`,
    )
    .join("");
  const experience = `<div class="list" id="list-experience">${experienceList || `<p class="muted small">No experience or internships added yet.</p>`}</div>
    <div><button type="button" class="btn btn-secondary btn-sm" data-add-item="experience">Add experience</button></div>`;

  const links = `<div class="form-grid">
    ${field("LinkedIn", "links.linkedin", profile.links.linkedin, { type: "url", placeholder: "https://linkedin.com/in/..." })}
    ${field("GitHub", "links.github", profile.links.github, { type: "url", placeholder: "https://github.com/..." })}
    ${field("Portfolio or website", "links.portfolio", profile.links.portfolio, { type: "url", placeholder: "https://..." })}
  </div>`;

  const preferences = `<div class="form-grid">
    <label class="field"><span>Roles you want</span><input type="text" data-pref="roleFamilies" value="${escapeHtml((profile.preferences.roleFamilies || []).join(", "))}" placeholder="Software Engineer, ML Engineer" /><small>Separate roles with a comma.</small></label>
    <label class="field"><span>Places you want</span><input type="text" data-pref="locations" value="${escapeHtml((profile.preferences.locations || []).join(", "))}" placeholder="Bengaluru, Remote from India" /></label>
    <label class="field"><span>Lowest pay you will accept</span><input type="number" min="0" data-pref="payAmount" value="${pay ? pay.amount : ""}" placeholder="Leave empty for no limit" /></label>
    <label class="field"><span>Pay per</span>
      <select data-pref="payBasis">${BASES.map((basis) => `<option value="${basis}" ${pay?.basis === basis ? "selected" : ""}>${basis === "annual" ? "Year" : basis === "monthly" ? "Month" : "Total"}</option>`).join("")}</select>
    </label>
    <label class="field"><span>Currency</span>
      <select data-pref="payCurrency">${CURRENCIES.map((currency) => `<option value="${currency}" ${pay?.currency === currency ? "selected" : ""}>${currency}</option>`).join("")}</select>
    </label>
    <div class="field">
      <span>Working style</span>
      <label class="check"><input type="checkbox" data-pref="remoteFromIndia" ${profile.preferences.remoteFromIndia !== false ? "checked" : ""} /><span>Open to remote roles</span></label>
      <label class="check"><input type="checkbox" data-pref="relocation" ${profile.preferences.relocation !== false ? "checked" : ""} /><span>Open to moving city or country</span></label>
    </div>
    <div class="field full">
      <span>Employment type (pick one or more)</span>
      <div class="check-grid">
        ${EMPLOYMENT_TYPES.map(
          ([value, label]) =>
            `<label class="check"><input type="checkbox" data-pref-employment="${value}" ${(profile.preferences.employmentTypes || []).includes(value) ? "checked" : ""} /><span>${label}</span></label>`,
        ).join("")}
      </div>
      <small>Leave all empty to allow any type.</small>
    </div>
    <label class="field full">
      <span>Experience a job can ask for: <strong data-years-label>${escapeHtml(yearsLabelText(profile.preferences.maxYearsExperience ?? 0))}</strong></span>
      <input type="range" data-pref="maxYearsExperience" min="0" max="10" step="1" value="${Math.min(10, Math.max(0, Number(profile.preferences.maxYearsExperience) || 0))}" />
      <small>Pick 0 if you are a fresher. Jobs that ask for more years get a lower score.</small>
    </label>
    <label class="field"><span>Graduation year</span><input type="text" data-pref="batchYear" value="${escapeHtml(profile.preferences.batchYear || "")}" placeholder="2027" /></label>
    <label class="field"><span>Notice period</span><input type="text" data-pref="noticePeriod" value="${escapeHtml(profile.preferences.noticePeriod || "")}" placeholder="30 days" /></label>
    <label class="field full"><span>Companies to avoid</span><input type="text" data-pref="blacklistCompanies" value="${escapeHtml((profile.preferences.blacklistCompanies || []).join(", "))}" placeholder="Company A, Company B" /></label>
    <label class="field"><span>Words you want in a job</span><input type="text" data-pref="mustHaveKeywords" value="${escapeHtml((profile.preferences.mustHaveKeywords || []).join(", "))}" placeholder="Python, backend" /></label>
    <label class="field"><span>Words you do not want</span><input type="text" data-pref="avoidKeywords" value="${escapeHtml((profile.preferences.avoidKeywords || []).join(", "))}" placeholder="Sales, support" /></label>
  </div>`;

  root.innerHTML = `
    <div class="stack">
      <div id="profile-optimizer"></div>
      <div class="row-between">
        <div class="small muted">Changes are saved only when you press Save profile.</div>
        <button type="button" class="btn btn-primary" data-save-profile>Save profile</button>
      </div>
      ${sectionDetails("Basics", [profile.identity.fullName, profile.identity.email].filter(Boolean).join(" · ") || "Name and contact", basics)}
      ${sectionDetails("Education", profile.education.length ? `${profile.education.length} entr${profile.education.length === 1 ? "y" : "ies"}` : "Not added", education)}
      ${sectionDetails("Skills", profile.skills.length ? `${profile.skills.length} skills` : "Not added", skills)}
      ${sectionDetails("Projects", profile.projects.length ? `${profile.projects.length} project${profile.projects.length === 1 ? "" : "s"}` : "Not added", projects)}
      ${sectionDetails("Experience", profile.experience.length ? `${profile.experience.length} entr${profile.experience.length === 1 ? "y" : "ies"}` : "Not added", experience)}
      ${sectionDetails("Links", [profile.links.linkedin, profile.links.github].filter(Boolean).length ? "Added" : "Not added", links)}
      ${sectionDetails("Preferences", "Roles, places, pay", preferences)}
      <div class="row-between">
        <span class="small muted">Your current facts are never overwritten by an upload.</span>
        <button type="button" class="btn btn-primary" data-save-profile>Save profile</button>
      </div>
    </div>
  `;

  root.querySelectorAll("[data-section]").forEach((details) => {
    details.addEventListener("toggle", () => {
      if (details.open) openSections.add(details.dataset.section);
      else openSections.delete(details.dataset.section);
    });
  });
  const yearsInput = root.querySelector('[data-pref="maxYearsExperience"]');
  const yearsLabel = root.querySelector("[data-years-label]");
  if (yearsInput && yearsLabel) {
    yearsInput.addEventListener("input", () => {
      yearsLabel.textContent = yearsLabelText(yearsInput.value);
    });
  }
  root.querySelectorAll("[data-save-profile]").forEach((button) =>
    button.addEventListener("click", async () => {
      collectDraft(root, draft);
      try {
        validateStructuredProfile(draft);
      } catch (error) {
        toast(`Please check your profile: ${error.message}`, { error: true });
        return;
      }
      const buttons = root.querySelectorAll("[data-save-profile]");
      buttons.forEach((node) => {
        node.disabled = true;
        node.textContent = "Saving...";
      });
      try {
        await saveProfile(draft);
        draft = null;
        ctxRerender();
      } catch (error) {
        toast(error.message, { error: true });
        buttons.forEach((node) => {
          node.disabled = false;
          node.textContent = "Save profile";
        });
      }
    }),
  );
  root.querySelectorAll("[data-add-item]").forEach((button) =>
    button.addEventListener("click", () => {
      collectDraft(root, draft);
      const kind = button.dataset.addItem;
      if (kind === "education")
        draft.education.push({
          degree: "",
          institution: "",
          university: "",
          graduationYear: "",
          score: "",
        });
      else if (kind === "skills")
        draft.skills.push({
          id: mkId("skill"),
          name: "",
          group: "General",
          proficiency: "unspecified",
        });
      else if (kind === "projects")
        draft.projects.push({
          id: mkId("proj"),
          name: "",
          oneLiner: "",
          summary: "",
          stack: [],
          tags: [],
          metrics: [],
          links: [],
          bullets: [],
        });
      else
        draft.experience.push({
          id: mkId("exp"),
          name: "",
          organization: "",
          title: "",
          oneLiner: "",
          summary: "",
          stack: [],
          tags: [],
          metrics: [],
          links: [],
          bullets: [],
        });
      openSections.add(kind[0].toUpperCase() + kind.slice(1));
      ctxRerender();
    }),
  );
  root.querySelectorAll("[data-remove-item]").forEach((button) =>
    button.addEventListener("click", () => {
      collectDraft(root, draft);
      const kind = button.dataset.removeItem;
      const index = Number(button.dataset.index);
      draft[kind].splice(index, 1);
      ctxRerender();
    }),
  );
}

let ctxRerender = () => {};

function renderResumes(root, ctx) {
  const data = store.data;
  const apps = data.applications || [];
  const resumes = store.resumes || [];
  const defaultId = (data.profile || {}).activeResumeId || "";
  const variants = data.resumeVariants || data.tailoredResumes || [];
  const families = ["SDE", "ML", "Data"];
  root.innerHTML = `
    <div class="stack">
      <div class="row-between">
        <div>
          <h3>Resume versions</h3>
          <p class="muted small">Keep one resume per role type. The agent picks the best match.</p>
        </div>
        <button type="button" class="btn btn-primary btn-sm" id="resume-upload-another">Upload resume</button>
      </div>
      ${
        resumes.length
          ? resumes
              .map((resume) => {
                const used = apps.filter((app) => app.resumeId === resume.id);
                const good = used.filter((app) =>
                  [
                    "replied",
                    "received",
                    "acknowledged",
                    "assessment",
                    "interview",
                    "offer",
                  ].includes(
                    String(app.stage || app.state || "").toLowerCase(),
                  ),
                ).length;
                const winRate = used.length
                  ? `${Math.round((good / used.length) * 100)}%`
                  : "-";
                const name = resume.name || resume.originalName || "Resume";
                const isDefault = resume.id === defaultId;
                return `<article class="resume-item">
                  <div class="grow">
                    <strong>${escapeHtml(name)}</strong>
                    <div class="small muted">${escapeHtml(resume.roleFamily || guessResumeFamily(name))} · Added ${escapeHtml(formatDate(resume.uploadedAt || resume.addedAt))} · Used ${used.length} time${used.length === 1 ? "" : "s"} · Replies ${winRate}</div>
                  </div>
                  <div class="btn-row">
                    ${isDefault ? `<span class="badge badge-green">Default</span>` : `<button type="button" class="btn btn-secondary btn-sm" data-resume-default="${escapeHtml(resume.id)}">Set as default</button>`}
                    <a class="btn btn-secondary btn-sm" href="/api/resumes/${encodeURIComponent(resume.id)}" target="_blank" rel="noopener">Preview</a>
                    <a class="btn btn-secondary btn-sm" href="/api/resumes/${encodeURIComponent(resume.id)}" download>Download</a>
                    <button type="button" class="btn btn-secondary btn-sm" data-resume-read="${escapeHtml(resume.id)}">Read again</button>
                    <button type="button" class="btn btn-danger btn-sm" data-resume-delete="${escapeHtml(resume.id)}">Remove</button>
                  </div>
                </article>`;
              })
              .join("")
          : `<div class="empty">
              <strong>No resume uploaded yet</strong>
              <span class="small">Upload a PDF or Word file. Northstar fills in your profile from it.</span>
              <button type="button" class="btn btn-primary btn-sm" id="resume-upload-empty">Upload resume</button>
            </div>`
      }

      <section class="card card-tight">
        <h3 style="margin-bottom: 8px">Ready-made resumes from your profile</h3>
        <p class="muted small" style="margin-bottom: 8px">Built only from facts you saved in your profile.</p>
        <div class="btn-row">
          ${families
            .map(
              (family) => `
            <button type="button" class="btn btn-secondary btn-sm" data-export-variant="${family.toLowerCase()}" data-export-format="pdf">${family} PDF</button>
            <button type="button" class="btn btn-secondary btn-sm" data-export-variant="${family.toLowerCase()}" data-export-format="docx">${family} Word</button>`,
            )
            .join("")}
        </div>
      </section>

      <section class="card card-tight">
        <h3 style="margin-bottom: 8px">Tailored versions</h3>
        ${
          variants.length
            ? `<div class="list">${variants
                .map((variant) => {
                  const job = (data.jobs || []).find(
                    (item) => item.id === (variant.jobId || variant.forJobId),
                  );
                  return `<div class="resume-item">
                    <div class="grow">
                      <strong>${escapeHtml(variant.name || variant.family || "Tailored resume")}</strong>
                      <div class="small muted">${escapeHtml(job ? `${job.title || "Role"} · ${job.company || ""}` : variant.jobTitle || "General")} · ${escapeHtml(formatDate(variant.createdAt || variant.updatedAt))}</div>
                    </div>
                    <span class="badge">From confirmed facts</span>
                  </div>`;
                })
                .join("")}</div>`
            : `<p class="muted small">No tailored versions yet. One is made when a job's best-fit resume scores below your match line.</p>`
        }
      </section>
    </div>
  `;
  root
    .querySelectorAll("#resume-upload-another, #resume-upload-empty")
    .forEach((button) =>
      button.addEventListener("click", () =>
        openResumePicker({
          onSaved: () => {
            draft = null;
            ctx.rerender();
          },
        }),
      ),
    );
  root.querySelectorAll("[data-resume-default]").forEach((button) =>
    button.addEventListener("click", async () => {
      const id = button.dataset.resumeDefault;
      try {
        await saveData((current) => {
          current.profile = current.profile || {};
          current.profile.activeResumeId = id;
          const resume = (store.resumes || []).find((item) => item.id === id);
          current.profile.resume = resume
            ? resume.name || resume.originalName
            : current.profile.resume;
        });
        toast("Default resume updated");
        ctx.rerender();
      } catch (error) {
        toast(error.message, { error: true });
      }
    }),
  );
  root.querySelectorAll("[data-resume-read]").forEach((button) =>
    button.addEventListener("click", async () => {
      const id = button.dataset.resumeRead;
      const resume = (store.resumes || []).find((item) => item.id === id);
      if (!resume) return;
      button.disabled = true;
      try {
        await startResumeReview({
          resumeId: id,
          name: resume.name || resume.originalName || "Resume",
          onSaved: async () => {
            await refreshFromServer();
            ctx.rerender();
          },
        });
      } finally {
        button.disabled = false;
      }
    }),
  );
  root.querySelectorAll("[data-resume-delete]").forEach((button) =>
    button.addEventListener("click", async () => {
      const id = button.dataset.resumeDelete;
      if (!window.confirm("Remove this resume file from this computer?"))
        return;
      button.disabled = true;
      try {
        await apiJson(`/api/resumes/${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
        if ((store.data.profile || {}).activeResumeId === id) {
          await saveData((current) => {
            current.profile.activeResumeId = "";
            current.profile.resume = "";
          });
        }
        await refreshResumes();
        toast("Resume removed");
        ctx.rerender();
      } catch (error) {
        toast(error.message, { error: true });
        button.disabled = false;
      }
    }),
  );
  root.querySelectorAll("[data-export-variant]").forEach((button) =>
    button.addEventListener("click", async () => {
      const variant = button.dataset.exportVariant;
      const format = button.dataset.exportFormat;
      button.disabled = true;
      try {
        await downloadFrom(
          `/api/profile/resume.${format}`,
          {
            method: "POST",
            body: JSON.stringify({ variant }),
          },
          `northstar-${variant}-resume.${format}`,
        );
        toast(`${variant.toUpperCase()} resume downloaded`);
      } catch (error) {
        toast(error.message, { error: true });
      } finally {
        button.disabled = false;
      }
    }),
  );
}

function renderAnswers(root, ctx) {
  const answers = store.answers || [];
  root.innerHTML = `
    <div class="stack">
      <section class="card card-tight">
        <h3 style="margin-bottom: 8px">Saved answers</h3>
        <p class="muted small" style="margin-bottom: 12px">These answers are reused on application forms. Edit any answer and press Save.</p>
        <div class="form-grid">
          <label class="field"><span>Question</span><input type="text" id="answer-new-question" maxlength="500" placeholder="What is your notice period?" /></label>
          <label class="field"><span>Answer</span><input type="text" id="answer-new-answer" maxlength="2000" placeholder="30 days" /></label>
          <div class="field full"><button type="button" class="btn btn-secondary btn-sm" id="answer-add">Add answer</button></div>
        </div>
      </section>
      ${
        answers.length
          ? answers
              .map(
                (entry) => `
        <article class="answer-item" data-answer-id="${escapeHtml(entry.id)}">
          <div class="row-between">
            <strong>${escapeHtml(entry.label || entry.question || "Answer")}</strong>
            <span class="badge">${escapeHtml(entry.scope || "global")}${entry.company ? `: ${escapeHtml(entry.company)}` : ""}</span>
          </div>
          <textarea data-answer-text rows="2" maxlength="4000">${escapeHtml(entry.answer || "")}</textarea>
          <div class="btn-row">
            <button type="button" class="btn btn-primary btn-sm" data-answer-save>Save</button>
            <button type="button" class="btn btn-danger btn-sm" data-answer-delete>Delete</button>
          </div>
        </article>`,
              )
              .join("")
          : `<div class="empty"><strong>No saved answers yet</strong><span class="small">Answers are added when you respond to a help question or fill one in here.</span></div>`
      }
    </div>
  `;
  root.querySelector("#answer-add").addEventListener("click", async () => {
    const question = root.querySelector("#answer-new-question").value.trim();
    const answer = root.querySelector("#answer-new-answer").value.trim();
    if (!question || !answer) {
      toast("Type both a question and an answer.", { error: true });
      return;
    }
    try {
      await apiJson("/api/answer-bank", {
        method: "POST",
        body: JSON.stringify({ question, answer, scope: "global" }),
      });
      await refreshAnswers();
      toast("Answer saved");
      ctx.rerender();
    } catch (error) {
      toast(error.message, { error: true });
    }
  });
  root.querySelectorAll("[data-answer-id]").forEach((item) => {
    const id = item.dataset.answerId;
    item
      .querySelector("[data-answer-save]")
      .addEventListener("click", async () => {
        const answer = item.querySelector("[data-answer-text]").value.trim();
        if (!answer) {
          toast("Type an answer first.", { error: true });
          return;
        }
        try {
          await apiJson(`/api/answer-bank/${encodeURIComponent(id)}`, {
            method: "PUT",
            body: JSON.stringify({ answer }),
          });
          await refreshAnswers();
          toast("Answer updated");
          ctx.rerender();
        } catch (error) {
          toast(error.message, { error: true });
        }
      });
    item
      .querySelector("[data-answer-delete]")
      .addEventListener("click", async () => {
        if (!window.confirm("Delete this saved answer?")) return;
        try {
          await apiJson(`/api/answer-bank/${encodeURIComponent(id)}`, {
            method: "DELETE",
          });
          await refreshAnswers();
          toast("Answer deleted");
          ctx.rerender();
        } catch (error) {
          toast(error.message, { error: true });
        }
      });
  });
}

export function invalidateProfileDraft() {
  draft = null;
}

export function renderProfile(root, ctx) {
  ctxRerender = ctx.rerender;
  if (!draft) cloneDraft();
  const profile = store.data.structuredProfile;
  let percent = 0;
  let checks = [];
  try {
    const completeness = checkResumeCompleteness(profile);
    percent = completeness.percent;
    checks = completeness.checks || [];
  } catch {
    percent = 0;
  }
  const tab = view.tab;
  root.innerHTML = `
    <div class="stack">
      <section class="card" id="profile-top">
        <div class="row-between">
          <div class="grow">
            <div class="eyebrow">Profile completeness</div>
            <div class="row" style="margin-bottom: 6px">
              <strong>${percent}% ready</strong>
              <span class="small muted">${checks.filter((item) => item.pass).length} of ${checks.length} sections done</span>
            </div>
            <div class="progress" role="progressbar" aria-valuenow="${percent}" aria-valuemin="0" aria-valuemax="100" aria-label="Profile completeness"><span style="width: ${percent}%"></span></div>
          </div>
          <button type="button" class="btn btn-primary" id="profile-upload-resume">
            <svg class="icon" aria-hidden="true"><use href="#i-upload"></use></svg>
            Upload resume to auto-fill
          </button>
        </div>
      </section>
      <div class="tabs" role="tablist" aria-label="Profile sections">
        <button type="button" class="tab" role="tab" data-profile-tab="overview" aria-selected="${tab === "overview"}">Profile</button>
        <button type="button" class="tab" role="tab" data-profile-tab="resumes" aria-selected="${tab === "resumes"}">Resumes (${(store.resumes || []).length})</button>
        <button type="button" class="tab" role="tab" data-profile-tab="answers" aria-selected="${tab === "answers"}">Answers (${(store.answers || []).length})</button>
      </div>
      <div id="profile-tab-body"></div>
    </div>
  `;
  root.querySelector("#profile-upload-resume").addEventListener("click", () =>
    openResumePicker({
      onSaved: () => {
        draft = null;
        ctx.rerender();
      },
    }),
  );
  root.querySelectorAll("[data-profile-tab]").forEach((button) =>
    button.addEventListener("click", () => {
      view.tab = button.dataset.profileTab;
      if (view.tab === "overview") draft = cloneDraft();
      ctx.rerender();
    }),
  );
  const body = root.querySelector("#profile-tab-body");
  if (tab === "resumes") renderResumes(body, ctx);
  else if (tab === "answers") renderAnswers(body, ctx);
  else {
    renderOverview(body);
    loadOptimizer(body);
  }
}

async function loadOptimizer(container) {
  const box = container?.querySelector?.("#profile-optimizer");
  if (!box) return;
  try {
    const result = await apiJson("/api/profile/optimize");
    const issues = result.issues || [];
    box.innerHTML = `<section class="card stack-sm" id="profile-optimizer-card">
      <div class="card-head">
        <div>
          <h2>Profile optimizer</h2>
          <p class="muted small">Quick fixes from your saved profile and ${Number(result.jobCount) || 0} saved job${Number(result.jobCount) === 1 ? "" : "s"}. Nothing changes until you edit and save.</p>
        </div>
        <span class="badge ${Number(result.score) >= 80 ? "badge-green" : Number(result.score) >= 50 ? "badge-amber" : ""}">Score ${Number(result.score) || 0}/100</span>
      </div>
      <div class="row">
        <span class="badge">Link coverage ${Number(result.keywordCoverage?.percent) || 0}%</span>
        ${(result.unevidencedSkills || []).length ? `<span class="badge badge-amber">${result.unevidencedSkills.length} skill${result.unevidencedSkills.length === 1 ? "" : "s"} without proof</span>` : ""}
        ${(result.missingKeywords || []).length ? `<span class="badge badge-amber">${result.missingKeywords.length} job keyword${result.missingKeywords.length === 1 ? "" : "s"} missing</span>` : ""}
      </div>
      ${issues.length ? `<ul class="checklist-bullets small">${issues.map((issue) => `<li><strong>${escapeHtml(issue.area)}</strong> (${escapeHtml(issue.severity)}): ${escapeHtml(issue.message)}</li>`).join("")}</ul>` : `<p class="small muted" style="margin:0">Your profile looks complete. Keep projects and numbers up to date.</p>`}
      ${(result.missingKeywords || []).length ? `<div class="small muted">Job keywords to add (only if true): ${result.missingKeywords.map((item) => `${escapeHtml(item.name)} (${Number(item.jobs) || 0})`).join(", ")}</div>` : ""}
    </section>`;
  } catch {
    box.innerHTML = "";
  }
}

export async function ensureResumeData() {
  await Promise.all([refreshResumes(), refreshAnswers()]);
  void saveProfile;
}
