import "./onboarding.js";
import "./connectors-panel.js";
import "./agent-panel.js";
import "./digest-panel.js";
import "./resume-panel.js";
import {
  checkResumeCompleteness,
  emptyStructuredProfile,
  generateCoverLetter,
  markProfileFieldEdited,
  selectResumeBullets,
} from "../profile.mjs";
import { escapeHtml, safeDataImageUrl } from "./api.js";
import { decodeGmailBody, parseJobAlert } from "../job-alerts.mjs";
import { parseBoardInput } from "../sources.mjs";
import { exportJobsCsv } from "../job-export.mjs";
import {
  applyPreferenceEdits,
  withPreferenceProvenance,
} from "../preferences.mjs";
import {
  createWorkspaceBackup,
  parseWorkspaceBackup,
} from "../workspace-backup.mjs";

const STORAGE_KEY = "northstar-job-workspace-v1";

const seedJobs = [
  {
    id: "demo-1",
    title: "Graduate Software Engineer",
    company: "Example Systems",
    role: "Software Engineering",
    location: "Bengaluru, India",
    compensation: "₹22–28 LPA total (example)",
    eligibility: "india",
    source: "Example posting",
    url: "",
    description:
      "Illustrative graduate role. Python, APIs, SQL, and production engineering fundamentals.",
    status: "new",
    score: 92,
    skills: "Python, APIs, SQL, backend",
    updatedAt: new Date().toISOString(),
    demo: true,
  },
  {
    id: "demo-2",
    title: "Junior ML Engineer",
    company: "Sample AI Labs",
    role: "AI / ML",
    location: "Remote from India",
    compensation: "USD pay not verified",
    eligibility: "unknown",
    source: "Example posting",
    url: "",
    description:
      "Illustrative role. Model evaluation, PyTorch, data pipelines, and inference services.",
    status: "new",
    score: 86,
    skills: "PyTorch, ML, FastAPI, evaluation",
    updatedAt: new Date().toISOString(),
    demo: true,
  },
  {
    id: "demo-3",
    title: "Associate DevOps Engineer",
    company: "Demo Cloud Co.",
    role: "DevOps / SRE",
    location: "Dublin, Ireland",
    compensation: "€90,000+ (example; not verified)",
    eligibility: "sponsor",
    source: "Example posting",
    url: "",
    description:
      "Illustrative relocation role. The example assumes sponsorship; this is not a real vacancy.",
    status: "new",
    score: 78,
    skills: "Docker, Linux, CI/CD, observability",
    updatedAt: new Date().toISOString(),
    demo: true,
  },
];

const defaultProfile = {
  fullname: "",
  firstname: "",
  email: "",
  phone: "",
  city: "",
  country: "",
  linkedin: "",
  github: "",
  portfolio: "",
  degree: "",
  college: "",
  grad: "",
  cgpa: "",
  resume: "",
  roles: "",
  skills: "",
  experience: "",
  projects: "",
  remoteIndia: true,
  relocation: true,
  photo: "",
};
const defaultSettings = {
  scheduleEnabled: false,
  frequency: "daily",
  time: "08:00",
  timezone: "Asia/Kolkata",
  limit: 100,
  provider: "ollama",
  model: "",
  ollamaUrl: "http://127.0.0.1:11434",
  indiaTotal: 20,
  indiaBase: 15,
  indiaBaseTarget: 18,
  usd: 90000,
  eur: 90000,
  targetLocations: "India, remote from India, sponsored relocation",
  remoteIndia: true,
  relocation: true,
  sources: [],
  gmailAutoSync: false,
  freeJobSources: ["remotive", "arbeitnow", "weworkremotely", "hackernews"],
};

const suggestedModels = {
  ollama: ["llama3.1", "qwen2.5:7b", "gemma3:4b", "mistral:7b"],
  groq: [
    "llama-3.1-8b-instant",
    "llama-3.3-70b-versatile",
    "openai/gpt-oss-20b",
  ],
  openai: ["gpt-4o-mini", "gpt-4.1-mini", "gpt-4o"],
  anthropic: ["claude-3-5-haiku-latest", "claude-3-7-sonnet-latest"],
  gemini: ["gemini-2.0-flash", "gemini-2.5-flash", "gemini-2.5-pro"],
  openrouter: [
    "openai/gpt-4o-mini",
    "google/gemini-2.5-flash",
    "meta-llama/llama-3.3-70b-instruct",
  ],
  mistral: ["mistral-small-latest", "open-mistral-nemo", "codestral-latest"],
  cerebras: ["llama3.1-8b", "llama-3.3-70b", "qwen-3-32b"],
};
const providerModelOptions = {};

function selectedModel() {
  const select = document.getElementById("model-name");
  return select.value === "__custom__"
    ? document.getElementById("custom-model-name").value.trim()
    : select.value;
}

function updateModelOptions(preferred = "") {
  const provider = document.getElementById("model-provider").value;
  const select = document.getElementById("model-name");
  const customLabel = document.getElementById("custom-model-label");
  const customInput = document.getElementById("custom-model-name");
  const choices =
    providerModelOptions[provider] || suggestedModels[provider] || [];
  select.innerHTML = `<option value="">${provider === "none" ? "No model" : "Choose a suggested model"}</option>${choices.map((model) => `<option value="${escapeHtml(model)}">${escapeHtml(model)}</option>`).join("")}<option value="__custom__">Enter a custom model ID…</option>`;
  const custom = preferred && !choices.includes(preferred);
  select.value = custom ? "__custom__" : preferred || choices[0] || "";
  customLabel.hidden = select.value !== "__custom__";
  if (custom) customInput.value = preferred;
  else if (select.value !== "__custom__") customInput.value = "";
}

async function loadProviderModels() {
  const provider = document.getElementById("model-provider").value;
  if (provider === "none") return;
  const key = modelKeyMetadata.find(
    (item) => item.provider === provider && !item.disabled,
  );
  const params = new URLSearchParams({ provider });
  if (key) params.set("keyId", key.id);
  if (provider === "ollama")
    params.set("baseUrl", document.getElementById("ollama-url").value.trim());
  try {
    const response = await fetch(`/api/llm/models?${params}`);
    const result = await response.json();
    if (!response.ok || !Array.isArray(result.models) || !result.models.length)
      return;
    const selected = selectedModel();
    providerModelOptions[provider] = result.models;
    updateModelOptions(selected);
  } catch {
    // The provider's live catalog may be offline; keep its suggested choices available.
  }
}
let state = loadState();
let companyCatalog = null;
let companyCatalogLoading = false;
let modelKeyMetadata = [];
let localServiceAvailable = false;
let localSaveQueue = Promise.resolve();
let gmailAccessToken = null;
let gmailAccessExpiresAt = 0;
let gmailAccountEmail = "";
let googleIdentityLoading = null;
let gmailSyncTimer = null;
let gmailSyncRunning = false;
let appFilter = "all";
let reviewJobId = null;
let pendingResumeExtraction = null;
let toastTimer;

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    return {
      profile: { ...defaultProfile, ...(saved.profile || {}) },
      structuredProfile: saved.structuredProfile || null,
      profileRevision: saved.profileRevision || 0,
      coverLetterDrafts: saved.coverLetterDrafts || {},
      settings: withPreferenceProvenance(
        { ...defaultSettings, ...(saved.settings || {}) },
        Object.keys(saved.settings || {}),
      ),
      jobs: Array.isArray(saved.jobs)
        ? saved.jobs
        : seedJobs.map((x) => ({ ...x })),
      activity: Array.isArray(saved.activity) ? saved.activity : [],
      resumes: Array.isArray(saved.resumes) ? saved.resumes : [],
      jobResumeSelections: saved.jobResumeSelections || {},
      applications: Array.isArray(saved.applications) ? saved.applications : [],
      pendingEmailUpdates: Array.isArray(saved.pendingEmailUpdates)
        ? saved.pendingEmailUpdates
        : [],
      lastAgentSearch: saved.lastAgentSearch || null,
    };
  } catch {
    return {
      profile: { ...defaultProfile },
      structuredProfile: null,
      profileRevision: 0,
      coverLetterDrafts: {},
      settings: withPreferenceProvenance({ ...defaultSettings }, []),
      jobs: seedJobs.map((x) => ({ ...x })),
      activity: [],
      resumes: [],
      applications: [],
      pendingEmailUpdates: [],
      lastAgentSearch: null,
    };
  }
}
function persist() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  if (localServiceAvailable) {
    localSaveQueue = localSaveQueue
      .then(async () => {
        const response = await fetch("/api/data", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(state),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Local save failed");
        if (Array.isArray(result.jobs)) {
          state.jobs = result.jobs;
          state.structuredProfile =
            result.structuredProfile || state.structuredProfile;
          state.coverLetterDrafts =
            result.coverLetterDrafts || state.coverLetterDrafts || {};
          localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
          renderAll();
        }
      })
      .catch(() => {});
  }
  renderAll();
}
function initials(name) {
  return (
    (name || "YP")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0])
      .join("")
      .toUpperCase() || "YP"
  );
}
function scoreJob(job) {
  if (job.demo) return job.score;
  if (
    Number.isFinite(job.profileRelevance?.score) &&
    (job.profileRelevance.reasons || []).length
  )
    return job.profileRelevance.score;
  if (Number.isFinite(job.searchRank)) return job.searchRank;
  let score = 42;
  const role = (job.role || "").toLowerCase(),
    targets = state.profile.roles.toLowerCase();
  if (
    (role.includes("software") && /software|backend|engineer/.test(targets)) ||
    (role.includes("devops") && /devops/.test(targets)) ||
    (role.includes("ai") && /ai|machine/.test(targets)) ||
    (role.includes("genai") && /genai|llm/.test(targets))
  )
    score += 25;
  const skills = (state.profile.skills || "")
    .toLowerCase()
    .split(/[,;\n]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  const hay = `${job.title} ${job.description} ${job.skills}`.toLowerCase();
  const hits = skills.filter((s) => s.length > 2 && hay.includes(s)).length;
  score += Math.min(25, hits * 5);
  if (job.eligibility === "blocked") score = Math.min(score, 20);
  if (job.eligibility === "unknown") score = Math.min(score, 70);
  return Math.min(99, score);
}
function fitInfo(job) {
  const score = scoreJob(job);
  if (job.eligibility === "blocked")
    return { label: "Not eligible", cls: "fit-blocked", score };
  if (job.eligibility === "unknown")
    return { label: "Check eligibility", cls: "fit-check", score };
  if (score >= 80) return { label: "Strong fit", cls: "fit-strong", score };
  return { label: "Review fit", cls: "fit-review", score };
}
function eligibilityLabel(value) {
  return (
    {
      india: "India eligible",
      remote: "Remote from India",
      sponsor: "Sponsorship stated",
      blocked: "Local authorization only",
      unknown: "Not verified",
    }[value] || "Not verified"
  );
}
function supportedApplyUrl(value) {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      (([
        "boards.greenhouse.io",
        "job-boards.greenhouse.io",
        "boards.eu.greenhouse.io",
      ].includes(url.hostname) &&
        /\/jobs\/\d+/i.test(url.pathname)) ||
        (["jobs.lever.co", "jobs.eu.lever.co"].includes(url.hostname) &&
          /^\/[^/]+\/[^/?#]+/.test(url.pathname)) ||
        (url.hostname === "jobs.ashbyhq.com" &&
          /^\/[^/]+\/[0-9a-f-]{36}(?:\/application)?\/?$/i.test(url.pathname)))
    );
  } catch {
    return false;
  }
}
function statusLabel(value) {
  return (
    {
      new: "New",
      saved: "Saved",
      review: "Needs review",
      applied: "Applied",
      interview: "Interview",
      rejected: "Closed",
      offer: "Offer",
    }[value] || "New"
  );
}
function addActivity(message) {
  state.activity.unshift({ message, at: new Date().toISOString() });
  state.activity = state.activity.slice(0, 12);
}
function showToast(message) {
  const el = document.getElementById("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}
function go(view) {
  document
    .querySelectorAll(".page")
    .forEach((x) => x.classList.remove("active-page"));
  document.getElementById(`page-${view}`)?.classList.add("active-page");
  document
    .querySelectorAll(".nav-item")
    .forEach((x) => x.classList.toggle("active", x.dataset.view === view));
  document.getElementById("crumb-title").textContent =
    {
      overview: "Overview",
      jobs: "Job matches",
      applications: "Applications",
      profile: "My profile",
      settings: "Settings",
    }[view] || "Overview";
  if (view === "profile") populateProfile();
  if (view === "settings") populateSettings();
  renderAll();
  window.scrollTo({ top: 0, behavior: "smooth" });
}
function populateProfile() {
  Object.entries(state.profile).forEach(([key, value]) => {
    const el = document.getElementById(`profile-${key}`);
    if (el && el.type !== "checkbox" && key !== "photo") el.value = value;
  });
  document.getElementById("profile-remote-india").checked =
    state.settings.remoteIndia !== false;
  document.getElementById("profile-relocation").checked =
    state.settings.relocation !== false;
  renderResumeLibrary();
  updatePhoto();
}
function readProfileForm() {
  const keys = [
    "fullname",
    "firstname",
    "email",
    "phone",
    "city",
    "country",
    "linkedin",
    "github",
    "portfolio",
    "degree",
    "college",
    "grad",
    "cgpa",
    "resume",
    "roles",
    "skills",
    "experience",
    "projects",
  ];
  keys.forEach((k) => {
    const el = document.getElementById(`profile-${k}`);
    if (el) {
      const value = el.value.trim();
      if (value !== state.profile[k])
        state.profile = markProfileFieldEdited(state.profile, k, value);
      else state.profile[k] = value;
    }
  });
  state.profile.remoteIndia = document.getElementById(
    "profile-remote-india",
  ).checked;
  state.profile.relocation =
    document.getElementById("profile-relocation").checked;
  state.settings = applyPreferenceEdits(state.settings, {
    remoteIndia: state.profile.remoteIndia,
    relocation: state.profile.relocation,
  });
}
function getStructuredProfile() {
  state.structuredProfile ||= emptyStructuredProfile();
  return state.structuredProfile;
}
function syncLegacyProfileFacts() {
  const profile = getStructuredProfile();
  const legacy = state.profile;
  profile.identity = {
    ...profile.identity,
    fullName: legacy.fullname,
    email: legacy.email,
    phone: legacy.phone,
    city: legacy.city,
    country: legacy.country,
  };
  profile.links = {
    github: legacy.github,
    linkedin: legacy.linkedin,
    portfolio: legacy.portfolio,
  };
  if (legacy.degree || legacy.college) {
    const education = {
      id: "legacy-education",
      degree: legacy.degree,
      institution: legacy.college,
      university: "",
      graduationYear: legacy.grad,
      score: legacy.cgpa,
    };
    profile.education = [
      education,
      ...profile.education.filter((item) => item.id !== "legacy-education"),
    ];
  } else
    profile.education = profile.education.filter(
      (item) => item.id !== "legacy-education",
    );
  const legacySkills = legacy.skills
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
    .map((name, index) => ({
      id: `legacy-skill-${index + 1}`,
      name,
      group: "Unspecified",
      proficiency: "unspecified",
    }));
  profile.skills = [
    ...profile.skills.filter((item) => !item.id?.startsWith("legacy-skill-")),
    ...legacySkills,
  ];
  profile.preferences.roleFamilies = legacy.roles
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  profile.preferences.remoteFromIndia = legacy.remoteIndia;
  profile.preferences.relocation = legacy.relocation;
  profile.preferences.batchYear = legacy.grad;
  for (const [legacyKey, structuredKey] of [
    ["fullname", "identity.fullName"],
    ["email", "identity.email"],
    ["phone", "identity.phone"],
    ["city", "identity.city"],
    ["country", "identity.country"],
    ["github", "links.github"],
    ["linkedin", "links.linkedin"],
    ["portfolio", "links.portfolio"],
    ["degree", "education.degree"],
    ["college", "education.institution"],
    ["grad", "education.graduationYear"],
    ["cgpa", "education.score"],
  ]) {
    delete profile.factSources[structuredKey];
    const source = legacy.factProvenance?.[legacyKey];
    if (source)
      profile.factSources[structuredKey] = {
        type:
          source.sourceType === "resume"
            ? "resume"
            : source.sourceType === "url"
              ? "source_url"
              : "user",
        confirmedAt: source.confirmedAt,
        reference: source.resumeName || source.sourceExcerpt || "",
      };
  }
  return profile;
}
function ensureStructuredProfilePanel() {
  const page = document.getElementById("page-profile");
  if (!page || document.getElementById("structured-profile-panel")) return;
  const panel = document.createElement("section");
  panel.id = "structured-profile-panel";
  panel.className = "panel form-panel structured-profile-panel";
  panel.innerHTML = `<div class="form-section-heading"><div class="section-symbol">✦</div><div><h2>Evidence library</h2><p>Save only facts you can support. Resume previews select existing facts and never rewrite them.</p></div></div><div class="button-row structured-actions"><button class="button button-outline" data-add-profile-fact="skill">Add skill</button><button class="button button-outline" data-add-profile-fact="project">Add project</button><button class="button button-outline" data-add-profile-fact="experience">Add experience</button><button class="button button-outline" data-add-profile-fact="achievement">Add achievement</button><button class="button button-outline" data-add-profile-fact="authorization">Add work authorization</button><label>Resume emphasis<select id="resume-variant"><option value="sde">Software / DevOps</option><option value="ml">AI / ML</option></select></label><label>Tailor for job<select id="resume-job"><option value="">Manual tags / no job</option></select></label><label>Optional job tags<input id="resume-keywords" placeholder="backend, APIs, computer-vision"></label><label>Resume version for selected job<select id="resume-version-for-job"><option value="">Use default resume</option></select></label><button class="button button-outline" id="save-job-resume">Save job resume choice</button><button class="button button-secondary" id="preview-resume">Preview</button><button class="button button-outline" id="profile-history">Restore version</button><button class="button button-primary" id="save-structured-profile">Save evidence</button></div><div class="preference-grid"><label>Preferred locations<input id="structured-locations" maxlength="2000" placeholder="India, remote from India, sponsored relocation"></label><label>Must-have keywords<input id="structured-must-have" maxlength="2000" placeholder="Comma-separated"></label><label>Avoid keywords<input id="structured-avoid" maxlength="2000" placeholder="Comma-separated"></label><label>Company blacklist<input id="structured-blacklist" maxlength="2000" placeholder="Comma-separated"></label><label>Minimum compensation amount<input id="structured-minimum-pay" type="number" min="0" step="any" placeholder="Optional"></label><label>Currency and pay basis<select id="structured-pay-currency"><option>INR</option><option>USD</option><option>EUR</option><option>GBP</option><option>CAD</option><option>AUD</option></select><select id="structured-pay-basis"><option value="annual">Annual</option><option value="monthly">Monthly</option><option value="total">Total compensation</option></select></label></div><label class="notice-period-field">Notice period<input id="structured-notice-period" maxlength="120" placeholder="Leave blank if not confirmed"></label><div id="profile-readiness"></div><div id="structured-profile-list"></div><div class="cover-letter-tools"><label>Cover letter job<select id="cover-letter-job"><option value="">Choose a saved job</option></select></label><button class="button button-secondary" id="generate-cover-letter">Generate draft</button><button class="button button-outline" id="save-cover-letter">Save edited draft</button><textarea id="cover-letter-draft" maxlength="3000" rows="7" placeholder="Generated drafts remain editable and are not sent automatically."></textarea></div><div id="structured-resume-preview" class="structured-resume-preview" hidden aria-live="polite"></div>`;
  page.insertBefore(panel, page.querySelector(".settings-layout"));
  panel.addEventListener("click", (event) => {
    const addButton = event.target.closest("[data-add-profile-fact]");
    if (addButton) addStructuredFact(addButton.dataset.addProfileFact);
    const removeButton = event.target.closest("[data-remove-profile-fact]");
    if (removeButton)
      removeStructuredFact(
        removeButton.dataset.removeProfileFact,
        removeButton.dataset.id,
      );
    const editButton = event.target.closest("[data-edit-profile-fact]");
    if (editButton)
      editStructuredFact(
        editButton.dataset.editProfileFact,
        editButton.dataset.id,
      );
    if (event.target.closest("#save-structured-profile"))
      saveStructuredProfile();
    if (event.target.closest("#preview-resume"))
      renderStructuredResumePreview();
    if (event.target.closest("#profile-history"))
      restoreStructuredProfileRevision();
    const downloadButton = event.target.closest("[data-download-resume]");
    if (downloadButton)
      downloadStructuredResume(downloadButton.dataset.downloadResume);
    if (event.target.closest("#save-job-resume")) {
      const jobId = document.getElementById("resume-job").value;
      if (!jobId)
        return showToast("Choose the job this resume version is for.");
      const resumeId = document.getElementById("resume-version-for-job").value;
      state.jobResumeSelections ||= {};
      if (resumeId) state.jobResumeSelections[jobId] = resumeId;
      else delete state.jobResumeSelections[jobId];
      persist();
      showToast("Resume choice saved for this job");
    }
    if (event.target.closest("#generate-cover-letter"))
      createCoverLetterDraft();
    if (event.target.closest("#save-cover-letter")) saveCoverLetterDraft();
  });
  panel.addEventListener("change", (event) => {
    if (event.target.id === "resume-job") {
      const version = document.getElementById("resume-version-for-job");
      if (version)
        version.value = state.jobResumeSelections?.[event.target.value] || "";
      const job = state.jobs.find((item) => item.id === event.target.value);
      if (job?.skills)
        document.getElementById("resume-keywords").value = job.skills;
    }
    if (event.target.id === "cover-letter-job")
      document.getElementById("cover-letter-draft").value =
        state.coverLetterDrafts[event.target.value]?.text || "";
  });
  renderStructuredProfileEditor();
}
function addStructuredFact(kind) {
  const profile = syncLegacyProfileFacts();
  const id = crypto.randomUUID();
  const confirmedAt = new Date().toISOString();
  if (kind === "skill") {
    const name = prompt("Skill name (use a skill you can discuss):")?.trim();
    if (!name) return;
    const group =
      prompt("Skill group (for example, programming, cloud, or ML):")?.trim() ||
      "Unspecified";
    const levels = [
      "beginner",
      "intermediate",
      "advanced",
      "expert",
      "unspecified",
    ];
    const answer =
      prompt(`Proficiency: ${levels.join(", ")}`, "unspecified")
        ?.trim()
        .toLowerCase() || "unspecified";
    if (!levels.includes(answer))
      return showToast(`Choose one: ${levels.join(", ")}`);
    profile.skills.push({ id, name, group, proficiency: answer });
  } else if (kind === "authorization") {
    const country = prompt("Country this answer applies to:")?.trim();
    if (!country) return;
    const authorizedAnswer = prompt(
      "Are you currently authorized to work there? Enter yes or no:",
    )
      ?.trim()
      .toLowerCase();
    const sponsorshipAnswer = prompt(
      "Would you need employer sponsorship? Enter yes or no:",
    )
      ?.trim()
      .toLowerCase();
    if (
      !["yes", "no"].includes(authorizedAnswer) ||
      !["yes", "no"].includes(sponsorshipAnswer)
    )
      return showToast("Enter yes or no for both authorization questions.");
    const details = prompt("Additional details (optional):")?.trim() || "";
    profile.workAuthorizationAnswers.push({
      id,
      country,
      authorized: authorizedAnswer === "yes",
      requiresSponsorship: sponsorshipAnswer === "yes",
      details,
    });
  } else if (kind === "achievement") {
    const name = prompt("Achievement name (optional):")?.trim();
    if (!name) return;
    const evidence = prompt(
      "Evidence or description; leave blank if you cannot confirm it:",
    )?.trim();
    if (!evidence) return;
    profile.achievements.push({ id, name, evidence });
  } else {
    const name = prompt(
      kind === "project" ? "Project name:" : "Role or internship title:",
    )?.trim();
    if (!name) return;
    const summary = prompt(
      "One-line description using only your confirmed facts:",
    )?.trim();
    if (!summary) return;
    const organization =
      kind === "experience"
        ? prompt(
            "Employer or lab name (leave blank if not provided):",
          )?.trim() || ""
        : "";
    const tags = (prompt("Search tags, separated by commas (optional):") || "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    const stack =
      kind === "project"
        ? (prompt("Technology stack (comma-separated, optional):") || "")
            .split(",")
            .map((value) => value.trim())
            .filter(Boolean)
        : [];
    const links =
      kind === "project"
        ? (
            prompt(
              "Project links (HTTP or HTTPS, comma-separated; optional):",
            ) || ""
          )
            .split(",")
            .map((value) => value.trim())
            .filter(Boolean)
        : [];
    const metrics =
      kind === "project"
        ? (
            prompt(
              "Verified metrics only (one per line; leave blank if none):",
            ) || ""
          )
            .split(/\r?\n/)
            .map((value) => value.trim())
            .filter(Boolean)
        : [];
    const bulletText =
      prompt("Evidence bullets, one per line. Leave blank if you have none:") ||
      "";
    const bullets = bulletText
      .split(/\r?\n/)
      .map((value) => value.trim())
      .filter(Boolean)
      .map((text, index) => ({
        id: `${id}-bullet-${index + 1}`,
        text,
        tags: [...tags],
      }));
    const item = { id, name, oneLiner: summary, tags, bullets };
    if (kind === "project") Object.assign(item, { stack, links, metrics });
    if (kind === "experience") item.organization = organization;
    profile[kind === "project" ? "projects" : "experience"].push(item);
  }
  profile.factSources[id] = { type: "user", confirmedAt };
  renderStructuredProfileEditor();
  saveStructuredProfile();
}
function removeStructuredFact(section, id) {
  if (!confirm("Remove this item from your profile?")) return;
  const profile = syncLegacyProfileFacts();
  const key =
    section === "authorization" ? "workAuthorizationAnswers" : section;
  profile[key] = profile[key].filter((item) => item.id !== id);
  delete profile.factSources[id];
  renderStructuredProfileEditor();
  saveStructuredProfile();
}
function editStructuredFact(section, id) {
  const profile = syncLegacyProfileFacts();
  const key =
    section === "authorization" ? "workAuthorizationAnswers" : section;
  const item = profile[key].find((entry) => entry.id === id);
  if (!item) return;
  const ask = (label, value) => prompt(label, value ?? "");
  if (section === "skills") {
    const name = ask("Skill name:", item.name);
    if (name === null) return;
    const group = ask("Skill group:", item.group);
    if (group === null) return;
    const levels = [
      "beginner",
      "intermediate",
      "advanced",
      "expert",
      "unspecified",
    ];
    const proficiency = ask(
      `Proficiency (${levels.join(", ")}):`,
      item.proficiency,
    )?.toLowerCase();
    if (!levels.includes(proficiency))
      return showToast(`Choose one: ${levels.join(", ")}`);
    Object.assign(item, {
      name: name.trim(),
      group: group.trim(),
      proficiency,
    });
  } else if (section === "projects" || section === "experience") {
    const name = ask(
      section === "projects" ? "Project name:" : "Role title:",
      item.name,
    );
    if (name === null) return;
    const summary = ask("One-line description:", item.oneLiner);
    if (summary === null) return;
    const tags = ask("Search tags, comma-separated:", item.tags.join(", "));
    if (tags === null) return;
    const bulletText = ask(
      "Evidence bullets, one per line:",
      item.bullets.map((bullet) => bullet.text).join("\n"),
    );
    if (bulletText === null) return;
    let stack = [],
      links = [],
      metrics = [],
      organization = item.organization || "";
    if (section === "projects") {
      const stackText = ask(
        "Technology stack, comma-separated:",
        (item.stack || []).join(", "),
      );
      if (stackText === null) return;
      const linkText = ask(
        "Project links, comma-separated:",
        (item.links || []).join(", "),
      );
      if (linkText === null) return;
      const metricText = ask(
        "Verified metrics only, one per line:",
        (item.metrics || []).join("\n"),
      );
      if (metricText === null) return;
      stack = stackText
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean);
      links = linkText
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean);
      metrics = metricText
        .split(/\r?\n/)
        .map((value) => value.trim())
        .filter(Boolean);
    } else {
      organization = ask("Employer or lab:", organization);
      if (organization === null) return;
    }
    Object.assign(item, {
      name: name.trim(),
      oneLiner: summary.trim(),
      tags: tags
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean),
      bullets: bulletText
        .split(/\r?\n/)
        .map((value) => value.trim())
        .filter(Boolean)
        .map((text, index) => ({
          id: item.bullets[index]?.id || `${id}-bullet-${index + 1}`,
          text,
          tags: item.tags,
        })),
    });
    if (section === "projects") {
      Object.assign(item, { stack, links, metrics });
    } else {
      item.organization = organization.trim();
    }
  } else if (section === "achievements") {
    const name = ask("Achievement:", item.name);
    if (name === null) return;
    const evidence = ask("Evidence:", item.evidence);
    if (evidence === null) return;
    Object.assign(item, { name: name.trim(), evidence: evidence.trim() });
  } else if (section === "authorization") {
    const country = ask("Country:", item.country);
    if (country === null) return;
    const authorized = ask(
      "Authorized to work there? yes/no:",
      item.authorized ? "yes" : "no",
    )?.toLowerCase();
    const sponsorship = ask(
      "Employer sponsorship needed? yes/no:",
      item.requiresSponsorship ? "yes" : "no",
    )?.toLowerCase();
    const details = ask("Additional details:", item.details || "");
    if (details === null) return;
    if (
      !["yes", "no"].includes(authorized) ||
      !["yes", "no"].includes(sponsorship)
    )
      return showToast("Enter yes or no for both authorization questions.");
    Object.assign(item, {
      country: country.trim(),
      authorized: authorized === "yes",
      requiresSponsorship: sponsorship === "yes",
      details: details.trim(),
    });
  }
  profile.factSources[id] = {
    type: "user",
    confirmedAt: new Date().toISOString(),
  };
  renderStructuredProfileEditor();
  saveStructuredProfile();
}
function renderStructuredProfileEditor() {
  const list = document.getElementById("structured-profile-list");
  if (!list) return;
  const profile = syncLegacyProfileFacts();
  const noticePeriod = document.getElementById("structured-notice-period");
  if (noticePeriod) noticePeriod.value = profile.preferences.noticePeriod || "";
  const compensation = profile.preferences.minimumCompensation;
  document.getElementById("structured-minimum-pay").value =
    compensation?.amount ?? "";
  document.getElementById("structured-pay-currency").value =
    compensation?.currency || "INR";
  document.getElementById("structured-pay-basis").value =
    compensation?.basis || "annual";
  const preferenceFields = {
    "structured-locations": "locations",
    "structured-must-have": "mustHaveKeywords",
    "structured-avoid": "avoidKeywords",
    "structured-blacklist": "blacklistCompanies",
  };
  for (const [fieldId, key] of Object.entries(preferenceFields)) {
    const field = document.getElementById(fieldId);
    if (field) field.value = (profile.preferences[key] || []).join(", ");
  }
  const jobSelect = document.getElementById("cover-letter-job");
  if (jobSelect) {
    const selected = jobSelect.value;
    jobSelect.innerHTML = `<option value="">Choose a saved job</option>${state.jobs
      .filter((job) => !job.demo)
      .map(
        (job) =>
          `<option value="${escapeHtml(job.id)}">${escapeHtml(job.title)} · ${escapeHtml(job.company)}</option>`,
      )
      .join("")}`;
    if (state.jobs.some((job) => job.id === selected && !job.demo))
      jobSelect.value = selected;
  }
  const resumeJobSelect = document.getElementById("resume-job");
  if (resumeJobSelect) {
    const selected = resumeJobSelect.value;
    resumeJobSelect.innerHTML = `<option value="">Manual tags / no job</option>${state.jobs
      .filter((job) => !job.demo)
      .map(
        (job) =>
          `<option value="${escapeHtml(job.id)}">${escapeHtml(job.title)} · ${escapeHtml(job.company)}</option>`,
      )
      .join("")}`;
    if (state.jobs.some((job) => job.id === selected && !job.demo))
      resumeJobSelect.value = selected;
  }
  const resumeVersion = document.getElementById("resume-version-for-job");
  if (resumeVersion) {
    const selectedResumeId =
      state.jobResumeSelections?.[resumeJobSelect?.value] || "";
    resumeVersion.innerHTML = `<option value="">Use default resume</option>${(state.resumes || []).map((resume) => `<option value="${escapeHtml(resume.id)}">${escapeHtml(resume.name || resume.originalName)}</option>`).join("")}`;
    resumeVersion.value = selectedResumeId;
  }
  const readiness = checkResumeCompleteness(profile);
  document.getElementById("profile-readiness").innerHTML =
    `<div class="readiness-meter"><strong>Profile completeness · ${readiness.percent}%</strong><span>${
      readiness.checks
        .filter((item) => !item.pass)
        .map((item) => escapeHtml(item.label))
        .join(" · ") || "Core profile sections have content"
    }</span><small>ATS-safe file structure: single column, selectable text, no tables or decorative graphics. Employer ATS results can differ.</small></div>`;
  const renderRows = (section, items) =>
    `<div class="structured-fact-section"><h3>${{ skills: "Skills", projects: "Projects", experience: "Experience", achievements: "Achievements", authorization: "Work authorization" }[section]}</h3>${items.length ? items.map((item) => `<article class="structured-fact-row"><div><strong>${escapeHtml(item.name || item.organization)}</strong><span>${escapeHtml(item.oneLiner || `${item.group || ""} · ${item.proficiency || ""}`)}</span>${item.bullets?.length ? `<small>${item.bullets.length} evidence bullet(s)</small>` : ""}</div><div><button class="text-button" data-edit-profile-fact="${section}" data-id="${escapeHtml(item.id)}" aria-label="Edit ${escapeHtml(item.name || item.organization)}">Edit</button><button class="text-button danger-text" data-remove-profile-fact="${section}" data-id="${escapeHtml(item.id)}" aria-label="Remove ${escapeHtml(item.name || item.organization)}">Remove</button></div></article>`).join("") : '<p class="empty-inline">No confirmed entries yet.</p>'}</div>`;
  const achievements = profile.achievements.map((item) => ({
    ...item,
    oneLiner: item.evidence,
  }));
  const authorization = profile.workAuthorizationAnswers.map((item) => ({
    ...item,
    name: item.country,
    oneLiner: `Authorized: ${item.authorized ? "yes" : "no"} · Sponsorship needed: ${item.requiresSponsorship ? "yes" : "no"}`,
  }));
  list.innerHTML = `${renderRows("skills", profile.skills)}${renderRows("projects", profile.projects)}${renderRows("experience", profile.experience)}${renderRows("achievements", achievements)}${renderRows("authorization", authorization)}`;
}
async function saveStructuredProfile() {
  const profile = syncLegacyProfileFacts();
  profile.preferences.noticePeriod =
    document.getElementById("structured-notice-period")?.value.trim() || "";
  const amount = document.getElementById("structured-minimum-pay")?.value;
  profile.preferences.minimumCompensation =
    amount === ""
      ? null
      : {
          amount: Number(amount),
          currency: document.getElementById("structured-pay-currency").value,
          basis: document.getElementById("structured-pay-basis").value,
        };
  for (const [fieldId, key] of Object.entries({
    "structured-locations": "locations",
    "structured-must-have": "mustHaveKeywords",
    "structured-avoid": "avoidKeywords",
    "structured-blacklist": "blacklistCompanies",
  })) {
    profile.preferences[key] = (document.getElementById(fieldId)?.value || "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
  }
  const locations = profile.preferences.locations.join(", ");
  state.settings = applyPreferenceEdits(state.settings, {
    targetLocations: locations,
    remoteIndia: profile.preferences.remoteFromIndia,
    relocation: profile.preferences.relocation,
  });
  state.profile.remoteIndia = profile.preferences.remoteFromIndia;
  state.profile.relocation = profile.preferences.relocation;
  const preferenceTime = new Date().toISOString();
  for (const key of ["targetLocations", "remoteIndia", "relocation"]) {
    profile.factSources[`preferences.${key}`] = {
      type: "user",
      confirmedAt:
        state.settings.preferenceProvenance[key]?.confirmedAt || preferenceTime,
      reference:
        "Explicitly saved in Northstar Settings or profile preferences.",
    };
  }
  const locationField = document.getElementById("target-locations");
  if (locationField) locationField.value = locations;
  persist();
  profile.updatedAt = new Date().toISOString();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  if (!localServiceAvailable) {
    showToast(
      "Saved in this browser. Start the local server to save profile history.",
    );
    return;
  }
  try {
    await localSaveQueue;
    const response = await fetch("/api/profile", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profile }),
    });
    const result = await response.json();
    if (!response.ok)
      throw new Error(result.error || "Could not save structured profile.");
    state.structuredProfile = result.profile;
    state.profileRevision = result.revision;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    renderStructuredProfileEditor();
    showToast("Evidence profile saved");
  } catch (error) {
    showToast(error.message);
  }
}
async function restoreStructuredProfileRevision() {
  if (!localServiceAvailable)
    return showToast("Start the local server to view saved profile versions.");
  try {
    const history = await fetch("/api/profile/history").then((response) =>
      response.json(),
    );
    if (!history.revisions?.length)
      return showToast("No earlier profile versions are saved yet.");
    const choices = history.revisions
      .map(
        (item) =>
          `${item.revision} · ${new Date(item.updatedAt).toLocaleString()}`,
      )
      .join("\n");
    const answer = prompt(`Enter the revision number to restore:\n${choices}`);
    if (answer === null) return;
    const revision = Number(answer);
    if (
      !history.revisions.some((item) => item.revision === revision) ||
      !confirm(
        `Restore profile revision ${revision}? This creates a new revision and keeps the current profile in history.`,
      )
    )
      return;
    const response = await fetch("/api/profile/restore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ revision }),
    });
    const result = await response.json();
    if (!response.ok)
      throw new Error(result.error || "Could not restore profile version.");
    state.structuredProfile = result.profile;
    state.profileRevision = result.revision;
    const education = result.profile.education[0] || {};
    Object.assign(state.profile, {
      fullname: result.profile.identity.fullName,
      email: result.profile.identity.email,
      phone: result.profile.identity.phone,
      city: result.profile.identity.city,
      country: result.profile.identity.country,
      github: result.profile.links.github,
      linkedin: result.profile.links.linkedin,
      portfolio: result.profile.links.portfolio,
      degree: education.degree || "",
      college: education.institution || "",
      grad:
        result.profile.preferences.batchYear || education.graduationYear || "",
      cgpa: education.score || "",
      skills: result.profile.skills
        .filter((skill) => skill.id.startsWith("legacy-skill-"))
        .map((skill) => skill.name)
        .join(", "),
      roles: result.profile.preferences.roleFamilies.join(", "),
      remoteIndia: result.profile.preferences.remoteFromIndia,
      relocation: result.profile.preferences.relocation,
    });
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    populateProfile();
    renderStructuredProfileEditor();
    showToast(`Restored revision ${revision} as a new profile version`);
  } catch (error) {
    showToast(error.message);
  }
}
function renderStructuredResumePreview() {
  const profile = syncLegacyProfileFacts();
  const variant = document.getElementById("resume-variant").value;
  const jobKeywords = document
    .getElementById("resume-keywords")
    .value.split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const selected = selectResumeBullets(profile, variant, jobKeywords);
  const sections = [];
  for (const section of [
    "experience",
    "projects",
    "skills",
    "education",
    "achievements",
  ]) {
    const entries = selected.filter((item) => item.section === section);
    if (!entries.length) continue;
    const content =
      section === "skills"
        ? profile.skills
            .map(
              (item) =>
                `${escapeHtml(item.name)}${item.group ? ` · ${escapeHtml(item.group)}` : ""}`,
            )
            .join(" | ")
        : section === "education"
          ? profile.education
              .map(
                (item) =>
                  `<p>${escapeHtml(item.degree)} · ${escapeHtml(item.institution)} ${escapeHtml(item.graduationYear)}</p>`,
              )
              .join("")
          : section === "achievements"
            ? profile.achievements
                .map(
                  (item) =>
                    `<article><h4>${escapeHtml(item.name)}</h4><p>${escapeHtml(item.evidence)}</p></article>`,
                )
                .join("")
            : entries
                .map((selection) => {
                  const item = profile[section].find(
                    (entry) => entry.id === selection.entryId,
                  );
                  if (!item) return "";
                  const bullets = item.bullets.filter((bullet) =>
                    selection.bulletIds.includes(bullet.id),
                  );
                  return `<article><h4>${escapeHtml(item.name || item.organization)}</h4><p>${escapeHtml(item.oneLiner || item.title || "")}</p>${item.stack?.length ? `<p>Stack: ${item.stack.map(escapeHtml).join(", ")}</p>` : ""}${item.metrics?.length ? `<p>Verified metrics: ${item.metrics.map(escapeHtml).join(" · ")}</p>` : ""}${item.links?.length ? `<p>Links: ${item.links.map(escapeHtml).join(" · ")}</p>` : ""}<ul>${bullets.map((bullet) => `<li>${escapeHtml(bullet.text)}</li>`).join("")}</ul></article>`;
                })
                .join("");
    sections.push(
      `<section><h3>${escapeHtml(section[0].toUpperCase() + section.slice(1))}</h3>${content}</section>`,
    );
  }
  const output = document.getElementById("structured-resume-preview");
  output.innerHTML = `<div class="resume-preview-heading"><div><span>${variant === "sde" ? "SOFTWARE / DEVOPS" : "AI / ML"} · FACT-ONLY PREVIEW</span><h2>${escapeHtml(profile.identity.fullName || "Candidate name")}</h2><p>${escapeHtml([profile.identity.email, profile.identity.phone, profile.identity.city, profile.identity.country].filter(Boolean).join(" · "))}</p></div><div><button class="button button-secondary" id="print-resume-preview">Print</button><button class="button button-secondary" data-download-resume="pdf">Download PDF</button><button class="button button-secondary" data-download-resume="docx">Download DOCX</button><button class="text-button" id="close-resume-preview">Close</button></div></div>${sections.join("") || "<p>Add evidence bullets to preview a resume.</p>"}`;
  output.hidden = false;
  output
    .querySelector("#close-resume-preview")
    .addEventListener("click", () => {
      output.hidden = true;
    });
  output
    .querySelector("#print-resume-preview")
    .addEventListener("click", () => {
      document.body.classList.add("resume-print");
      window.addEventListener(
        "afterprint",
        () => document.body.classList.remove("resume-print"),
        { once: true },
      );
      window.print();
    });
}
async function downloadStructuredResume(format) {
  if (!["pdf", "docx"].includes(format)) return;
  if (!localServiceAvailable)
    return showToast("Start the local server to export a resume.");
  const variant = document.getElementById("resume-variant").value;
  const jobKeywords = document
    .getElementById("resume-keywords")
    .value.split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  try {
    await localSaveQueue;
    const response = await fetch(`/api/profile/resume.${format}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        variant,
        jobKeywords,
        jobId: document.getElementById("resume-job").value || null,
      }),
    });
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || "Resume export failed.");
    }
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = `northstar-${variant}-resume.${format}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    showToast(`${format.toUpperCase()} resume downloaded`);
  } catch (error) {
    showToast(error.message);
  }
}
async function restoreWorkspaceBackup(file) {
  if (!file) return;
  try {
    const restored = parseWorkspaceBackup(await file.text());
    if (
      !confirm(
        `Restore backup from ${file.name}? This replaces the current local workspace. Download a backup of the current data first if you may need it.`,
      )
    )
      return;
    if (localServiceAvailable) {
      const response = await fetch("/api/data", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(restored),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Restore failed.");
      restored.jobs = result.jobs || restored.jobs;
      restored.structuredProfile =
        result.structuredProfile || restored.structuredProfile;
      restored.coverLetterDrafts = result.coverLetterDrafts || {};
    }
    state = {
      ...restored,
      settings: withPreferenceProvenance(
        restored.settings,
        Object.keys(restored.settings),
      ),
      profile: { ...defaultProfile, ...restored.profile },
      jobs: restored.jobs,
      applications: restored.applications || [],
      resumes: restored.resumes || [],
      activity: restored.activity || [],
      coverLetterDrafts: restored.coverLetterDrafts || {},
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    populateProfile();
    populateSettings();
    renderAll();
    renderStructuredProfileEditor();
    showToast("Workspace backup restored");
  } catch (error) {
    showToast(error.message || "Could not restore this backup.");
  }
}
function createCoverLetterDraft() {
  const job = state.jobs.find(
    (item) =>
      item.id === document.getElementById("cover-letter-job").value &&
      !item.demo,
  );
  if (!job) return showToast("Choose a real saved job first.");
  const variant = document.getElementById("resume-variant").value;
  const jobKeywords = document
    .getElementById("resume-keywords")
    .value.split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  try {
    const draft = generateCoverLetter({
      profile: syncLegacyProfileFacts(),
      job,
      variant,
      jobKeywords,
    });
    document.getElementById("cover-letter-draft").value = draft.text;
    state.coverLetterDrafts[job.id] = {
      ...draft,
      variant,
      profileRevision: state.profileRevision || 0,
      generatedAt: new Date().toISOString(),
      userEdited: false,
    };
    showToast(`Editable cover letter draft created · ${draft.wordCount} words`);
  } catch (error) {
    showToast(error.message);
  }
}
function saveCoverLetterDraft() {
  const jobId = document.getElementById("cover-letter-job").value;
  const text = document.getElementById("cover-letter-draft").value.trim();
  if (!jobId || !text)
    return showToast("Choose a job and add a cover letter draft first.");
  const wordCount = text.split(/\s+/).length;
  if (wordCount > 180)
    return showToast("Cover letters must be 180 words or fewer.");
  const previous = state.coverLetterDrafts[jobId] || {};
  state.coverLetterDrafts[jobId] = {
    ...previous,
    text,
    wordCount,
    updatedAt: new Date().toISOString(),
    userEdited: true,
  };
  persist();
  showToast("Cover letter saved locally; it has not been sent.");
}
function populateSettings() {
  const s = state.settings;
  document.getElementById("schedule-enabled").checked = s.scheduleEnabled;
  document.getElementById("schedule-frequency").value = s.frequency;
  document.getElementById("schedule-time").value = s.time;
  document.getElementById("schedule-timezone").value = s.timezone;
  document.getElementById("schedule-limit").value = s.limit;
  document.getElementById("target-locations").value = s.targetLocations || "";
  document.getElementById("target-remote-india").checked =
    s.remoteIndia !== false;
  document.getElementById("target-relocation").checked = s.relocation !== false;
  document.getElementById("model-provider").value = s.provider;
  document.getElementById("ollama-url").value =
    s.ollamaUrl || defaultSettings.ollamaUrl;
  document.getElementById("ollama-url-label").hidden = s.provider !== "ollama";
  updateModelOptions(s.model);
  document.getElementById("target-india-total").value = s.indiaTotal;
  document.getElementById("target-india-base").value = s.indiaBase;
  document.getElementById("target-india-base-target").value = s.indiaBaseTarget;
  document.getElementById("target-usd").value = s.usd;
  document.getElementById("target-eur").value = s.eur;
  document.getElementById("source-boards").value = (s.sources || [])
    .map((x) => `${x.provider}:${x.board}`)
    .join("\n");
  document.getElementById("gmail-auto-sync").checked = !!s.gmailAutoSync;
  document.getElementById("source-remotive").checked = (
    s.freeJobSources || ["remotive", "arbeitnow"]
  ).includes("remotive");
  document.getElementById("source-arbeitnow").checked = (
    s.freeJobSources || ["remotive", "arbeitnow"]
  ).includes("arbeitnow");
  document.getElementById("source-weworkremotely").checked = (
    s.freeJobSources || [
      "remotive",
      "arbeitnow",
      "weworkremotely",
      "hackernews",
    ]
  ).includes("weworkremotely");
  document.getElementById("source-hackernews").checked = (
    s.freeJobSources || [
      "remotive",
      "arbeitnow",
      "weworkremotely",
      "hackernews",
    ]
  ).includes("hackernews");
  const sync = document.getElementById("sync-status");
  if (sync)
    sync.textContent = state.lastSync
      ? `Last sync: ${new Date(state.lastSync).toLocaleString()}${(state.lastSyncErrors || []).length ? ` · ${(state.lastSyncErrors || []).length} source error(s)` : ""}`
      : "No source sync has run from this app yet.";
  updateProviderInfo();
  renderPreferenceProvenance();
  loadModelSettings();
  loadCompanyCatalog();
}

async function loadModelSettings() {
  try {
    const response = await fetch("/api/llm", { cache: "no-store" });
    const data = await response.json();
    if (!response.ok)
      throw new Error(data.error || "Model settings unavailable.");
    modelKeyMetadata = data.keys || [];
    const keyList = document.getElementById("provider-keys");
    const select = document.getElementById("provider-key-select");
    const usage = data.usage || [];
    const usageSummary = usage.length
      ? `<div class="provider-info">Recent model usage: ${usage.length} request(s), ${usage.reduce((sum, record) => sum + (record.inputTokens || 0) + (record.outputTokens || 0), 0).toLocaleString()} reported token(s); estimated cost unavailable.</div>`
      : "";
    if (keyList)
      keyList.innerHTML =
        usageSummary +
        (modelKeyMetadata
          .map(
            (key) =>
              `<div class="source-option"><span><strong>${escapeHtml(key.provider)} key ····${escapeHtml(key.last4)}</strong><small>${key.disabled ? "Disabled after provider rejected this key; remove it and add a replacement." : `Saved locally · ${escapeHtml(new Date(key.createdAt).toLocaleDateString())}`}</small></span><button class="text-button danger-text" type="button" data-delete-model-key="${escapeHtml(key.id)}">Remove</button></div>`,
          )
          .join("") || "<p>No hosted provider keys saved.</p>");
    if (select)
      select.innerHTML =
        '<option value="">Use selected provider (Ollama or its saved key)</option>' +
        modelKeyMetadata
          .filter((key) => !key.disabled)
          .map(
            (key) =>
              `<option value="${escapeHtml(key.id)}">${escapeHtml(key.provider)} ····${escapeHtml(key.last4)}</option>`,
          )
          .join("");
    keyList?.querySelectorAll("[data-delete-model-key]").forEach((button) =>
      button.addEventListener("click", async () => {
        await fetch(
          `/api/llm/keys/${encodeURIComponent(button.dataset.deleteModelKey)}`,
          { method: "DELETE" },
        );
        loadModelSettings();
      }),
    );
    await loadProviderModels();
  } catch (error) {
    const info = document.getElementById("provider-info");
    if (info)
      info.textContent = `Local model service unavailable: ${error.message}`;
  }
}

async function saveModelKey() {
  const provider = document.getElementById("model-provider").value;
  const secret = document.getElementById("api-key").value;
  if (!secret) return showToast("Paste a provider key first");
  const response = await fetch("/api/llm/keys", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ provider, secret }),
  });
  const result = await response.json();
  document.getElementById("api-key").value = "";
  if (!response.ok)
    return showToast(result.error || "Could not save provider key");
  await loadModelSettings();
  showToast(`${provider} key saved encrypted (····${result.key.last4})`);
}

async function saveModelRoute() {
  const provider = document.getElementById("model-provider").value;
  const model = selectedModel();
  const selectedKeyId = document.getElementById("provider-key-select").value;
  const keyId =
    modelKeyMetadata.find((key) => key.provider === provider)?.id ||
    (modelKeyMetadata.find((key) => key.id === selectedKeyId)?.provider ===
    provider
      ? selectedKeyId
      : "");
  if (provider !== "none" && !model) {
    showToast("Choose a model or enter a custom model ID");
    return false;
  }
  if (provider !== "ollama" && provider !== "none" && !keyId) {
    showToast(`Save a ${provider} key first`);
    return false;
  }
  let routes = [];
  try {
    routes = (await (await fetch("/api/llm")).json()).routes || [];
  } catch {}
  routes = routes.filter((route) => route.provider !== provider);
  if (provider !== "none")
    routes.unshift({
      provider,
      model,
      keyId,
      ...(provider === "ollama"
        ? { baseUrl: document.getElementById("ollama-url").value.trim() }
        : {}),
    });
  const fallbackKeyId = document.getElementById("provider-key-select").value;
  const fallback = modelKeyMetadata.find((key) => key.id === fallbackKeyId);
  const defaults = {
    groq: "llama-3.1-8b-instant",
    openai: "gpt-4o-mini",
    anthropic: "claude-3-5-haiku-latest",
    gemini: "gemini-2.0-flash",
    openrouter: "openai/gpt-4o-mini",
    mistral: "mistral-small-latest",
    cerebras: "llama3.1-8b",
  };
  if (provider !== "none" && fallback && fallback.provider !== provider)
    routes.push({
      provider: fallback.provider,
      model: defaults[fallback.provider] || "",
      keyId: fallback.id,
      ...(fallback.provider === "ollama"
        ? { baseUrl: state.settings.ollamaUrl || defaultSettings.ollamaUrl }
        : {}),
    });
  routes = routes.filter((route) => route.model);
  try {
    const response = await fetch("/api/llm/routes", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ routes }),
    });
    const result = await response.json();
    if (!response.ok) {
      showToast(result.error || "Could not save model route");
      return false;
    }
    state.settings.provider = provider;
    state.settings.model = model;
    persist();
    return true;
  } catch (error) {
    showToast(`Could not save model route: ${error.message}`);
    return false;
  }
}

async function testModelConnection() {
  const provider = document.getElementById("model-provider").value;
  const model = selectedModel();
  if (provider !== "none" && !model)
    return showToast("Choose a model before testing the connection");
  const selectedKeyId = document.getElementById("provider-key-select").value;
  const keyId =
    modelKeyMetadata.find((key) => key.provider === provider)?.id ||
    (modelKeyMetadata.find((key) => key.id === selectedKeyId)?.provider ===
    provider
      ? selectedKeyId
      : "");
  const status = document.getElementById("provider-info");
  status.textContent = "Testing model connection…";
  const response = await fetch("/api/llm/test", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      route: {
        provider,
        model,
        keyId,
        ...(provider === "ollama"
          ? { baseUrl: document.getElementById("ollama-url").value.trim() }
          : {}),
      },
    }),
  });
  const result = await response.json();
  status.textContent = result.ok
    ? `Connected: ${result.response}`
    : `Connection failed: ${result.error}`;
}

async function loadCompanyCatalog() {
  if (companyCatalog || companyCatalogLoading) return;
  companyCatalogLoading = true;
  const status = document.getElementById("company-seed-status");
  try {
    const response = await fetch("/seed/companies.json", { cache: "no-store" });
    if (!response.ok) throw new Error("Company catalog is unavailable.");
    companyCatalog = await response.json();
    renderCompanyCatalog();
  } catch (error) {
    if (status) status.textContent = error.message;
  } finally {
    companyCatalogLoading = false;
  }
}

function renderCompanyCatalog() {
  const results = document.getElementById("company-seed-results");
  const search = document.getElementById("company-seed-search");
  const status = document.getElementById("company-seed-status");
  if (!results || !companyCatalog) return;
  const query = String(search?.value || "")
    .trim()
    .toLowerCase();
  const companies = (companyCatalog.companies || []).filter((company) =>
    `${company.company} ${company.provider} ${company.board}`
      .toLowerCase()
      .includes(query),
  );
  const selected = new Set(
    (state.settings.sources || []).map(
      (source) => `${source.provider}:${source.board}`,
    ),
  );
  results.innerHTML = companies
    .slice(0, 40)
    .map((company) => {
      const key = `${company.provider}:${company.board}`;
      return `<label class="source-option"><input type="checkbox" data-company-seed="${escapeHtml(key)}" ${selected.has(key) ? "checked" : ""}><span><strong>${escapeHtml(company.company)}</strong><small>${escapeHtml(company.provider)} · ${escapeHtml(company.board)} · checked ${escapeHtml(company.lastCrawled)}</small></span><em>Candidate</em></label>`;
    })
    .join("");
  if (status)
    status.textContent = `Showing ${Math.min(companies.length, 40)} of ${companies.length} matching candidates from ${companyCatalog.companies.length}. Sync a selected board to check whether it is still active.`;
}

function addSelectedCompanyBoards() {
  const checked = [
    ...document.querySelectorAll("[data-company-seed]:checked"),
  ].slice(0, 10);
  if (!checked.length) return showToast("Select one or more companies first");
  readSettingsForm();
  const sources = new Map(
    (state.settings.sources || []).map((source) => [
      `${source.provider}:${source.board}`,
      source,
    ]),
  );
  for (const input of checked) {
    const [provider, board] = input.dataset.companySeed.split(":");
    const company =
      companyCatalog.companies.find(
        (item) => item.provider === provider && item.board === board,
      )?.company || "";
    sources.set(`${provider}:${board}`, { provider, board, company });
  }
  state.settings.sources = [...sources.values()];
  document.getElementById("source-boards").value = state.settings.sources
    .map((source) => `${source.provider}:${source.board}`)
    .join("\n");
  persist();
  renderCompanyCatalog();
  showToast(
    `Added ${checked.length} company board${checked.length === 1 ? "" : "s"}; sync to verify current availability`,
  );
}
function readSettingsForm() {
  const knownSources = new Map(
    (state.settings.sources || []).map((source) => [
      `${source.provider}:${source.board}`,
      source,
    ]),
  );
  const sources = document
    .getElementById("source-boards")
    .value.split(/[\r\n,]+/)
    .map(parseBoardInput)
    .filter(Boolean)
    .map((source) => ({
      ...source,
      company:
        knownSources.get(`${source.provider}:${source.board}`)?.company || "",
    }));
  const editedSettings = {
    ...state.settings,
    scheduleEnabled: document.getElementById("schedule-enabled").checked,
    frequency: document.getElementById("schedule-frequency").value,
    time: document.getElementById("schedule-time").value,
    timezone: document.getElementById("schedule-timezone").value,
    limit: +document.getElementById("schedule-limit").value || 100,
    provider: document.getElementById("model-provider").value,
    model: selectedModel(),
    ollamaUrl: document.getElementById("ollama-url").value.trim(),
    indiaTotal: numberPreference(
      "target-india-total",
      state.settings.indiaTotal,
    ),
    indiaBase: numberPreference("target-india-base", state.settings.indiaBase),
    indiaBaseTarget: numberPreference(
      "target-india-base-target",
      state.settings.indiaBaseTarget,
    ),
    usd: numberPreference("target-usd", state.settings.usd),
    eur: numberPreference("target-eur", state.settings.eur),
    targetLocations: document.getElementById("target-locations").value.trim(),
    remoteIndia: document.getElementById("target-remote-india").checked,
    relocation: document.getElementById("target-relocation").checked,
    gmailAutoSync: document.getElementById("gmail-auto-sync").checked,
    freeJobSources: [
      "remotive",
      "arbeitnow",
      "weworkremotely",
      "hackernews",
    ].filter(
      (provider) => document.getElementById("source-" + provider).checked,
    ),
    sources,
  };
  state.settings = applyPreferenceEdits(state.settings, editedSettings);
  state.profile.remoteIndia = state.settings.remoteIndia;
  state.profile.relocation = state.settings.relocation;
  const structured = getStructuredProfile();
  structured.preferences.locations = state.settings.targetLocations
    .split(/[,;\n]+/)
    .map((item) => item.trim())
    .filter(Boolean);
  structured.preferences.remoteFromIndia = state.settings.remoteIndia;
  structured.preferences.relocation = state.settings.relocation;
  const confirmedAt =
    state.settings.preferenceProvenance.targetLocations?.confirmedAt;
  if (confirmedAt) {
    structured.factSources["preferences.targetLocations"] = {
      type: "user",
      confirmedAt,
      reference: "Explicitly saved in Northstar Settings.",
    };
  }
  renderPreferenceProvenance();
}

function numberPreference(id, fallback) {
  const field = document.getElementById(id);
  const value = Number(field?.value);
  return field?.value.trim() !== "" && Number.isFinite(value) && value >= 0
    ? value
    : fallback;
}

function renderPreferenceProvenance() {
  const box = document.getElementById("preference-provenance-status");
  if (!box) return;
  const labels = {
    targetLocations: "Locations",
    remoteIndia: "Remote from India",
    relocation: "Sponsored relocation",
    indiaTotal: "India total floor",
    indiaBase: "India base floor",
    indiaBaseTarget: "Preferred India base",
    usd: "USD floor",
    eur: "EUR floor",
  };
  const provenance = state.settings.preferenceProvenance || {};
  const entries = Object.entries(labels).map(([key, label]) => {
    const item = provenance[key] || {};
    const source =
      item.source === "user"
        ? `Confirmed ${item.confirmedAt ? new Date(item.confirmedAt).toLocaleDateString() : "by you"}`
        : item.source === "legacy"
          ? "Saved earlier; confirmation date unknown"
          : "Default; not yet confirmed";
    return `${label}: ${source}`;
  });
  const history = state.settings.preferenceHistory || [];
  box.textContent = `${entries.join(" · ")}${history.length ? ` · ${history.length} previous preference change(s) retained` : ""}`;
}
function updateProviderInfo() {
  const value = document.getElementById("model-provider")?.value || "ollama";
  const info = document.getElementById("provider-info");
  if (info)
    info.textContent =
      value === "ollama"
        ? `Local model runs at ${document.getElementById("ollama-url")?.value || defaultSettings.ollamaUrl}; start Ollama before testing.`
        : value === "none"
          ? "AI model routing is disabled."
          : `Choose a suggested model or enter its exact provider model ID, save the key, then test the connection.`;
}
function updatePhoto() {
  const photo = state.profile.photo,
    els = [
      document.getElementById("photo-preview"),
      document.getElementById("sidebar-avatar"),
      document.getElementById("top-avatar"),
    ];
  els.forEach((el) => {
    if (!el) return;
    const safePhoto = safeDataImageUrl(photo);
    if (safePhoto) {
      el.textContent = "";
      const img = document.createElement("img");
      img.src = safePhoto;
      img.alt = "Profile picture";
      el.appendChild(img);
      el.classList.add("has-photo");
    } else {
      el.textContent = initials(state.profile.fullname);
      el.classList.remove("has-photo");
    }
  });
}
function renderResumeLibrary() {
  state.resumes = Array.isArray(state.resumes) ? state.resumes : [];
  const select = document.getElementById("resume-select"),
    list = document.getElementById("resume-list"),
    status = document.getElementById("resume-status");
  if (!select || !list || !status) return;
  select.innerHTML =
    '<option value="">No uploaded resume selected</option>' +
    state.resumes
      .map(
        (r) =>
          `<option value="${escapeHtml(r.id)}" ${state.profile.activeResumeId === r.id ? "selected" : ""}>${escapeHtml(r.name)}</option>`,
      )
      .join("");
  list.innerHTML = state.resumes
    .map(
      (r) =>
        `<div class="resume-item"><span>▤</span><div><strong>${escapeHtml(r.name)}</strong><small>${(r.size / 1024).toFixed(0)} KB · Added ${new Date(r.uploadedAt).toLocaleDateString()}</small></div><button class="text-button" data-extract-resume="${escapeHtml(r.id)}">Review facts</button><a class="text-button" href="/api/resumes/${encodeURIComponent(r.id)}" download>Download</a><button data-delete-resume="${escapeHtml(r.id)}">Remove</button></div>`,
    )
    .join("");
  status.textContent = state.resumes.length
    ? `${state.resumes.length} resume version(s) stored locally.`
    : "No resume file has been uploaded to this local app yet.";
  const perJobSelect = document.getElementById("resume-version-for-job");
  if (perJobSelect) {
    const selected = perJobSelect.value;
    perJobSelect.innerHTML = `<option value="">Use default resume</option>${state.resumes
      .map(
        (resume) =>
          `<option value="${escapeHtml(resume.id)}">${escapeHtml(resume.name || resume.originalName)}</option>`,
      )
      .join("")}`;
    perJobSelect.value = selected;
  }
  list
    .querySelectorAll("[data-delete-resume]")
    .forEach((btn) =>
      btn.addEventListener("click", () =>
        deleteResume(btn.dataset.deleteResume),
      ),
    );
  list
    .querySelectorAll("[data-extract-resume]")
    .forEach((btn) =>
      btn.addEventListener("click", () =>
        extractResume(btn.dataset.extractResume),
      ),
    );
}
async function extractResume(id) {
  const resume = (state.resumes || []).find((item) => item.id === id);
  if (!resume) return;
  const status = document.getElementById("resume-status");
  status.textContent = `Reading ${resume.name} locally…`;
  try {
    const response = await fetch(
      `/api/resumes/${encodeURIComponent(id)}/extract`,
      { method: "POST" },
    );
    const result = await response.json();
    if (!response.ok)
      throw new Error(result.error || "Could not read this resume");
    pendingResumeExtraction = result;
    document.getElementById("resume-review-title").textContent =
      `Review details from ${resume.name}`;
    document.getElementById("resume-review-meta").textContent =
      `${result.facts.length} possible facts found · ${result.textCharacters.toLocaleString()} characters read on this computer`;
    document.getElementById("resume-review-content").innerHTML = result.facts
      .map(
        (fact) =>
          `<article class="fact-review-row"><label class="checkbox-field"><input type="checkbox" data-confirm-resume-fact="${escapeHtml(fact.key)}"><span>Use this value</span></label><label>${escapeHtml(fact.label)}<input data-resume-fact-value="${escapeHtml(fact.key)}" value="${escapeHtml(fact.value)}"></label><small>Source excerpt · ${escapeHtml(fact.evidence)} · ${escapeHtml(fact.confidence)} confidence</small></article>`,
      )
      .join("");
    const dialog = document.getElementById("resume-review-dialog");
    if (!dialog.open) dialog.showModal();
    status.textContent =
      "Review each suggestion. Only checked facts will be added to your profile.";
  } catch (error) {
    status.textContent = error.message;
    showToast(error.message);
  }
}
function confirmResumeFacts() {
  if (!pendingResumeExtraction) return;
  const confirmedAt = new Date().toISOString();
  state.profile.factProvenance = { ...(state.profile.factProvenance || {}) };
  let count = 0;
  document
    .querySelectorAll("[data-confirm-resume-fact]:checked")
    .forEach((checkbox) => {
      const key = checkbox.dataset.confirmResumeFact;
      const field = document.querySelector(
        `[data-resume-fact-value="${CSS.escape(key)}"]`,
      );
      const value = field?.value.trim();
      if (!value || !Object.hasOwn(defaultProfile, key)) return;
      state.profile[key] = value;
      const profileField = document.getElementById(`profile-${key}`);
      if (profileField) profileField.value = value;
      state.profile.factProvenance[key] = {
        sourceType: "resume",
        resumeId: pendingResumeExtraction.resumeId,
        resumeName: pendingResumeExtraction.originalName,
        extractedAt: pendingResumeExtraction.extractedAt,
        confirmedAt,
        sourceExcerpt:
          pendingResumeExtraction.facts.find((fact) => fact.key === key)
            ?.evidence || "",
      };
      count += 1;
    });
  addActivity(
    `Confirmed ${count} profile fact${count === 1 ? "" : "s"} from a resume`,
  );
  persist();
  document.getElementById("resume-review-dialog").close();
  document.getElementById("resume-status").textContent = count
    ? `${count} confirmed fact${count === 1 ? "" : "s"} added to your profile.`
    : "No facts were selected; your profile was not changed.";
  pendingResumeExtraction = null;
  showToast(
    count ? `${count} confirmed profile facts saved` : "No facts selected",
  );
}
async function uploadResume(file) {
  if (!file) return;
  const ext = file.name.toLowerCase().split(".").pop();
  if (!["pdf", "docx"].includes(ext)) {
    showToast("Choose a PDF or DOCX resume");
    return;
  }
  if (file.size > 10 * 1024 * 1024) {
    showToast("Resume must be 10 MB or smaller");
    return;
  }
  if (!localServiceAvailable) {
    showToast("Start the Windows local server before uploading a resume");
    return;
  }
  const reader = new FileReader();
  reader.onload = async () => {
    const dataBase64 = String(reader.result).split(",")[1] || "";
    try {
      const response = await fetch("/api/resumes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: file.name, type: file.type, dataBase64 }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Resume upload failed");
      state.resumes = [
        ...(state.resumes || []).filter((r) => r.id !== result.resume.id),
        result.resume,
      ];
      state.profile.activeResumeId = result.resume.id;
      state.profile.resume = result.resume.name;
      addActivity(`Added resume version ${result.resume.name}`);
      persist();
      renderResumeLibrary();
      showToast("Resume saved; extracting profile details locally…");
      await extractResume(result.resume.id);
    } catch (error) {
      showToast(error.message);
    }
  };
  reader.readAsDataURL(file);
}
async function deleteResume(id) {
  if (!confirm("Remove this resume file from the local workspace?")) return;
  try {
    const response = await fetch(`/api/resumes/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    const result = await response.json();
    if (!response.ok)
      throw new Error(result.error || "Could not remove resume");
    state.resumes = (state.resumes || []).filter((r) => r.id !== id);
    if (state.profile.activeResumeId === id) {
      state.profile.activeResumeId = "";
      state.profile.resume = "";
    }
    addActivity("Removed a resume version");
    persist();
    renderResumeLibrary();
    showToast("Resume removed from this computer");
  } catch (error) {
    showToast(error.message);
  }
}
function renderAll() {
  renderDashboard();
  renderJobs();
  renderApplications();
  updateHeader();
}
function updateHeader() {
  document.getElementById("sidebar-name").textContent =
    state.profile.fullname || "Your profile";
  document.getElementById("welcome-name").textContent =
    state.profile.firstname || "there";
  updatePhoto();
  document.getElementById("display-india-total").textContent =
    `₹${state.settings.indiaTotal} LPA+`;
  document.getElementById("display-india-base").textContent =
    `Base salary target ₹${state.settings.indiaBase}–${state.settings.indiaBaseTarget} LPA+`;
  document.getElementById("display-intl-pay").textContent =
    `$${Number(state.settings.usd).toLocaleString()} / €${Number(state.settings.eur).toLocaleString()}+`;
}
function renderDashboard() {
  const tracked = state.jobs.filter((j) => j.status !== "new");
  const review = state.jobs.filter((j) => j.status === "review");
  const strong = state.jobs.filter(
    (j) => fitInfo(j).label === "Strong fit",
  ).length;
  document.getElementById("stat-strong").textContent = state.jobs.some(
    (j) => j.demo,
  )
    ? `${strong}`
    : "—";
  document.getElementById("stat-pipeline").textContent = tracked.length;
  document.getElementById("stat-review").textContent = review.length;
  document.getElementById("pipeline-total").textContent = tracked.length;
  const saved = state.jobs.filter((j) => j.status === "saved").length,
    applied = state.jobs.filter((j) =>
      ["applied", "interview", "offer"].includes(j.status),
    ).length;
  document.getElementById("legend-saved").textContent = saved;
  document.getElementById("legend-review").textContent = review.length;
  document.getElementById("legend-applied").textContent = applied;
  document.getElementById("bar-saved").style.width =
    `${tracked.length ? (saved / tracked.length) * 100 : 0}%`;
  document.getElementById("bar-review").style.width =
    `${tracked.length ? (review.length / tracked.length) * 100 : 0}%`;
  document.getElementById("bar-applied").style.width =
    `${tracked.length ? (applied / tracked.length) * 100 : 0}%`;
  document.getElementById("match-count").textContent = state.jobs.length;
  document.getElementById("app-count").textContent = tracked.length;
  const list = document.getElementById("top-jobs"),
    empty = document.getElementById("empty-top");
  const top = state.jobs
    .filter((j) => j.status !== "rejected")
    .sort((a, b) => scoreJob(b) - scoreJob(a))
    .slice(0, 3);
  list.innerHTML = top.map((job) => miniJobCard(job)).join("");
  empty.style.display = top.length ? "none" : "block";
  const acts = document.getElementById("activity-list");
  acts.innerHTML = state.activity
    .slice(0, 4)
    .map(
      (a) =>
        `<div class="activity-row"><span class="activity-mark">↗</span><div><strong>${escapeHtml(a.message)}</strong><small>${new Date(a.at).toLocaleString()}</small></div></div>`,
    )
    .join("");
  document.getElementById("empty-activity").style.display = state.activity
    .length
    ? "none"
    : "flex";
  const filled = [
    "fullname",
    "email",
    "phone",
    "city",
    "linkedin",
    "github",
    "degree",
    "grad",
    "skills",
  ].filter((k) => !!state.profile[k]).length;
  const pct = Math.round((filled / 9) * 100);
  document.getElementById("profile-progress").style.width = `${pct}%`;
  document.getElementById("profile-percent").textContent = `${pct}% complete`;
  document.getElementById("stat-next").textContent = state.settings
    .scheduleEnabled
    ? state.settings.time
    : "Not scheduled";
  document.getElementById("stat-sync-foot").textContent = state.settings
    .scheduleEnabled
    ? `Local schedule · ${state.settings.frequency}`
    : state.lastSync
      ? `Last sync · ${new Date(state.lastSync).toLocaleDateString()}`
      : "Set a local search schedule";
}
function miniJobCard(job) {
  const fit = fitInfo(job);
  const relevance =
    job.profileRelevance?.reasons?.slice(0, 2).join(" · ") ||
    job.searchMatchReasons?.slice(0, 2).join(" · ") ||
    "Open the role to review match and eligibility evidence";
  return `<article class="mini-job"><div class="company-logo ${job.logoClass || "logo-green"}">${escapeHtml(job.company.slice(0, 1).toUpperCase())}</div><div class="mini-job-main"><div class="mini-job-title"><strong>${escapeHtml(job.title)}</strong><span class="fit-pill ${fit.cls}">${fit.label}</span></div><div class="mini-job-meta">${escapeHtml(job.company)} <i>·</i> ${escapeHtml(job.location)}</div><small class="cell-sub">${escapeHtml(relevance)}</small></div><div class="mini-job-score"><b>${fit.score}</b><small>RELEVANCE</small></div><button class="mini-more" data-open-job="${job.id}">→</button></article>`;
}
function renderJobs() {
  const query = (
      document.getElementById("job-search")?.value || ""
    ).toLowerCase(),
    role = document.getElementById("filter-role")?.value || "all",
    loc = document.getElementById("filter-location")?.value || "all",
    f = document.getElementById("filter-state")?.value || "all";
  const jobs = state.jobs.filter((j) => {
    const hay =
      `${j.title} ${j.company} ${j.location} ${j.skills} ${j.description}`.toLowerCase();
    if (query && !hay.includes(query)) return false;
    if (role !== "all" && j.role !== role) return false;
    if (loc === "India" && !/india/i.test(j.location)) return false;
    if (loc === "Remote from India" && !/remote/i.test(j.location))
      return false;
    if (loc === "Relocation" && /india/i.test(j.location)) return false;
    const fit = fitInfo(j);
    if (f === "strong" && fit.score < 75) return false;
    if (
      f === "maybe" &&
      (fit.score < 45 || j.eligibilityReview?.decision === "fail")
    )
      return false;
    if (f === "unknown" && j.eligibilityReview?.decision !== "review")
      return false;
    if (f === "blocked" && j.eligibilityReview?.decision !== "fail")
      return false;
    return true;
  });
  document.getElementById("job-result-label").textContent =
    `${jobs.length} ${jobs.length === 1 ? "role" : "roles"}`;
  document.getElementById("empty-jobs").style.display = jobs.length
    ? "none"
    : "block";
  document.getElementById("jobs-tbody").innerHTML = jobs
    .map((j) => {
      const fit = fitInfo(j);
      const sourceLink = j.sourceUrl || j.url;
      const sourceBadge =
        j.sourceName && sourceLink
          ? `<a class="job-source-link" href="${escapeHtml(sourceLink)}" target="_blank" rel="noopener noreferrer">via ${escapeHtml(j.sourceName)} ↗</a>`
          : "";
      const eligibilityDecision =
        j.eligibilityReview?.decision ||
        (j.eligibility === "blocked"
          ? "fail"
          : j.eligibility === "unknown"
            ? "review"
            : "review");
      const eligibilitySummary =
        j.eligibilityReview?.summary ||
        "Eligibility evidence has not been reviewed.";
      const matchReasons = [
        ...(j.profileRelevance?.reasons || []),
        ...(j.searchMatchReasons || []),
      ]
        .slice(0, 3)
        .join(" · ");
      const matchNote = matchReasons
        ? `<small class="cell-sub" title="${escapeHtml(matchReasons)}">${escapeHtml(matchReasons)}</small>`
        : "";
      const decisionClass =
        eligibilityDecision === "fail"
          ? "eligibility-blocked"
          : eligibilityDecision === "pass"
            ? "eligibility-ok"
            : "eligibility-unknown";
      return `<tr><td><input class="job-select" type="checkbox" value="${j.id}" aria-label="Select ${escapeHtml(j.title)}"></td><td><div class="role-cell"><div class="company-logo ${j.logoClass || "logo-green"}">${escapeHtml(j.company.slice(0, 1).toUpperCase())}</div><div><strong>${escapeHtml(j.title)}</strong><span>${escapeHtml(j.company)} ${j.demo ? '<em class="sample-inline">EXAMPLE</em>' : ""}</span>${matchNote}${sourceBadge}</div></div></td><td>${escapeHtml(j.location)}</td><td><span class="pay-main">${escapeHtml(j.compensation || "Not disclosed")}</span><small class="cell-sub">${j.compensation ? "Evidence not verified" : "Not disclosed"}</small></td><td><span class="fit-pill ${fit.cls}">${fit.label}</span><small class="cell-sub">${fit.score}/100 relevance</small></td><td><span class="eligibility-pill ${decisionClass}" title="${escapeHtml(eligibilitySummary)}">${eligibilityDecision === "pass" ? "Eligibility pass" : eligibilityDecision === "fail" ? "Eligibility fail" : "Needs review"}</span><small class="cell-sub">${escapeHtml(eligibilitySummary)}</small></td><td><select class="status-select" data-status-id="${j.id}">${["new", "saved", "review", "applied", "interview", "offer", "rejected"].map((v) => `<option value="${v}" ${j.status === v ? "selected" : ""}>${statusLabel(v)}</option>`).join("")}</select></td><td><button class="row-more" data-open-job="${j.id}" title="Review role">···</button></td></tr>`;
    })
    .join("");
  document
    .querySelectorAll(".job-select")
    .forEach((x) => x.addEventListener("change", updateBulkBar));
  document
    .querySelectorAll("[data-status-id]")
    .forEach((x) =>
      x.addEventListener("change", (e) =>
        setJobStatus(e.target.dataset.statusId, e.target.value),
      ),
    );
  document
    .querySelectorAll("[data-open-job]")
    .forEach((x) =>
      x.addEventListener("click", (e) =>
        openReview(e.currentTarget.dataset.openJob),
      ),
    );
  updateBulkBar();
}
function renderApplications() {
  const tracked = state.jobs.filter((j) => j.status !== "new");
  const filtered =
    appFilter === "all"
      ? tracked
      : tracked.filter((j) =>
          appFilter === "saved"
            ? j.status === "saved"
            : appFilter === "review"
              ? j.status === "review"
              : appFilter === "applied"
                ? j.status === "applied"
                : j.status === "interview",
        );
  document.getElementById("all-app-count").textContent = tracked.length;
  document.getElementById("saved-app-count").textContent = tracked.filter(
    (j) => j.status === "saved",
  ).length;
  document.getElementById("review-app-count").textContent = tracked.filter(
    (j) => j.status === "review",
  ).length;
  document.getElementById("applied-app-count").textContent = tracked.filter(
    (j) => j.status === "applied",
  ).length;
  document.getElementById("interview-app-count").textContent = tracked.filter(
    (j) => j.status === "interview",
  ).length;
  document.getElementById("empty-apps").style.display = tracked.length
    ? "none"
    : "block";
  const pending = state.pendingEmailUpdates || [];
  const cards = filtered
    .map((j) => {
      const fit = fitInfo(j),
        app = (state.applications || []).find((x) => x.id === j.applicationId),
        history = j.statusHistory || [];
      const workflowState = app
        ? `<span class="tracker-workflow">Application workflow: ${escapeHtml(app.state.replaceAll("_", " "))}</span>`
        : "";
      const evidence = app?.submissionEvidence
        ? `<div class="tracker-evidence"><strong>Submission confirmed · ${escapeHtml(new Date(app.submittedAt || Date.now()).toLocaleString())}</strong><span>${escapeHtml(app.submissionEvidence.confirmationText || app.submissionEvidence.url || "Success signal observed on employer form")}</span></div>`
        : "";
      const timeline = [...history]
        .slice(-4)
        .reverse()
        .map(
          (h) =>
            `<li><span>${escapeHtml(statusLabel(h.status))}</span><small>${escapeHtml(new Date(h.at).toLocaleString())}${h.source ? ` · ${escapeHtml(h.source)}` : ""}</small></li>`,
        )
        .join("");
      const suggestions = pending
        .filter((x) => x.jobId === j.id)
        .map(
          (x) =>
            `<div class="email-suggestion"><strong>Email suggests: ${escapeHtml(statusLabel(x.status))}</strong><span>${escapeHtml(x.subject)}${x.date ? ` · ${escapeHtml(x.date)}` : ""}</span>${x.excerpt ? `<small>${escapeHtml(x.excerpt)}</small>` : ""}${x.sourceLink ? `<a href="${escapeHtml(x.sourceLink)}" target="_blank" rel="noreferrer">Open message</a>` : ""}<div><button class="text-button" data-confirm-email="${escapeHtml(x.id)}">Confirm update</button><button class="text-button muted" data-dismiss-email="${escapeHtml(x.id)}">Dismiss</button></div></div>`,
        )
        .join("");
      return `<article class="application-card"><div class="app-card-top"><div class="company-logo ${j.logoClass || "logo-green"}">${escapeHtml(j.company.slice(0, 1).toUpperCase())}</div><span class="status-badge status-${j.status}">${statusLabel(j.status)}</span></div><h3>${escapeHtml(j.title)}</h3><p>${escapeHtml(j.company)} · ${escapeHtml(j.location)}</p><div class="app-card-info"><span>${escapeHtml(j.compensation || "Pay not disclosed")}</span><span class="fit-pill ${fit.cls}">${fit.label}</span></div>${workflowState}${evidence}${suggestions}${timeline ? `<details class="tracker-history"><summary>Status history</summary><ol>${timeline}</ol></details>` : ""}<div class="app-card-footer"><span>Updated ${new Date(j.updatedAt || Date.now()).toLocaleDateString()}</span><button class="text-button" data-open-job="${j.id}">Review role →</button></div></article>`;
    })
    .join("");
  document.getElementById("application-cards").innerHTML = cards;
  document.getElementById("add-email-update").disabled = tracked.length === 0;
  document
    .querySelectorAll("[data-open-job]")
    .forEach((x) =>
      x.addEventListener("click", (e) =>
        openReview(e.currentTarget.dataset.openJob),
      ),
    );
  document
    .querySelectorAll("[data-confirm-email]")
    .forEach((x) =>
      x.addEventListener("click", () =>
        confirmEmailUpdate(x.dataset.confirmEmail),
      ),
    );
  document.querySelectorAll("[data-dismiss-email]").forEach((x) =>
    x.addEventListener("click", () => {
      state.pendingEmailUpdates = state.pendingEmailUpdates.filter(
        (u) => u.id !== x.dataset.dismissEmail,
      );
      persist();
    }),
  );
}
function updateBulkBar() {
  const selected = [...document.querySelectorAll(".job-select:checked")].map(
    (x) => x.value,
  );
  document.getElementById("selected-count").textContent =
    `${selected.length} selected`;
  document
    .getElementById("bulk-bar")
    .classList.toggle("visible", selected.length > 0);
}
function setJobStatus(id, status, source = "Manual update") {
  const j = state.jobs.find((x) => x.id === id);
  if (!j) return;
  const at = new Date().toISOString();
  if (!j.statusHistory?.length)
    j.statusHistory = [
      {
        status: j.status,
        at: j.updatedAt || at,
        source: "Existing tracker status",
      },
    ];
  if (j.status !== status)
    (j.statusHistory ||= []).push({ status, at, source });
  j.status = status;
  j.updatedAt = at;
  addActivity(
    `${j.title} at ${j.company} moved to ${statusLabel(status)}${source === "Manual update" ? "" : ` (${source})`}`,
  );
  persist();
  showToast(`Status updated: ${statusLabel(status)}`);
}
function confirmEmailUpdate(id) {
  const update = (state.pendingEmailUpdates || []).find((x) => x.id === id);
  if (!update) return;
  setJobStatus(update.jobId, update.status, "email update confirmed by you");
  state.pendingEmailUpdates = state.pendingEmailUpdates.filter(
    (x) => x.id !== id,
  );
  persist();
}
function openReview(id) {
  const j = state.jobs.find((x) => x.id === id);
  if (!j) return;
  reviewJobId = id;
  document.getElementById("review-title").textContent =
    `${j.title} · ${j.company}`;
  const profile = state.profile;
  const data = [
    ["Name", profile.fullname],
    ["Email", profile.email],
    ["Phone", profile.phone],
    ["Current location", `${profile.city}, ${profile.country}`],
    ["Degree", profile.degree],
    ["Graduation", profile.grad],
    ["Internship experience", profile.experience],
    [
      "Work authorization",
      "India only; overseas roles require employer sponsorship",
    ],
    ["Target role fit", j.role],
    ["Eligibility evidence", eligibilityLabel(j.eligibility)],
  ];
  const gates = j.eligibilityReview?.gates || {};
  const relevance = j.profileRelevance || {};
  const relevanceHtml = `<h3>Profile relevance · ${Number.isFinite(relevance.score) ? relevance.score : Number.isFinite(j.searchRank) ? j.searchRank : scoreJob(j)}/100</h3><div class="review-gates">${(relevance.reasons?.length ? relevance.reasons : j.searchMatchReasons || ["No profile-specific match evidence recorded yet."]).map((reason) => `<div class="review-gate"><p>${escapeHtml(reason)}</p></div>`).join("")}</div>`;
  const gateHtml = Object.entries(gates)
    .map(
      ([key, gate]) =>
        `<div class="review-gate"><strong>${escapeHtml(key.replace(/[A-Z]/g, " $&"))}</strong><span class="gate-${escapeHtml(gate.status)}">${escapeHtml(gate.status)}</span><p>${escapeHtml(gate.reason)}</p><small>${escapeHtml(gate.evidence)}</small></div>`,
    )
    .join("");
  document.getElementById("review-content").innerHTML =
    `<div class="review-job-summary"><strong>${escapeHtml(j.location)}</strong><span>${escapeHtml(j.compensation || "Compensation not provided")}</span><p>${escapeHtml(j.description || "No job description saved yet.")}</p></div>${relevanceHtml}${gateHtml ? `<h3>Eligibility checks · ${escapeHtml(j.eligibilityReview.decision)}</h3><div class="review-gates">${gateHtml}</div>` : ""}<h3>Profile facts available for this application</h3><div class="review-facts">${data.map(([k, v]) => `<div><span>${escapeHtml(k)}</span><strong>${escapeHtml(v || "Not provided")}</strong></div>`).join("")}</div><div class="inline-note warning-note"><span>!</span><p>Northstar will open the supported employer form in your browser and fill only recognized profile fields. Review and edit answers there; nothing is submitted. Required unknown questions remain for you to answer.</p></div>`;
  const application = (state.applications || []).find(
    (item) => item.id === j.applicationId,
  );
  const terminalApplication =
    application &&
    [
      "submitted",
      "tracking",
      "interview",
      "rejected_by_employer",
      "closed",
    ].includes(application.state);
  document.getElementById("prepare-application").disabled =
    !supportedApplyUrl(j.url) ||
    j.demo ||
    j.eligibilityReview?.decision === "fail" ||
    !!terminalApplication;
  document.getElementById("prepare-application").textContent =
    terminalApplication
      ? "Application already submitted"
      : application
        ? "Prepare again in browser"
        : "Prepare form in browser";
  renderApplicationPreparation(application);
  const dlg = document.getElementById("review-dialog");
  if (!dlg.open) dlg.showModal();
}
function renderApplicationPreparation(application, message = "") {
  const box = document.getElementById("application-preparation-status");
  if (!box) return;
  if (!application) {
    box.innerHTML = message
      ? `<div class="inline-note warning-note"><span>!</span><p>${escapeHtml(message)}</p></div>`
      : "";
    return;
  }
  const barriers = application.humanBarriers || [];
  const unresolved = application.unresolvedRequired || [];
  const fieldCards = (application.fields || [])
    .map((field, index) => {
      const key = `${field.frameIndex}:${field.index}`;
      const common = `data-answer-frame="${field.frameIndex}" data-answer-index="${field.index}"`;
      let editor;
      if (field.sensitive)
        editor = `<span class="prepared-option">${field.value ? "Value entered in browser; the value is hidden from Northstar. Verify it directly in the employer browser." : "Enter this value directly in the employer browser; Northstar will not read or store it."}</span>`;
      else if (field.tag === "select")
        editor = `<select ${common} data-answer="select"><option value="">Choose an option</option>${(field.options || []).map((option) => `<option value="${escapeHtml(option.value)}" ${field.value === option.value ? "selected" : ""}>${escapeHtml(option.label)}</option>`).join("")}</select>`;
      else if (field.type === "checkbox")
        editor = `<label class="checkbox-field answer-checkbox"><input type="checkbox" ${common} data-answer="checkbox" ${field.value === "checked" ? "checked" : ""}><span>${field.value === "checked" ? "Selected" : "Not selected"}</span></label>`;
      else if (field.type === "radio")
        editor = `<span class="prepared-option">${escapeHtml(field.optionValue || field.value || "Option")}${field.value === "checked" ? " · selected" : ""} — choose this in the employer browser, then refresh</span>`;
      else if (field.type === "file")
        editor = `<span class="prepared-option">${escapeHtml(field.value || "No file attached; choose a resume in your profile and prepare again.")}</span>`;
      else if (field.tag === "textarea")
        editor = `<textarea ${common} data-answer="text">${escapeHtml(field.value || "")}</textarea>`;
      else
        editor = `<input ${common} data-answer="text" type="${["email", "tel", "url", "number", "date", "text"].includes(field.type) ? field.type : "text"}" value="${escapeHtml(field.value || "")}">`;
      return `<div class="prepared-field" data-answer-key="${escapeHtml(key)}"><strong>${escapeHtml(field.group ? `${field.group} · ${field.label}` : field.label || `Field ${index + 1}`)}</strong>${editor}<small>${escapeHtml(field.status)}${field.source ? ` · ${escapeHtml(field.source)}` : ""}${field.required ? " · required" : ""}</small></div>`;
    })
    .join("");
  const ready =
    application.state === "awaiting_user_review" &&
    !unresolved.length &&
    !barriers.length;
  const submitted = application.state === "submitted";
  const draftable = (application.fields || []).some((field) => {
    const label = `${field.group || ""} ${field.label || ""} ${field.name || ""}`;
    return (
      (field.type === "textarea" ||
        (field.type === "text" &&
          /why|tell us|describe|explain|interest|motivation|experience|challenge|achievement|project|strength|contribution|about you|cover letter|additional information|question/i.test(
            label,
          ))) &&
      !/^\s*(do you|are you|have you|can you|will you|would you|is there|has there)\b/i.test(
        label,
      ) &&
      !field.value &&
      !field.sensitive &&
      !/email|phone|address|salary|compensation|authorization|visa|sponsor|gender|race|ethnicity|disability|veteran|birth|\bdob\b|\bssn\b|passport|password|captcha|security code|consent|agree|terms/i.test(
        label,
      )
    );
  });
  const drafts = application.aiDrafts || [];
  const draftCards = drafts
    .map(
      (draft) =>
        `<div class="prepared-field"><label class="checkbox-field"><input type="checkbox" data-ai-draft-check="${escapeHtml(draft.id)}"><span><strong>${escapeHtml(draft.label)}</strong></span></label><textarea maxlength="1200" data-ai-draft-answer="${escapeHtml(draft.id)}">${escapeHtml(draft.answer)}</textarea><small>AI suggestion · evidence: ${escapeHtml(draft.factLabels.join(", "))} · ${escapeHtml(draft.provider)} / ${escapeHtml(draft.model)}</small></div>`,
    )
    .join("");
  box.innerHTML = `<section class="prepared-summary"><strong>${escapeHtml(application.ats || "ATS")} form · ${escapeHtml(application.state || "prepared")} · revision ${application.revision}</strong><p>${escapeHtml(message || (submitted ? "A submission confirmation was recorded." : "Review and edit the answers below. Approval applies only to this exact revision."))}</p>${barriers.map((item) => `<p class="gate-fail">Paused: ${escapeHtml(item.label || item.type)}</p>`).join("")}${unresolved.length ? `<p class="gate-review">Required answers still need your input: ${unresolved.map(escapeHtml).join(", ")}</p>` : ""}${submitted ? "" : `<button type="button" class="button button-outline" id="refresh-application-form">Refresh from employer browser</button><button type="button" class="button button-outline" id="save-application-answers">Save edited answers</button>${draftable && application.state === "awaiting_user_review" && !barriers.length ? `<p class="profile-health-copy">AI drafting sends the job question, posting description, and confirmed project, skills, experience, and education facts to your selected model provider. Ollama stays on this computer. Drafts stay here until you select and save them.</p><button type="button" class="button button-outline" id="draft-application-answers">Draft eligible answers with AI</button>` : ""}`}</section><div class="prepared-fields">${fieldCards}</div>${drafts.length ? `<section class="prepared-summary"><strong>AI answer suggestions · review before use</strong><p>These suggestions are not in the employer form. Check the answers you want to use; you can edit each one first. Evidence labels show which confirmed profile facts the model cited.</p><div class="prepared-fields">${draftCards}</div><button type="button" class="button button-secondary" id="use-selected-ai-drafts">Use selected answers in form</button></section>` : ""}${ready ? `<section class="prepared-approval"><label class="checkbox-field"><input type="checkbox" id="application-approve-check"><span>I reviewed this application’s current answers and want Northstar to submit this application now.</span></label><button type="button" class="button button-primary" id="approve-submit-application" disabled>Approve and submit this application</button></section>` : ""}`;
  document
    .getElementById("refresh-application-form")
    ?.addEventListener("click", () =>
      refreshPreparedApplication(application.id),
    );
  document
    .getElementById("save-application-answers")
    ?.addEventListener("click", () => savePreparedAnswers(application));
  document
    .getElementById("draft-application-answers")
    ?.addEventListener("click", () => draftApplicationAnswers(application));
  document
    .getElementById("use-selected-ai-drafts")
    ?.addEventListener("click", () => useSelectedAiDrafts(application));
  document
    .getElementById("application-approve-check")
    ?.addEventListener("change", (event) => {
      document.getElementById("approve-submit-application").disabled =
        !event.currentTarget.checked;
    });
  document
    .getElementById("approve-submit-application")
    ?.addEventListener("click", () => approveAndSubmit(application));
}
async function savePreparedAnswers(application, aiDraftValues = {}) {
  try {
    const fields = (application.fields || []).map((field) => {
      const selector = `[data-answer-frame="${field.frameIndex}"][data-answer-index="${field.index}"]`;
      const editor = document.querySelector(selector);
      const value =
        editor?.dataset.answer === "checkbox"
          ? editor.checked
            ? "checked"
            : ""
          : editor?.value;
      return {
        ...field,
        value:
          aiDraftValues[`${field.frameIndex}:${field.index}`] ??
          value ??
          field.value ??
          "",
      };
    });
    const response = await fetch(
      `/api/applications/${encodeURIComponent(application.id)}/answers`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fields,
          selectedAiDrafts: Object.keys(aiDraftValues),
        }),
      },
    );
    const result = await response.json();
    if (!response.ok)
      throw new Error(result.error || "Could not save edited answers");
    state.applications = (state.applications || []).map((item) =>
      item.id === application.id ? result.application : item,
    );
    persist();
    renderApplicationPreparation(result.application, result.message);
    showToast("Answers saved as a new review revision");
  } catch (error) {
    showToast(error.message);
  }
}
async function draftApplicationAnswers(application) {
  const button = document.getElementById("draft-application-answers");
  if (button) {
    button.disabled = true;
    button.textContent = "Drafting from confirmed facts…";
  }
  try {
    const response = await fetch(
      `/api/applications/${encodeURIComponent(application.id)}/draft-answers`,
      { method: "POST" },
    );
    const result = await response.json();
    if (!response.ok)
      throw new Error(result.error || "Could not draft answers");
    application.aiDrafts = result.drafts || [];
    state.applications = (state.applications || []).map((item) =>
      item.id === application.id ? application : item,
    );
    persist();
    renderApplicationPreparation(application, result.message);
    showToast(
      result.privacy === "local"
        ? "Drafts generated locally with Ollama"
        : "Drafts generated by the selected hosted provider",
    );
  } catch (error) {
    renderApplicationPreparation(application, error.message);
    showToast(error.message);
  }
}
async function useSelectedAiDrafts(application) {
  const values = {};
  for (const check of document.querySelectorAll(
    "[data-ai-draft-check]:checked",
  )) {
    const id = check.dataset.aiDraftCheck;
    const editor = [
      ...document.querySelectorAll("[data-ai-draft-answer]"),
    ].find((item) => item.dataset.aiDraftAnswer === id);
    const draft = (application.aiDrafts || []).find((item) => item.id === id);
    if (editor && draft) values[id] = editor.value.trim();
  }
  if (!Object.keys(values).length)
    return showToast("Select the AI suggestions you have reviewed");
  const ok = confirm(
    "Place the selected, editable AI answers into the open employer form? You will review the form again before any submission.",
  );
  if (!ok) return;
  for (const field of application.fields || []) {
    const id = `${field.frameIndex}:${field.index}`;
    if (Object.hasOwn(values, id)) {
      const editor = document.querySelector(
        `[data-answer-frame="${field.frameIndex}"][data-answer-index="${field.index}"]`,
      );
      if (editor) editor.value = values[id];
    }
  }
  await savePreparedAnswers(application, values);
}
async function approveAndSubmit(application) {
  const button = document.getElementById("approve-submit-application");
  if (!button) return;
  button.disabled = true;
  button.textContent = "Checking reviewed form…";
  try {
    const response = await fetch(
      `/api/applications/${encodeURIComponent(application.id)}/approve-submit`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmedByUser:
            document.getElementById("application-approve-check")?.checked ===
            true,
          revision: application.revision,
        }),
      },
    );
    const result = await response.json();
    if (result.application)
      state.applications = (state.applications || []).map((item) =>
        item.id === application.id ? result.application : item,
      );
    if (!response.ok) {
      if (result.application)
        renderApplicationPreparation(result.application, result.error);
      throw new Error(result.error || "Could not submit this application");
    }
    const job = state.jobs.find((item) => item.id === application.jobId);
    if (job && result.application.state === "submitted") {
      job.appliedAt = result.application.submittedAt;
      setJobStatus(job.id, "applied", "verified employer success signal");
    }
    addActivity(
      result.application.state === "submitted"
        ? `Submitted application to ${job?.company || application.ats}`
        : "Submission outcome needs a manual check",
    );
    persist();
    renderApplicationPreparation(result.application, result.message);
    showToast(result.message);
  } catch (error) {
    showToast(error.message);
    if (document.getElementById("approve-submit-application"))
      document.getElementById("approve-submit-application").disabled = false;
  }
}
async function prepareSelectedApplication() {
  const job = state.jobs.find((item) => item.id === reviewJobId);
  if (!job || !localServiceAvailable)
    return showToast("Start the local server before preparing a form");
  const button = document.getElementById("prepare-application");
  button.disabled = true;
  button.textContent = "Opening form…";
  try {
    await localSaveQueue;
    const response = await fetch("/api/applications/prepare", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobId: job.id }),
    });
    const result = await response.json();
    if (!response.ok)
      throw new Error(result.error || "Could not prepare this form");
    state.applications = [...(state.applications || []), result.application];
    job.applicationId = result.application.id;
    job.status = "review";
    addActivity(
      `Prepared ${job.title} at ${job.company} in ${result.application.ats}`,
    );
    persist();
    renderApplicationPreparation(result.application, result.message);
    showToast("Form opened in your browser for review");
  } catch (error) {
    renderApplicationPreparation(null, error.message);
    showToast(error.message);
  } finally {
    button.disabled =
      !supportedApplyUrl(job.url) || job.eligibilityReview?.decision === "fail";
    button.textContent = "Prepare form in browser";
  }
}
async function refreshPreparedApplication(id) {
  try {
    const response = await fetch(
      `/api/applications/${encodeURIComponent(id)}/refresh`,
      { method: "POST" },
    );
    const result = await response.json();
    if (!response.ok)
      throw new Error(result.error || "Could not refresh the form review");
    state.applications = (state.applications || []).map((item) =>
      item.id === id ? result.application : item,
    );
    renderApplicationPreparation(result.application, result.message);
    persist();
  } catch (error) {
    showToast(error.message);
  }
}
function saveJobFromForm(form) {
  const fd = new FormData(form),
    job = Object.fromEntries(fd.entries());
  job.id = crypto.randomUUID();
  job.status = "new";
  job.updatedAt = new Date().toISOString();
  job.demo = false;
  job.description = job.description || "";
  job.skills = "";
  job.score = 0;
  state.jobs.unshift(job);
  addActivity(`Added ${job.title} at ${job.company}`);
  persist();
  document.getElementById("job-dialog").close();
  form.reset();
  showToast("Job added to your workspace");
}
function parseCSV(text) {
  const rows = [];
  let row = [],
    field = "",
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i],
      n = text[i + 1];
    if (quoted && c === '"' && n === '"') {
      field += '"';
      i++;
    } else if (c === '"') quoted = !quoted;
    else if (c === "," && !quoted) {
      row.push(field);
      field = "";
    } else if ((c === "\n" || c === "\r") && !quoted) {
      if (c === "\r" && n === "\n") i++;
      row.push(field);
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  if (!rows.length) return [];
  const headers = rows.shift().map((h) =>
    h
      .trim()
      .toLowerCase()
      .replace(/[ _-]+/g, ""),
  );
  const aliases = {
    title: ["title", "jobtitle", "role"],
    company: ["company", "employer"],
    role: ["rolefamily", "category", "role"],
    location: ["location", "city", "arrangement"],
    compensation: ["compensation", "salary", "pay"],
    eligibility: ["eligibility", "workauthorization"],
    source: ["source", "jobsource"],
    url: ["url", "joburl", "link"],
    description: ["description", "jobdescription", "notes"],
    skills: ["skills", "keywords"],
  };
  return rows
    .map((values) => {
      const o = {};
      Object.entries(aliases).forEach(([key, names]) => {
        const ix = headers.findIndex((h) => names.includes(h));
        if (ix >= 0) o[key] = values[ix] || "";
      });
      if (!o.title || !o.company) return null;
      const elig = (o.eligibility || "").toLowerCase();
      o.eligibility = /sponsor|visa/.test(elig)
        ? "sponsor"
        : /remote.*india|india.*remote/.test(elig)
          ? "remote"
          : /india eligible|india/.test(elig)
            ? "india"
            : /local.*only|not eligible/.test(elig)
              ? "blocked"
              : "unknown";
      o.role = o.role || "Software Engineering";
      o.id = crypto.randomUUID();
      o.status = "new";
      o.updatedAt = new Date().toISOString();
      o.demo = false;
      return o;
    })
    .filter(Boolean);
}
function downloadFile(filename, content, type = "text/plain") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 500);
}
function exportJobs(list) {
  downloadFile(
    "northstar-jobs.csv",
    exportJobsCsv(list),
    "text/csv;charset=utf-8",
  );
}
function handlePhoto(file) {
  if (!file) return;
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type))
    return showToast("Choose a PNG, JPEG, or WebP image");
  if (file.size > 600000)
    return showToast("Choose an image under 600 KB for this browser preview");
  const reader = new FileReader();
  reader.onload = () => {
    state.profile.photo = reader.result;
    persist();
    showToast("Workspace picture updated");
  };
  reader.readAsDataURL(file);
}
async function connectLocalService() {
  try {
    const health = await fetch("/api/health");
    if (!health.ok) return;
    localServiceAvailable = true;
    const response = await fetch("/api/data");
    const payload = await response.json();
    if (
      payload.data?.profile &&
      Array.isArray(payload.data.jobs) &&
      payload.data.settings
    )
      state = {
        ...payload.data,
        profile: { ...defaultProfile, ...payload.data.profile },
        settings: { ...defaultSettings, ...payload.data.settings },
        coverLetterDrafts: payload.data.coverLetterDrafts || {},
        resumes: Array.isArray(payload.data.resumes)
          ? payload.data.resumes
          : [],
        applications: Array.isArray(payload.data.applications)
          ? payload.data.applications
          : [],
      };
    else {
      const saved = await fetch("/api/data", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(state),
      }).then((r) => r.json());
      if (saved.structuredProfile)
        state.structuredProfile = saved.structuredProfile;
    }
    const resumeResponse = await fetch("/api/resumes").then((r) => r.json());
    if (Array.isArray(resumeResponse.resumes))
      state.resumes = resumeResponse.resumes.map((r) => ({
        ...r,
        name: r.name || r.originalName,
        uploadedAt: r.uploadedAt || r.addedAt,
      }));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    populateProfile();
    populateSettings();
    renderAll();
    renderStructuredProfileEditor();
  } catch {
    localServiceAvailable = false;
  }
}
async function syncPublicBoards() {
  const button = document.getElementById("sync-jobs-btn");
  if (!localServiceAvailable)
    return showToast(
      "Start the Windows local server to sync public job boards",
    );
  const sources = state.settings.sources || [];
  if (!sources.length) {
    showToast("Add a supported public ATS board ID in Settings first");
    return go("settings");
  }
  button.disabled = true;
  button.textContent = "⟳ Syncing…";
  const status = document.getElementById("sync-status");
  if (status) status.textContent = "Fetching public job listings…";
  try {
    await localSaveQueue;
    const response = await fetch("/api/discover", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sources }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Source sync failed");
    state.jobs = state.jobs.filter((j) => !j.demo);
    state.jobs = mergeClientJobs(state.jobs, result.jobs || []);
    state.lastSync = result.syncedAt;
    state.lastSyncErrors = result.errors || [];
    if (localServiceAvailable) {
      const stored = await fetch("/api/data").then((r) => r.json());
      if (stored.data)
        state = {
          ...stored.data,
          profile: { ...defaultProfile, ...stored.data.profile },
          settings: { ...defaultSettings, ...stored.data.settings },
        };
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    renderAll();
    populateSettings();
    const problemText = (result.errors || []).length
      ? ` · ${result.errors.length} board(s) failed; see Settings.`
      : "";
    if (status)
      status.textContent = `Last sync: ${new Date(result.syncedAt).toLocaleString()} · ${result.jobs.length} postings fetched${problemText}`;
    showToast(`${result.jobs.length} postings fetched${problemText}`);
  } catch (error) {
    if (status) status.textContent = error.message;
    showToast(error.message);
  } finally {
    button.disabled = false;
    button.textContent = "⟳ Sync sources";
  }
}
async function searchJobsByPrompt(event) {
  event.preventDefault();
  const prompt = document.getElementById("agent-search-prompt").value.trim(),
    button = document.getElementById("agent-search-submit"),
    status = document.getElementById("agent-search-status");
  if (!localServiceAvailable)
    return showToast(
      "Start Northstar with open-northstar.cmd before searching",
    );
  if (!prompt) return;
  readSettingsForm();
  persist();
  const providers = state.settings.freeJobSources || [];
  if (!providers.length && !(state.settings.sources || []).length) {
    status.textContent =
      "Enable Remotive or Arbeitnow in Settings, or configure company boards.";
    return;
  }
  button.disabled = true;
  button.textContent = "Searching…";
  status.textContent =
    "Searching enabled public feeds and configured company boards…";
  try {
    await localSaveQueue;
    const response = await fetch("/api/jobs/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt, providers }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Search failed");
    const stored = await fetch("/api/data").then((r) => r.json());
    if (stored.data)
      state = {
        ...stored.data,
        profile: { ...defaultProfile, ...stored.data.profile },
        settings: { ...defaultSettings, ...stored.data.settings },
        coverLetterDrafts: stored.data.coverLetterDrafts || {},
        resumes: Array.isArray(stored.data.resumes) ? stored.data.resumes : [],
        applications: Array.isArray(stored.data.applications)
          ? stored.data.applications
          : [],
      };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    renderAll();
    populateSettings();
    const details = (result.sources || [])
      .map(
        (x) => `${x.source}: ${x.error ? "unavailable" : `${x.count} found`}`,
      )
      .join(" · ");
    status.textContent = `Added ${result.matches} matching posting(s). ${details}`;
    showToast(`${result.matches} matching jobs added`);
  } catch (error) {
    status.textContent = error.message;
    showToast(error.message);
  } finally {
    button.disabled = false;
    button.textContent = "Search and add";
  }
}
function openExternalJobSearch(provider) {
  const prompt =
    document.getElementById("agent-search-prompt").value.trim() ||
    "entry level software engineer DevOps AI ML";
  const url =
    provider === "linkedin"
      ? `https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent(prompt)}`
      : `https://www.google.com/search?ibp=htl;jobs&q=${encodeURIComponent(prompt)}`;
  window.open(url, "_blank", "noopener,noreferrer");
}
function mergeClientJobs(existing, incoming) {
  const byUrl = new Map(existing.filter((j) => j.url).map((j) => [j.url, j]));
  const additions = [];
  for (const item of incoming) {
    const job = {
      ...item,
      eligibility: item.eligibility || "unknown",
      compensation: item.compensation || "",
      status: "new",
      updatedAt: new Date().toISOString(),
      demo: false,
    };
    const old = job.url && byUrl.get(job.url);
    if (old)
      Object.assign(old, {
        description: job.description || old.description,
        location: job.location || old.location,
        source: job.source,
        sourceName: job.sourceName || old.sourceName,
        sourceUrl: job.sourceUrl || old.sourceUrl,
        postedAt: job.postedAt,
        eligibility: job.eligibility,
      });
    else {
      additions.push(job);
      if (job.url) byUrl.set(job.url, job);
    }
  }
  return [...additions, ...existing];
}
function setGmailStatus(message) {
  const el = document.getElementById("gmail-sync-status");
  if (el) el.textContent = message;
  document.getElementById("gmail-sync").disabled = !gmailAccessToken;
  document.getElementById("gmail-disconnect").disabled = !gmailAccessToken;
}
function stopGmailAutoSync() {
  if (gmailSyncTimer) clearInterval(gmailSyncTimer);
  gmailSyncTimer = null;
}
function configureGmailAutoSync() {
  stopGmailAutoSync();
  if (!state.settings.gmailAutoSync || !gmailAccessToken) return;
  if (Date.now() > gmailAccessExpiresAt - 30000) {
    gmailAccessToken = null;
    setGmailStatus(
      "Gmail access expired. Connect again to resume automatic sync.",
    );
    return;
  }
  gmailSyncTimer = setInterval(
    () => {
      if (!gmailAccessToken) {
        stopGmailAutoSync();
        return;
      }
      if (Date.now() > gmailAccessExpiresAt - 30000) {
        gmailAccessToken = null;
        stopGmailAutoSync();
        setGmailStatus(
          "Automatic sync stopped because Gmail access expired. Select Connect Gmail to resume.",
        );
        return;
      }
      syncGmailInbox(true);
    },
    15 * 60 * 1000,
  );
  setGmailStatus(
    "Automatic sync is on for this session. Inbox checks run every 15 minutes while authorization remains valid.",
  );
}
function loadGoogleIdentity() {
  if (globalThis.google?.accounts?.oauth2) return Promise.resolve();
  if (googleIdentityLoading) return googleIdentityLoading;
  googleIdentityLoading = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = () =>
      globalThis.google?.accounts?.oauth2
        ? resolve()
        : reject(new Error("Google sign-in library did not load"));
    script.onerror = () =>
      reject(new Error("Could not load Google sign-in library"));
    document.head.appendChild(script);
  }).finally(() => {
    googleIdentityLoading = null;
  });
  return googleIdentityLoading;
}
function requestGmailAccessToken(clientId) {
  return new Promise((resolve, reject) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: "https://www.googleapis.com/auth/gmail.readonly",
      callback: (response) => {
        if (response.error) {
          reject(new Error(response.error_description || response.error));
          return;
        }
        gmailAccessToken = response.access_token;
        gmailAccessExpiresAt =
          Date.now() + Number(response.expires_in || 3600) * 1000;
        resolve();
      },
      error_callback: (error) =>
        reject(new Error(error.message || "Google authorization was closed.")),
    });
    client.requestAccessToken({ prompt: "" });
  });
}
async function gmailApi(path, params = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    for (const item of Array.isArray(value) ? value : [value])
      query.append(key, String(item));
  }
  const response = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/${path}${query.size ? `?${query}` : ""}`,
    { headers: { Authorization: `Bearer ${gmailAccessToken}` } },
  );
  const body = await response.json().catch(() => ({}));
  if (response.status === 401) {
    gmailAccessToken = null;
    throw new Error(
      "Google access expired. Select Connect Gmail to authorize another sync.",
    );
  }
  if (!response.ok)
    throw new Error(
      body.error?.message || `Gmail request failed (${response.status})`,
    );
  return body;
}
function classifyEmailUpdate(subject, snippet) {
  const text = `${subject} ${snippet}`.toLowerCase();
  if (
    /\b(offer letter|job offer|employment offer|pleased to offer|congratulations.{0,30}offer)\b/.test(
      text,
    )
  )
    return "offer";
  if (
    /\b(interview|schedule.{0,20}(call|discussion|round)|availability.{0,25}(chat|call|interview)|technical round)\b/.test(
      text,
    )
  )
    return "interview";
  if (
    /\b(not moving forward|regret to inform|unfortunately.{0,50}(not|unable)|not selected|will not be proceeding|application.{0,20}rejected)\b/.test(
      text,
    )
  )
    return "rejected";
  if (
    /\b(application received|thanks for applying|thank you for applying|application submitted|received your application|application confirmation)\b/.test(
      text,
    )
  )
    return "applied";
  return "";
}
function matchEmailToJob(subject, snippet, sender) {
  const normalized = `${subject} ${snippet} ${sender}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  const hay = ` ${normalized} `;
  const candidates = state.jobs.filter((job) => {
    const company = String(job.company || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
    return (
      job.status !== "new" &&
      !job.demo &&
      company &&
      hay.includes(` ${company} `)
    );
  });
  if (candidates.length === 1) return candidates[0];
  const roleMatches = candidates.filter(
    (job) => job.title && hay.includes(job.title.toLowerCase()),
  );
  return roleMatches.length === 1 ? roleMatches[0] : null;
}
async function syncGmailInbox(quiet = false) {
  if (gmailSyncRunning) return;
  if (!gmailAccessToken || Date.now() > gmailAccessExpiresAt - 30000) {
    gmailAccessToken = null;
    stopGmailAutoSync();
    setGmailStatus(
      "Access expired. Select Connect Gmail to authorize another sync.",
    );
    if (!quiet) showToast("Reconnect Gmail to sync");
    return;
  }
  gmailSyncRunning = true;
  const button = document.getElementById("gmail-sync");
  button.disabled = true;
  button.textContent = "Syncing…";
  try {
    const profile = await gmailApi("profile");
    gmailAccountEmail = profile.emailAddress || "";
    const [list, alertList] = await Promise.all([
      gmailApi("messages", {
        q: 'newer_than:30d {application interview recruiter "next steps" assessment offer}',
        maxResults: "30",
        labelIds: ["INBOX"],
      }),
      gmailApi("messages", {
        q: "newer_than:30d label:jobalerts",
        maxResults: "30",
        labelIds: ["INBOX"],
      }),
    ]);
    const messageRefs = new Map();
    for (const item of list.messages || [])
      messageRefs.set(item.id, { ...item, isJobAlert: false });
    for (const item of alertList.messages || [])
      messageRefs.set(item.id, { ...item, isJobAlert: true });
    const messages = await Promise.all(
      [...messageRefs.values()].map(async (item) => {
        try {
          return await gmailApi(`messages/${encodeURIComponent(item.id)}`, {
            format: item.isJobAlert ? "full" : "metadata",
            metadataHeaders: ["Subject", "From", "Date"],
          }).then((message) => ({ ...message, isJobAlert: item.isJobAlert }));
        } catch {
          return null;
        }
      }),
    );
    if (quiet && !document.getElementById("gmail-auto-sync").checked) return;
    const seen = new Set(state.gmailSeenMessageIds || []);
    let created = 0,
      checked = 0,
      alertJobsAdded = 0,
      alertsNeedManualCheck = 0;
    for (const message of messages.filter(Boolean)) {
      if (!message.id || seen.has(message.id)) continue;
      checked += 1;
      const headers = Object.fromEntries(
        (message.payload?.headers || []).map((h) => [
          h.name.toLowerCase(),
          h.value,
        ]),
      );
      const subject = headers.subject || "(no subject)",
        snippet = String(message.snippet || "").slice(0, 600),
        status = classifyEmailUpdate(subject, snippet);
      if (message.isJobAlert) {
        const body = decodeGmailBody(message.payload);
        const jobs = parseJobAlert({
          id: message.id,
          subject,
          from: headers.from || "",
          date: headers.date || "",
          snippet,
          ...body,
        });
        seen.add(message.id);
        if (jobs.length) {
          state.jobs = mergeClientJobs(state.jobs || [], jobs);
          alertJobsAdded += jobs.length;
        } else {
          alertsNeedManualCheck += 1;
        }
        continue;
      }
      if (!status) {
        seen.add(message.id);
        continue;
      }
      const job = matchEmailToJob(subject, snippet, headers.from || "");
      if (!job) continue;
      seen.add(message.id);
      (state.pendingEmailUpdates ||= []).push({
        id: `gmail-${message.id}`,
        sourceMessageId: message.id,
        sourceLink: message.threadId
          ? `https://mail.google.com/mail/u/0/#all/${encodeURIComponent(message.threadId)}`
          : "",
        jobId: job.id,
        status,
        subject,
        excerpt: snippet,
        date: headers.date || "",
        createdAt: new Date().toISOString(),
      });
      created += 1;
    }
    state.gmailSeenMessageIds = [...seen].slice(-500);
    persist();
    setGmailStatus(
      `Checked ${checked} recent message(s)${gmailAccountEmail ? ` in ${gmailAccountEmail}` : ""}; ${created} status suggestion(s), ${alertJobsAdded} job alert link(s) added for manual review.${alertsNeedManualCheck ? ` ${alertsNeedManualCheck} alert(s) had no clear link; review them in Gmail.` : ""}${state.settings.gmailAutoSync ? " Session auto-sync remains on." : ""}`,
    );
    if (!quiet)
      showToast(`${created} email suggestion${created === 1 ? "" : "s"} added`);
  } catch (error) {
    if (!gmailAccessToken) stopGmailAutoSync();
    setGmailStatus(`Sync paused: ${error.message}`);
    if (!quiet) showToast(error.message);
  } finally {
    gmailSyncRunning = false;
    button.disabled = !gmailAccessToken;
    button.textContent = "Sync recent inbox";
  }
}
async function connectGmail() {
  let clientId = "";
  try {
    const config = await fetch("/api/config", { cache: "no-store" }).then((r) =>
      r.json(),
    );
    if (!config.gmailConfigured)
      throw new Error(
        "Gmail is not configured on the local server. Add GMAIL_CLIENT_ID to the private .env file beside server.mjs, then restart Northstar.",
      );
    clientId = String(config.gmailClientId || "").trim();
  } catch {
    return showToast(
      "Northstar local server is not responding. Start it with open-northstar.cmd.",
    );
  }
  if (!localServiceAvailable) {
    showToast(
      "Northstar local server is not responding. Start it with open-northstar.cmd.",
    );
    return;
  }
  if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(clientId)) {
    showToast(
      "Set GMAIL_CLIENT_ID in the private .env file in the Northstar folder, then restart the server.",
    );
    return;
  }
  const button = document.getElementById("gmail-connect");
  button.disabled = true;
  button.textContent = "Connecting…";
  setGmailStatus("Loading Google authorization…");
  try {
    await loadGoogleIdentity();
    await requestGmailAccessToken(clientId);
    setGmailStatus("Gmail connected. Syncing recent inbox messages…");
    await syncGmailInbox();
    configureGmailAutoSync();
  } catch (error) {
    setGmailStatus(`Not connected: ${error.message}`);
    showToast(error.message);
  } finally {
    button.disabled = false;
    button.textContent = "Connect Gmail";
  }
}
function disconnectGmail() {
  if (gmailAccessToken && globalThis.google?.accounts?.oauth2)
    google.accounts.oauth2.revoke(gmailAccessToken, () => {});
  stopGmailAutoSync();
  gmailAccessToken = null;
  gmailAccessExpiresAt = 0;
  gmailAccountEmail = "";
  state.settings.gmailAutoSync = false;
  document.getElementById("gmail-auto-sync").checked = false;
  persist();
  setGmailStatus(
    "Disconnected. The temporary access token was cleared; saved tracker suggestions remain.",
  );
}
function wireEvents() {
  document
    .querySelectorAll(".nav-item")
    .forEach((x) => x.addEventListener("click", () => go(x.dataset.view)));
  document
    .querySelectorAll("[data-go]")
    .forEach((x) => x.addEventListener("click", () => go(x.dataset.go)));
  document.getElementById("today-label").textContent = new Intl.DateTimeFormat(
    "en-IN",
    {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "Asia/Kolkata",
    },
  ).format(new Date());
  document
    .getElementById("find-jobs-btn")
    .addEventListener("click", () => go("jobs"));
  document
    .getElementById("sync-jobs-btn")
    .addEventListener("click", syncPublicBoards);
  document
    .getElementById("company-seed-search")
    .addEventListener("input", renderCompanyCatalog);
  document
    .getElementById("company-seed-add")
    .addEventListener("click", addSelectedCompanyBoards);
  document
    .getElementById("agent-search-form")
    .addEventListener("submit", searchJobsByPrompt);
  document
    .getElementById("google-jobs-search")
    .addEventListener("click", () => openExternalJobSearch("google"));
  document
    .getElementById("linkedin-jobs-search")
    .addEventListener("click", () => openExternalJobSearch("linkedin"));
  document
    .getElementById("add-job-btn")
    .addEventListener("click", () =>
      document.getElementById("job-dialog").showModal(),
    );
  document
    .getElementById("empty-add-job")
    .addEventListener("click", () =>
      document.getElementById("job-dialog").showModal(),
    );
  document.getElementById("job-form").addEventListener("submit", (e) => {
    e.preventDefault();
    saveJobFromForm(e.currentTarget);
  });
  document
    .getElementById("prepare-application")
    .addEventListener("click", prepareSelectedApplication);
  ["job-search", "filter-role", "filter-location", "filter-state"].forEach(
    (id) => document.getElementById(id).addEventListener("input", renderJobs),
  );
  document
    .getElementById("import-csv-btn")
    .addEventListener("click", () =>
      document.getElementById("csv-file").click(),
    );
  document.getElementById("csv-file").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const parsed = parseCSV(await file.text());
      state.jobs.unshift(...parsed);
      if (parsed.length)
        addActivity(`Imported ${parsed.length} roles from ${file.name}`);
      persist();
      showToast(`${parsed.length} jobs imported`);
    } catch {
      showToast("Could not read that CSV file");
    }
    e.target.value = "";
  });
  document
    .getElementById("export-csv-btn")
    .addEventListener("click", () => exportJobs(state.jobs));
  document
    .getElementById("export-applications")
    .addEventListener("click", () =>
      exportJobs(state.jobs.filter((j) => j.status !== "new")),
    );
  document.getElementById("add-email-update").addEventListener("click", () => {
    const eligible = state.jobs.filter((j) => j.status !== "new");
    const select = document.getElementById("email-update-job");
    select.innerHTML = eligible
      .map(
        (j) =>
          `<option value="${escapeHtml(j.id)}">${escapeHtml(j.company)} · ${escapeHtml(j.title)}</option>`,
      )
      .join("");
    if (eligible.length)
      document.getElementById("email-update-dialog").showModal();
  });
  document
    .querySelectorAll("[data-close-email-update]")
    .forEach((x) =>
      x.addEventListener("click", () =>
        document.getElementById("email-update-dialog").close(),
      ),
    );
  document
    .getElementById("email-update-form")
    .addEventListener("submit", (e) => {
      e.preventDefault();
      const data = new FormData(e.currentTarget);
      state.pendingEmailUpdates.push({
        id:
          globalThis.crypto?.randomUUID?.() ||
          `mail-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        jobId: data.get("jobId"),
        status: data.get("status"),
        subject: String(data.get("subject")).trim(),
        excerpt: String(data.get("excerpt")).trim(),
        date: String(data.get("date") || ""),
        createdAt: new Date().toISOString(),
      });
      e.currentTarget.reset();
      document.getElementById("email-update-dialog").close();
      persist();
      showToast("Email update saved for your review");
    });
  document.getElementById("select-all").addEventListener("change", (e) => {
    document
      .querySelectorAll(".job-select")
      .forEach((x) => (x.checked = e.target.checked));
    updateBulkBar();
  });
  document
    .getElementById("bulk-save")
    .addEventListener("click", () => bulkSet("saved"));
  document
    .getElementById("bulk-prepare")
    .addEventListener("click", () => bulkSet("review"));
  document.getElementById("bulk-clear").addEventListener("click", () => {
    document
      .querySelectorAll(".job-select")
      .forEach((x) => (x.checked = false));
    updateBulkBar();
  });
  function bulkSet(status) {
    const ids = [...document.querySelectorAll(".job-select:checked")].map(
      (x) => x.value,
    );
    ids.forEach((id) => setJobStatus(id, status, "Bulk update"));
    addActivity(`${ids.length} roles moved to ${statusLabel(status)}`);
    persist();
    showToast(`${ids.length} roles updated`);
  }
  document.getElementById("save-profile").addEventListener("click", () => {
    readProfileForm();
    addActivity("Updated profile details");
    persist();
    saveStructuredProfile();
    showToast("Profile saved on this device");
  });
  document
    .getElementById("profile-photo")
    .addEventListener("change", (e) => handlePhoto(e.target.files[0]));
  document.getElementById("resume-upload").addEventListener("change", (e) => {
    uploadResume(e.target.files[0]);
    e.target.value = "";
  });
  document.getElementById("resume-select").addEventListener("change", (e) => {
    const r = (state.resumes || []).find((x) => x.id === e.target.value);
    state.profile.activeResumeId = r?.id || "";
    state.profile.resume = r?.name || "";
    const field = document.getElementById("profile-resume");
    if (field) field.value = state.profile.resume;
    persist();
    showToast(r ? `Selected ${r.name}` : "No resume selected");
  });
  document.getElementById("remove-photo").addEventListener("click", () => {
    state.profile.photo = "";
    persist();
    showToast("Profile picture removed");
  });
  document
    .getElementById("save-settings")
    .addEventListener("click", async () => {
      readSettingsForm();
      persist();
      const modelSaved = await saveModelRoute();
      configureGmailAutoSync();
      showToast(
        modelSaved
          ? "Settings and model selection saved on this device"
          : "Search settings saved; finish the AI provider setup to use model features",
      );
    });
  document.getElementById("gmail-auto-sync").addEventListener("change", (e) => {
    state.settings.gmailAutoSync = e.currentTarget.checked;
    persist();
    if (e.currentTarget.checked) {
      if (gmailAccessToken) configureGmailAutoSync();
      else
        setGmailStatus(
          "Auto-sync is enabled for the next session. Connect Gmail to start it.",
        );
    } else {
      stopGmailAutoSync();
      setGmailStatus(
        gmailAccessToken
          ? "Automatic sync stopped. You can still sync manually."
          : "Automatic sync is off.",
      );
    }
  });
  document
    .getElementById("gmail-connect")
    .addEventListener("click", connectGmail);
  document
    .getElementById("gmail-sync")
    .addEventListener("click", syncGmailInbox);
  document
    .getElementById("gmail-disconnect")
    .addEventListener("click", disconnectGmail);
  document.getElementById("model-provider").addEventListener("change", () => {
    document.getElementById("ollama-url-label").hidden =
      document.getElementById("model-provider").value !== "ollama";
    updateModelOptions();
    updateProviderInfo();
    loadProviderModels();
  });
  document.getElementById("model-name").addEventListener("change", (event) => {
    document.getElementById("custom-model-label").hidden =
      event.currentTarget.value !== "__custom__";
    if (event.currentTarget.value === "__custom__")
      document.getElementById("custom-model-name").focus();
  });
  document
    .getElementById("save-provider-key")
    .addEventListener("click", saveModelKey);
  document
    .getElementById("test-provider")
    .addEventListener("click", testModelConnection);
  document.querySelectorAll("[data-app-filter]").forEach((x) =>
    x.addEventListener("click", () => {
      appFilter = x.dataset.appFilter;
      document
        .querySelectorAll("[data-app-filter]")
        .forEach((b) => b.classList.toggle("active", b === x));
      renderApplications();
    }),
  );
  document
    .getElementById("close-review")
    .addEventListener("click", () =>
      document.getElementById("review-dialog").close(),
    );
  document
    .getElementById("close-resume-review")
    .addEventListener("click", () =>
      document.getElementById("resume-review-dialog").close(),
    );
  document
    .getElementById("cancel-resume-review")
    .addEventListener("click", () =>
      document.getElementById("resume-review-dialog").close(),
    );
  document
    .getElementById("confirm-resume-facts")
    .addEventListener("click", confirmResumeFacts);
  document
    .getElementById("cancel-review")
    .addEventListener("click", () =>
      document.getElementById("review-dialog").close(),
    );
  document.getElementById("mark-review").addEventListener("click", () => {
    const j = state.jobs.find((x) => x.id === reviewJobId);
    if (j) {
      j.status = "review";
      j.updatedAt = new Date().toISOString();
      addActivity(`Reviewed application checklist for ${j.title}`);
      persist();
      showToast("Checklist marked for your review");
    }
    document.getElementById("review-dialog").close();
  });
  document
    .getElementById("download-backup")
    .addEventListener("click", () =>
      downloadFile(
        "northstar-backup.json",
        createWorkspaceBackup(state),
        "application/json",
      ),
    );
  document
    .getElementById("restore-backup")
    .addEventListener("click", () =>
      document.getElementById("restore-backup-file").click(),
    );
  document
    .getElementById("restore-backup-file")
    .addEventListener("change", (event) => {
      restoreWorkspaceBackup(event.currentTarget.files?.[0]);
      event.currentTarget.value = "";
    });
  document.getElementById("clear-data").addEventListener("click", () => {
    if (
      confirm(
        "Clear all jobs, profile edits, and settings stored by this preview on this browser?",
      )
    ) {
      localStorage.removeItem(STORAGE_KEY);
      state = loadState();
      populateProfile();
      populateSettings();
      persist();
      showToast("Workspace data cleared");
    }
  });
}
wireEvents();
ensureStructuredProfilePanel();
populateProfile();
populateSettings();
renderAll();
connectLocalService();
