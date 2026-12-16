// Resume upload + one review screen: original text on the left, grouped fields on the right.
import { apiJson, escapeHtml } from "../api.js";
import { toast } from "../toast.js";
import { refreshResumes, refreshAnswers, refreshFromServer } from "../store.js";

const dialogEl = () => document.getElementById("resume-review-dialog");

function closeDialog() {
  const dialog = dialogEl();
  if (dialog?.open) dialog.close();
  if (dialog) dialog.innerHTML = "";
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(new Error("Could not read the file."));
    reader.readAsDataURL(file);
  });
}

function showError({ message, resumeId = null, name = "", onSaved }) {
  const dialog = dialogEl();
  dialog.innerHTML = `
    <div class="dialog-head">
      <div>
        <div class="eyebrow">Resume upload</div>
        <h2 id="review-title">Could not read this resume</h2>
      </div>
      <button type="button" class="icon-btn" data-review-close aria-label="Close">
        <svg class="icon" aria-hidden="true"><use href="#i-close"></use></svg>
      </button>
    </div>
    <div class="dialog-body">
      <div class="notice notice-amber" role="alert">${escapeHtml(message)}</div>
      <div class="field">
        <span>Paste your resume text instead</span>
        <small>Copy everything from your resume and paste it here. Northstar reads it the same way.</small>
        <textarea id="resume-paste-text" rows="8" placeholder="Paste your full resume text..."></textarea>
      </div>
    </div>
    <div class="dialog-foot">
      <button type="button" class="btn btn-secondary" data-review-close>Close</button>
      <button type="button" class="btn btn-primary" id="resume-paste-submit">Read pasted text</button>
    </div>
  `;
  dialog
    .querySelectorAll("[data-review-close]")
    .forEach((node) => node.addEventListener("click", closeDialog));
  dialog
    .querySelector("#resume-paste-submit")
    .addEventListener("click", async () => {
      const text = dialog.querySelector("#resume-paste-text").value;
      if (text.trim().length < 20) {
        toast("Paste at least a few lines of your resume.", { error: true });
        return;
      }
      const button = dialog.querySelector("#resume-paste-submit");
      button.disabled = true;
      button.textContent = "Reading...";
      try {
        const review = await apiJson("/api/resumes/extract-text", {
          method: "POST",
          body: JSON.stringify({ text, resumeId, name }),
        });
        renderReview(review, { onSaved });
      } catch (error) {
        showError({ message: error.message, resumeId, name, onSaved });
      }
    });
  if (!dialog.open) dialog.showModal();
}

function renderReview(review, { onSaved } = {}) {
  const dialog = dialogEl();
  const itemHtml = (item) => `
    <label class="review-item${item.defaultSelected ? "" : " low"}">
      <span class="check">
        <input type="checkbox" data-review-item="${escapeHtml(item.id)}"
          data-default="${item.defaultSelected ? "1" : "0"}"
          ${item.defaultSelected ? "checked" : ""} />
        <span><strong>${escapeHtml(item.label || "Field")}</strong></span>
      </span>
      <span>${escapeHtml(item.value || "")}</span>
      <span class="quote">From your resume: "${escapeHtml((item.quote || "").slice(0, 160))}" · ${Math.round((item.confidence || 0) * 100)}% sure</span>
      ${item.conflict ? `<span class="conflict">You already have: ${escapeHtml(item.existing || "")}. Your current value is kept.</span>` : ""}
      ${!item.supported ? `<span class="conflict">This text was not found in your resume. Please check it.</span>` : ""}
    </label>`;
  const groupsHtml = (review.groups || [])
    .map(
      (group) => `
      <div class="review-group">
        <h4>${escapeHtml(group.group)}</h4>
        ${group.items.map(itemHtml).join("")}
      </div>`,
    )
    .join("");
  const missing = review.missingFacts || [];
  const questionFields = {
    workAuthorization:
      "Are you allowed to work in the country you are applying in?",
    noticePeriod: "How much notice do you need to give?",
    expectedCtc: "What pay do you expect?",
    relocation: "Are you open to moving city or country?",
  };
  const questionsHtml = missing.length
    ? `<div class="review-group">
        <h4>A few quick questions</h4>
        ${missing
          .map(
            (item) => `
          <label class="field">
            <span>${escapeHtml(questionFields[item.key] || item.question)}</span>
            <input type="text" data-missing-answer="${escapeHtml(item.key)}" placeholder="Type your answer" />
          </label>`,
          )
          .join("")}
        <span class="small muted">Saved once and reused on application forms.</span>
      </div>`
    : "";

  dialog.innerHTML = `
    <div class="dialog-head">
      <div>
        <div class="eyebrow">Check your details</div>
        <h2 id="review-title">Review details from ${escapeHtml(review.originalName || "your resume")}</h2>
        <p class="muted small">${review.itemCount} fields found · ${
          review.source === "llm"
            ? `read by ${review.ocrUsed ? "OCR and " : ""}AI`
            : `read with basic text matching${review.ocrUsed ? " (after OCR)" : ""}`
        }. Unticked fields are not saved.</p>
      </div>
      <button type="button" class="icon-btn" data-review-close aria-label="Close">
        <svg class="icon" aria-hidden="true"><use href="#i-close"></use></svg>
      </button>
    </div>
    <div class="dialog-body">
      ${(review.warnings || [])
        .map(
          (warning) =>
            `<div class="notice notice-amber">${escapeHtml(warning)}</div>`,
        )
        .join("")}
      <div class="review-layout">
        <section>
          <h3 style="margin-bottom: 8px">Original text</h3>
          <div class="review-text">${escapeHtml(review.text || "")}</div>
        </section>
        <section>
          <div class="row-between" style="margin-bottom: 8px">
            <span class="small muted">Your current profile facts are never overwritten.</span>
            <button type="button" class="btn btn-secondary btn-sm" id="accept-high-confidence">Accept all high-confidence</button>
          </div>
          ${groupsHtml || `<div class="empty"><strong>No fields found</strong><span class="small">Paste your resume text or fill your profile by hand.</span></div>`}
          ${questionsHtml}
        </section>
      </div>
    </div>
    <div class="dialog-foot">
      <button type="button" class="btn btn-secondary" data-review-close>Cancel</button>
      <button type="button" class="btn btn-primary" id="save-resume-review">Save to profile</button>
    </div>
  `;

  dialog
    .querySelectorAll("[data-review-close]")
    .forEach((node) => node.addEventListener("click", closeDialog));
  dialog
    .querySelector("#accept-high-confidence")
    .addEventListener("click", () => {
      dialog.querySelectorAll("[data-review-item]").forEach((box) => {
        if (box.dataset.default === "1") box.checked = true;
      });
    });
  const saveButton = dialog.querySelector("#save-resume-review");
  saveButton.addEventListener("click", async () => {
    const selected = [
      ...dialog.querySelectorAll("[data-review-item]:checked"),
    ].map((box) => box.dataset.reviewItem);
    const answers = {};
    dialog.querySelectorAll("[data-missing-answer]").forEach((input) => {
      const value = input.value.trim();
      if (value) answers[input.dataset.missingAnswer] = value;
    });
    saveButton.disabled = true;
    saveButton.textContent = "Saving...";
    try {
      const result = await apiJson(
        `/api/resume-reviews/${encodeURIComponent(review.reviewId)}/apply`,
        {
          method: "POST",
          body: JSON.stringify({ selected, answers }),
        },
      );
      await Promise.all([
        refreshResumes(),
        refreshAnswers(),
        refreshFromServer(),
      ]);
      toast(
        result.accepted && result.accepted.length
          ? `${result.accepted.length} details saved to your profile`
          : "Profile saved",
      );
      closeDialog();
      if (typeof onSaved === "function") onSaved(result);
    } catch (error) {
      saveButton.disabled = false;
      saveButton.textContent = "Save to profile";
      toast(error.message, { error: true });
    }
  });
  if (!dialog.open) dialog.showModal();
}

export async function startResumeReview({ resumeId, name, onSaved }) {
  const dialog = dialogEl();
  dialog.innerHTML = `
    <div class="dialog-head">
      <div>
        <div class="eyebrow">Resume upload</div>
        <h2>Reading ${escapeHtml(name || "your resume")}...</h2>
      </div>
    </div>
    <div class="dialog-body">
      <div class="stack" aria-busy="true">
        <div class="skeleton" style="height: 22px; width: 60%"></div>
        <div class="skeleton" style="height: 160px"></div>
        <span class="small muted"><span class="spinner"></span> Reading text on this computer. This can take up to a minute for scanned files.</span>
      </div>
    </div>
  `;
  if (!dialog.open) dialog.showModal();
  try {
    const review = await apiJson(
      `/api/resumes/${encodeURIComponent(resumeId)}/extract`,
      { method: "POST", body: "{}" },
    );
    renderReview(review, { onSaved });
  } catch (error) {
    showError({ message: error.message, resumeId, name, onSaved });
  }
}

export async function uploadResumeFile(file, { onSaved } = {}) {
  if (!file) return;
  const ext = file.name.toLowerCase().split(".").pop();
  if (!["pdf", "docx"].includes(ext)) {
    toast("Choose a PDF or Word (.docx) resume.", { error: true });
    return;
  }
  if (file.size > 10 * 1024 * 1024) {
    toast("This file is larger than 10 MB. Choose a smaller file.", {
      error: true,
    });
    return;
  }
  try {
    const dataBase64 = await fileToBase64(file);
    const { resume } = await apiJson("/api/resumes", {
      method: "POST",
      body: JSON.stringify({ name: file.name, type: file.type, dataBase64 }),
    });
    await refreshResumes();
    await startResumeReview({
      resumeId: resume.id,
      name: resume.name,
      onSaved,
    });
  } catch (error) {
    toast(error.message, { error: true });
  }
}

export function openResumePicker({ onSaved } = {}) {
  const dialog = dialogEl();
  dialog.innerHTML = `
    <div class="dialog-head">
      <div>
        <div class="eyebrow">Resume upload</div>
        <h2>Upload your resume</h2>
        <p class="muted small">PDF or Word (.docx), up to 10 MB. It stays on this computer.</p>
      </div>
      <button type="button" class="icon-btn" data-review-close aria-label="Close">
        <svg class="icon" aria-hidden="true"><use href="#i-close"></use></svg>
      </button>
    </div>
    <div class="dialog-body">
      <div class="field">
        <span>Choose a file</span>
        <input type="file" id="resume-file-picker" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" />
      </div>
      <div class="notice">You will see one review screen next. Tick the details you want to keep, then save.</div>
    </div>
    <div class="dialog-foot">
      <button type="button" class="btn btn-secondary" data-review-close>Cancel</button>
    </div>
  `;
  dialog
    .querySelectorAll("[data-review-close]")
    .forEach((node) => node.addEventListener("click", closeDialog));
  dialog
    .querySelector("#resume-file-picker")
    .addEventListener("change", (event) => {
      const file = event.target.files && event.target.files[0];
      if (file) uploadResumeFile(file, { onSaved });
    });
  if (!dialog.open) dialog.showModal();
}
